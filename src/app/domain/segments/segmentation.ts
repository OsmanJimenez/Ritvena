import { MediaSegment } from '../media/media.models';
import { formatTimecode, msToSeconds, secondsToMs } from '../time/timecode';

export type RemainderPolicy = 'keep' | 'discard' | 'merge-previous' | 'redistribute';

export interface SegmentationAlternative {
  label: string;
  description: string;
  suggestedMinSec?: number;
  suggestedMaxSec?: number;
  suggestedCount?: number;
}

export interface SegmentationResult {
  feasible: boolean;
  segments: MediaSegment[];
  warnings: string[];
  error?: string;
  alternatives?: SegmentationAlternative[];
  seedUsed?: string;
}

export interface ExtractFragmentsOptions {
  minDurationSec: number;
  maxDurationSec: number;
  count?: number;
  targetTotalDurationSec?: number;
  seed?: string;
  shuffleOrder?: boolean;
}

/**
 * Deterministic PRNG (FNV-1a string hash + Mulberry32).
 * Guarantees CA-04: same config + seed produces identical distributions.
 */
export function createSeededRng(seed: string | number): () => number {
  let hash = 2166136261;
  const str = String(seed);
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let state = hash >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSegment(index: number, startMs: number, endMs: number): MediaSegment {
  const start = msToSeconds(startMs);
  const end = msToSeconds(endMs);
  const duration = msToSeconds(endMs - startMs);
  return {
    id: `seg-${index + 1}-${startMs}-${endMs}`,
    index,
    start,
    end,
    duration,
    label: `Fragmento ${index + 1} (${formatTimecode(start, false)} – ${formatTimecode(end, false)})`,
    selected: true,
    thumbnailUrl: null,
  };
}

/**
 * RF-02.2: Fixed-interval splitting with explicit remainder handling.
 */
export function splitByFixedInterval(
  totalDurationSec: number,
  intervalSec: number,
  remainderPolicy: RemainderPolicy = 'keep',
): SegmentationResult {
  const totalMs = secondsToMs(totalDurationSec);
  const intervalMs = secondsToMs(intervalSec);

  if (totalMs <= 0) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'La duración total del vídeo debe ser mayor que 0.',
    };
  }
  if (intervalMs < 200) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'La duración de cada fragmento debe ser al menos 0.2 segundos.',
    };
  }

  if (intervalMs >= totalMs) {
    return {
      feasible: true,
      segments: [buildSegment(0, 0, totalMs)],
      warnings: ['La duración elegida es igual o superior al vídeo completo; se generó 1 fragmento.'],
    };
  }

  const fullCount = Math.floor(totalMs / intervalMs);
  const remainderMs = totalMs - fullCount * intervalMs;
  const warnings: string[] = [];

  if (remainderMs === 0) {
    const segments: MediaSegment[] = [];
    for (let i = 0; i < fullCount; i++) {
      segments.push(buildSegment(i, i * intervalMs, (i + 1) * intervalMs));
    }
    return { feasible: true, segments, warnings };
  }

  if (remainderPolicy === 'redistribute') {
    const targetCount = remainderMs >= intervalMs / 2 ? fullCount + 1 : Math.max(1, fullCount);
    const redistributed = splitByCount(totalDurationSec, targetCount);
    redistributed.warnings.push(
      `Se redistribuyó el sobrante de ${msToSeconds(remainderMs).toFixed(1)} s en ${targetCount} fragmentos equivalentes.`,
    );
    return redistributed;
  }

  const segments: MediaSegment[] = [];
  for (let i = 0; i < fullCount; i++) {
    segments.push(buildSegment(i, i * intervalMs, (i + 1) * intervalMs));
  }

  if (remainderPolicy === 'keep') {
    segments.push(buildSegment(fullCount, fullCount * intervalMs, totalMs));
  } else if (remainderPolicy === 'merge-previous') {
    const last = segments[segments.length - 1];
    segments[segments.length - 1] = buildSegment(last.index, secondsToMs(last.start), totalMs);
    warnings.push(
      `El sobrante de ${msToSeconds(remainderMs).toFixed(1)} s se unió al último fragmento.`,
    );
  } else if (remainderPolicy === 'discard') {
    warnings.push(
      `Se descartaron explícitamente los últimos ${msToSeconds(remainderMs).toFixed(1)} s del vídeo.`,
    );
  }

  return { feasible: true, segments, warnings };
}

/**
 * RF-02.3: Mathematically valid random-interval splitting.
 * Verifies ceil(total / max) <= floor(total / min) in discrete milliseconds,
 * guaranteeing zero gaps, zero overlaps, exact total duration, and every segment in [min, max].
 */
export function splitByRandomInterval(
  totalDurationSec: number,
  minSec: number,
  maxSec: number,
  seed?: string,
): SegmentationResult {
  const totalMs = secondsToMs(totalDurationSec);
  const minMs = secondsToMs(minSec);
  const maxMs = secondsToMs(maxSec);
  const effectiveSeed = seed && seed.trim().length > 0 ? seed.trim() : `rv-${Date.now()}`;

  if (totalMs <= 0) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'La duración del vídeo debe ser mayor que 0.',
      seedUsed: effectiveSeed,
    };
  }

  if (minMs < 200 || maxMs < minMs) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'Verifica que la duración mínima sea al menos 0.2 s y menor o igual a la máxima.',
      seedUsed: effectiveSeed,
    };
  }

  const minCount = Math.ceil(totalMs / maxMs);
  const maxCount = Math.floor(totalMs / minMs);

  if (minCount > maxCount || maxCount < 1) {
    const suggestedCount = Math.max(1, Math.round(totalMs / ((minMs + maxMs) / 2)));
    const evenDuration = msToSeconds(Math.round(totalMs / suggestedCount));
    const alternatives: SegmentationAlternative[] = [
      {
        label: `Ajustar rango a ${Math.max(0.5, Number((evenDuration * 0.8).toFixed(1)))} s – ${Number((evenDuration * 1.2).toFixed(1))} s`,
        description: 'Amplía el rango para que exista una partición exacta sin sobrantes.',
        suggestedMinSec: Math.max(0.5, Number((evenDuration * 0.8).toFixed(1))),
        suggestedMaxSec: Number((evenDuration * 1.2).toFixed(1)),
      },
      {
        label: `Dividir en ${suggestedCount} partes equivalentes (~${evenDuration.toFixed(1)} s)`,
        description: 'Utiliza división por cantidad para cubrir todo el vídeo sin huecos.',
        suggestedCount,
      },
    ];

    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: `No existe una división exacta de ${totalDurationSec.toFixed(1)} s con fragmentos entre ${minSec} s y ${maxSec} s.`,
      alternatives,
      seedUsed: effectiveSeed,
    };
  }

  const rng = createSeededRng(effectiveSeed);
  // Choose a valid segment count k in [minCount, maxCount]
  const k = minCount + Math.floor(rng() * (maxCount - minCount + 1));

  // Distribute remaining duration step by step while keeping remaining subproblem feasible
  const durationsMs: number[] = [];
  let remainingMs = totalMs;

  for (let i = 0; i < k; i++) {
    const remainingSlots = k - 1 - i;
    if (remainingSlots === 0) {
      durationsMs.push(remainingMs);
      break;
    }

    const low = Math.max(minMs, remainingMs - remainingSlots * maxMs);
    const high = Math.min(maxMs, remainingMs - remainingSlots * minMs);

    // Random value in [low, high] rounded to 10ms steps when possible for clean timestamps
    const span = high - low;
    const picked = span <= 0 ? low : low + Math.round(rng() * span);
    durationsMs.push(picked);
    remainingMs -= picked;
  }

  // Shuffle durations with the same seeded RNG to avoid any positional bias toward earlier/later slots
  for (let i = durationsMs.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [durationsMs[i], durationsMs[j]] = [durationsMs[j], durationsMs[i]];
  }

  const segments: MediaSegment[] = [];
  let cursorMs = 0;
  for (let i = 0; i < durationsMs.length; i++) {
    const endMs = i === durationsMs.length - 1 ? totalMs : cursorMs + durationsMs[i];
    segments.push(buildSegment(i, cursorMs, endMs));
    cursorMs = endMs;
  }

  return {
    feasible: true,
    segments,
    warnings: [],
    seedUsed: effectiveSeed,
  };
}

/**
 * RF-02.4: Split into N approximately equal segments covering the full video.
 */
export function splitByCount(totalDurationSec: number, count: number): SegmentationResult {
  const totalMs = secondsToMs(totalDurationSec);
  const safeCount = Math.floor(count);

  if (totalMs <= 0) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'La duración total del vídeo debe ser mayor que 0.',
    };
  }
  if (safeCount < 1 || safeCount > 500) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'La cantidad de fragmentos debe estar entre 1 y 500.',
    };
  }
  if (totalMs / safeCount < 200) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'Demasiados fragmentos para la duración del vídeo (mínimo 0.2 s por fragmento).',
    };
  }

  const baseMs = Math.floor(totalMs / safeCount);
  const extraMs = totalMs - baseMs * safeCount;
  const segments: MediaSegment[] = [];
  let cursorMs = 0;

  for (let i = 0; i < safeCount; i++) {
    const len = baseMs + (i < extraMs ? 1 : 0);
    const endMs = i === safeCount - 1 ? totalMs : cursorMs + len;
    segments.push(buildSegment(i, cursorMs, endMs));
    cursorMs = endMs;
  }

  return { feasible: true, segments, warnings: [] };
}

/**
 * RF-02.5: Split at explicit user timestamps (validated, sorted, deduplicated).
 */
export function splitByTimestamps(
  totalDurationSec: number,
  timestampsSec: number[],
): SegmentationResult {
  const totalMs = secondsToMs(totalDurationSec);
  if (totalMs <= 0) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'La duración total del vídeo debe ser mayor que 0.',
    };
  }

  const warnings: string[] = [];
  const validCutsSet = new Set<number>();

  for (const raw of timestampsSec) {
    if (!Number.isFinite(raw)) {
      continue;
    }
    const ms = secondsToMs(raw);
    if (ms <= 0 || ms >= totalMs) {
      warnings.push(`Marca fuera de rango ignorada: ${raw} s.`);
      continue;
    }
    if (validCutsSet.has(ms)) {
      warnings.push(`Marca duplicada ignorada: ${msToSeconds(ms)} s.`);
      continue;
    }
    validCutsSet.add(ms);
  }

  const sortedCuts = Array.from(validCutsSet).sort((a, b) => a - b);
  if (sortedCuts.length === 0) {
    return {
      feasible: false,
      segments: [],
      warnings,
      error: 'Introduce al menos una marca de tiempo válida dentro de la duración del vídeo.',
    };
  }

  const boundaries = [0, ...sortedCuts, totalMs];
  const segments: MediaSegment[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    segments.push(buildSegment(i, boundaries[i], boundaries[i + 1]));
  }

  return { feasible: true, segments, warnings };
}

/**
 * RF-02.6: Non-consecutive fragment extraction (can discard content).
 */
export function extractFragments(
  totalDurationSec: number,
  options: ExtractFragmentsOptions,
): SegmentationResult {
  const totalMs = secondsToMs(totalDurationSec);
  const minMs = secondsToMs(options.minDurationSec);
  const maxMs = secondsToMs(options.maxDurationSec);
  const effectiveSeed =
    options.seed && options.seed.trim().length > 0 ? options.seed.trim() : `ext-${Date.now()}`;

  if (totalMs <= 0 || minMs < 200 || maxMs < minMs) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: 'Parámetros de extracción inválidos.',
      seedUsed: effectiveSeed,
    };
  }

  const rng = createSeededRng(effectiveSeed);
  const targetMs = options.targetTotalDurationSec
    ? Math.min(totalMs, secondsToMs(options.targetTotalDurationSec))
    : null;

  const avgMs = (minMs + maxMs) / 2;
  const desiredCount = options.count
    ? Math.max(1, Math.floor(options.count))
    : targetMs
      ? Math.max(1, Math.round(targetMs / avgMs))
      : Math.max(1, Math.floor(totalMs / (avgMs * 2)));

  if (desiredCount * minMs > totalMs) {
    return {
      feasible: false,
      segments: [],
      warnings: [],
      error: `No caben ${desiredCount} fragmentos sin superposición de al menos ${options.minDurationSec} s en ${totalDurationSec.toFixed(1)} s.`,
      seedUsed: effectiveSeed,
    };
  }

  // Pick durations
  const durations: number[] = [];
  let sumDuration = 0;
  for (let i = 0; i < desiredCount; i++) {
    const maxAllowed = Math.min(maxMs, totalMs - sumDuration - (desiredCount - 1 - i) * minMs);
    const dur =
      maxAllowed <= minMs ? minMs : minMs + Math.round(rng() * (maxAllowed - minMs));
    durations.push(dur);
    sumDuration += dur;
  }

  // Distribute free slack into (desiredCount + 1) gaps so clips never overlap
  const slackMs = Math.max(0, totalMs - sumDuration);
  const rawWeights = Array.from({ length: desiredCount + 1 }, () => rng() + 0.05);
  const weightSum = rawWeights.reduce((acc, w) => acc + w, 0);
  const gaps = rawWeights.map((w) => Math.floor((w / weightSum) * slackMs));

  const segments: MediaSegment[] = [];
  let cursor = gaps[0];
  for (let i = 0; i < desiredCount; i++) {
    const startMs = Math.min(cursor, totalMs - durations[i]);
    const endMs = Math.min(totalMs, startMs + durations[i]);
    segments.push(buildSegment(i, startMs, endMs));
    cursor = endMs + gaps[i + 1];
  }

  if (options.shuffleOrder) {
    for (let i = segments.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [segments[i], segments[j]] = [segments[j], segments[i]];
    }
    segments.forEach((seg, idx) => {
      seg.index = idx;
    });
  }

  return {
    feasible: true,
    segments,
    warnings: [],
    seedUsed: effectiveSeed,
  };
}
