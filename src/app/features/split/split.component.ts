import { SessionSafetyService } from '../../core/native/session-safety.service';
import { Component, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIconButton } from '@osmanjimenez/atralume/icon-button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { planExportStrategy } from '../../domain/export/export-planner';
import { ExportResultItem, MediaSegment, PrecisionMode } from '../../domain/media/media.models';
import {
  RemainderPolicy,
  SegmentationAlternative,
  extractFragments,
  splitByCount,
  splitByFixedInterval,
  splitByRandomInterval,
  splitByTimestamps,
} from '../../domain/segments/segmentation';
import { formatTimecode, parseTimecode } from '../../domain/time/timecode';
import { FileSaverService } from '../../engines/export/file-saver.service';
import { MediabunnyEngine } from '../../engines/video/mediabunny.engine';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { ExportPanelComponent } from '../../shared/components/export-panel.component';
import { MediaDropzoneComponent } from '../../shared/components/media-dropzone.component';
import { MediaPlayerComponent } from '../../shared/player/media-player.component';

type SplitMode = 'fixed' | 'random' | 'count' | 'timestamps' | 'extract';

@Component({
  selector: 'rv-split',
  standalone: true,
  imports: [
    FormsModule,
    AtralumeButton,
    AtralumeIconButton,
    AtralumeIcon,
    MediaDropzoneComponent,
    MediaPlayerComponent,
    ExportPanelComponent,
  ],
  template: `
    <div class="rv-page">
      <header class="rv-page-header">
        <div>
          <h1>Dividir automáticamente</h1>
          <p>
            Genera fragmentos por intervalos fijos, aleatorios reproducibles, cantidad, marcas de tiempo o extracción.
          </p>
        </div>
      </header>

      @if (!asset()) {
        <rv-media-dropzone
          title="Importa el vídeo que quieres dividir"
          [loading]="importing()"
          [errorMessage]="importError()"
          (filesSelected)="onImport($event)"
        />
      } @else {
        <div class="rv-workspace-grid">
          <!-- Left: Player + Visual Segment List -->
          <div class="rv-stack">
            <div class="rv-card">
              <rv-media-player
                #player
                [asset]="asset()"
                [rangeStart]="activeSegment()?.start ?? null"
                [rangeEnd]="activeSegment()?.end ?? null"
                (replaceRequested)="replaceMode.set(true)"
              />

              @if (replaceMode()) {
                <div style="margin-top: 0.8rem;">
                  <rv-media-dropzone
                    title="Cambiar vídeo"
                    [compact]="true"
                    [loading]="importing()"
                    (filesSelected)="onImport($event)"
                  />
                </div>
              }
            </div>

            <!-- Generated Segments List (RF-02.7) -->
            <div class="rv-card rv-stack">
              <div class="rv-card-title">
                <span>Segmentos propuestos ({{ selectedCount() }}/{{ segments().length }})</span>
                @if (segments().length > 0) {
                  <div class="rv-row">
                    <button atrButton appearance="text" size="small" type="button" (click)="toggleAll(true)">
                      Todos
                    </button>
                    <button atrButton appearance="text" size="small" type="button" (click)="toggleAll(false)">
                      Ninguno
                    </button>
                  </div>
                }
              </div>

              @if (ruleError()) {
                <div class="rv-alert rv-alert--danger">
                  <strong>No hay distribución válida:</strong> {{ ruleError() }}
                  @if (alternatives().length > 0) {
                    <div class="rv-row" style="margin-top: 0.6rem;">
                      @for (alt of alternatives(); track alt.label) {
                        <button
                          atrButton
                          appearance="outlined"
                          size="small"
                          type="button"
                          (click)="applyAlternative(alt)"
                        >
                          {{ alt.label }}
                        </button>
                      }
                    </div>
                  }
                </div>
              }

              @for (w of ruleWarnings(); track w) {
                <div class="rv-alert rv-alert--warning">{{ w }}</div>
              }

              <div class="rv-segment-list">
                @for (seg of segments(); track seg.id; let i = $index) {
                  <div
                    class="rv-segment-row"
                    [class.is-active]="activeSegmentId() === seg.id"
                    [class.is-deselected]="!seg.selected"
                  >
                    <input
                      type="checkbox"
                      [checked]="seg.selected"
                      (change)="toggleSegment(seg.id)"
                      [attr.aria-label]="'Seleccionar fragmento ' + (i + 1)"
                    />

                    <div class="rv-seg-info" (click)="previewSegment(seg)">
                      <strong>Fragmento {{ i + 1 }}</strong>
                      <span class="rv-mono">
                        {{ formatTime(seg.start) }} – {{ formatTime(seg.end) }} ({{ seg.duration.toFixed(1) }} s)
                      </span>
                    </div>

                    <div class="rv-seg-actions">
                      <button
                        atrIconButton
                        type="button"
                        title="Previsualizar fragmento"
                        aria-label="Previsualizar fragmento"
                        (click)="previewSegment(seg)"
                      >
                        <atr-icon name="play"></atr-icon>
                      </button>
                      <button
                        atrIconButton
                        type="button"
                        title="Subir"
                        aria-label="Mover arriba"
                        [disabled]="i === 0"
                        (click)="moveSegment(i, i - 1)"
                      >
                        <atr-icon name="arrow-up"></atr-icon>
                      </button>
                      <button
                        atrIconButton
                        type="button"
                        title="Bajar"
                        aria-label="Mover abajo"
                        [disabled]="i === segments().length - 1"
                        (click)="moveSegment(i, i + 1)"
                      >
                        <atr-icon name="arrow-down"></atr-icon>
                      </button>
                      <button
                        atrIconButton
                        type="button"
                        title="Eliminar fragmento"
                        aria-label="Eliminar fragmento"
                        (click)="removeSegment(seg.id)"
                      >
                        <atr-icon name="trash"></atr-icon>
                      </button>
                    </div>
                  </div>
                }
              </div>
            </div>
          </div>

          <!-- Right: Rule Configuration + Export -->
          <div class="rv-stack">
            <div class="rv-card rv-stack">
              <div class="rv-card-title">Regla de división</div>

              <div class="rv-segmented rv-segmented--wrap">
                <button type="button" [class.is-active]="splitMode() === 'fixed'" (click)="setMode('fixed')">
                  Fijos
                </button>
                <button type="button" [class.is-active]="splitMode() === 'random'" (click)="setMode('random')">
                  Aleatorios
                </button>
                <button type="button" [class.is-active]="splitMode() === 'count'" (click)="setMode('count')">
                  Cantidad
                </button>
                <button type="button" [class.is-active]="splitMode() === 'timestamps'" (click)="setMode('timestamps')">
                  Marcas
                </button>
                <button type="button" [class.is-active]="splitMode() === 'extract'" (click)="setMode('extract')">
                  Extraer
                </button>
              </div>

              @switch (splitMode()) {
                @case ('fixed') {
                  <div class="rv-field-grid">
                    <div class="rv-field">
                      <label for="sp-fixed-dur">Duración (segundos)</label>
                      <input
                        id="sp-fixed-dur"
                        type="number"
                        min="0.5"
                        step="0.5"
                        [ngModel]="fixedIntervalSec()"
                        (ngModelChange)="fixedIntervalSec.set(+$event); recompute()"
                      />
                    </div>
                    <div class="rv-field">
                      <label for="sp-rem">Tratamiento del sobrante</label>
                      <select
                        id="sp-rem"
                        [ngModel]="remainderPolicy()"
                        (ngModelChange)="remainderPolicy.set($event); recompute()"
                      >
                        <option value="keep">Conservar último sobrante</option>
                        <option value="merge-previous">Unir al fragmento anterior</option>
                        <option value="redistribute">Redistribuir equitativamente</option>
                        <option value="discard">Descartar sobrante</option>
                      </select>
                    </div>
                  </div>
                }

                @case ('random') {
                  <div class="rv-field-grid">
                    <div class="rv-field">
                      <label for="sp-min">Duración mínima (s)</label>
                      <input
                        id="sp-min"
                        type="number"
                        min="0.5"
                        step="0.5"
                        [ngModel]="randomMinSec()"
                        (ngModelChange)="randomMinSec.set(+$event); recompute()"
                      />
                    </div>
                    <div class="rv-field">
                      <label for="sp-max">Duración máxima (s)</label>
                      <input
                        id="sp-max"
                        type="number"
                        min="0.5"
                        step="0.5"
                        [ngModel]="randomMaxSec()"
                        (ngModelChange)="randomMaxSec.set(+$event); recompute()"
                      />
                    </div>
                  </div>

                  <div class="rv-row" style="justify-content: space-between;">
                    <button atrButton appearance="outlined" size="small" type="button" (click)="regenerateSeed()">
                      <atr-icon name="shuffle"></atr-icon>
                      Regenerar distribución
                    </button>
                    <span class="rv-mono" style="font-size: 0.78rem; color: var(--rv-text-muted);">
                      Semilla: {{ seed() }}
                    </span>
                  </div>

                  <details class="rv-details">
                    <summary>Semilla reproducible (avanzado)</summary>
                    <div class="rv-field">
                      <label for="sp-seed">Semilla</label>
                      <input
                        id="sp-seed"
                        type="text"
                        class="rv-mono"
                        [ngModel]="seed()"
                        (ngModelChange)="seed.set($event); recompute()"
                      />
                    </div>
                  </details>
                }

                @case ('count') {
                  <div class="rv-field">
                    <label for="sp-count">Número de partes</label>
                    <input
                      id="sp-count"
                      type="number"
                      min="2"
                      max="100"
                      [ngModel]="partCount()"
                      (ngModelChange)="partCount.set(+$event); recompute()"
                    />
                  </div>
                }

                @case ('timestamps') {
                  <div class="rv-field">
                    <label for="sp-ts">Marcas de corte (separadas por coma o salto de línea)</label>
                    <textarea
                      id="sp-ts"
                      rows="3"
                      placeholder="Ejemplo: 00:10, 00:25, 01:05"
                      [ngModel]="timestampsRaw()"
                      (ngModelChange)="timestampsRaw.set($event); recompute()"
                    ></textarea>
                  </div>
                }

                @case ('extract') {
                  <div class="rv-field-grid">
                    <div class="rv-field">
                      <label for="ex-count">Cantidad de clips</label>
                      <input
                        id="ex-count"
                        type="number"
                        min="1"
                        max="50"
                        [ngModel]="extractCount()"
                        (ngModelChange)="extractCount.set(+$event); recompute()"
                      />
                    </div>
                    <div class="rv-field">
                      <label for="ex-min">Mínimo (s)</label>
                      <input
                        id="ex-min"
                        type="number"
                        min="0.5"
                        step="0.5"
                        [ngModel]="randomMinSec()"
                        (ngModelChange)="randomMinSec.set(+$event); recompute()"
                      />
                    </div>
                    <div class="rv-field">
                      <label for="ex-max">Máximo (s)</label>
                      <input
                        id="ex-max"
                        type="number"
                        min="0.5"
                        step="0.5"
                        [ngModel]="randomMaxSec()"
                        (ngModelChange)="randomMaxSec.set(+$event); recompute()"
                      />
                    </div>
                    <div class="rv-field" style="justify-content: flex-end;">
                      <label>
                        <input
                          type="checkbox"
                          [checked]="shuffleExtracted()"
                          (change)="shuffleExtracted.set($any($event.target).checked); recompute()"
                        />
                        Desordenar resultados
                      </label>
                    </div>
                  </div>
                  <button atrButton appearance="outlined" size="small" type="button" (click)="regenerateSeed()">
                    <atr-icon name="shuffle"></atr-icon>
                    Nueva selección
                  </button>
                }
              }

              <div class="rv-field">
                <label>Formato de entrega</label>
                <div class="rv-segmented rv-segmented--wrap">
                  <button
                    type="button"
                    [class.is-active]="exportMode() === 'zip'"
                    (click)="exportMode.set('zip')"
                  >
                    ZIP (sin recomprimir)
                  </button>
                  <button
                    type="button"
                    [class.is-active]="exportMode() === 'individual'"
                    (click)="exportMode.set('individual')"
                  >
                    Archivos separados
                  </button>
                  <button
                    type="button"
                    [class.is-active]="exportMode() === 'single-video'"
                    (click)="exportMode.set('single-video')"
                  >
                    Un solo vídeo
                  </button>
                </div>
              </div>

              <div class="rv-field">
                <label>Precisión</label>
                <div class="rv-segmented">
                  <button
                    type="button"
                    [class.is-active]="precision() === 'fast-keyframe'"
                    (click)="precision.set('fast-keyframe')"
                  >
                    Rápido (keyframes)
                  </button>
                  <button
                    type="button"
                    [class.is-active]="precision() === 'precise-reencode'"
                    (click)="precision.set('precise-reencode')"
                  >
                    Preciso (WebCodecs)
                  </button>
                </div>
              </div>
            </div>

            <rv-export-panel
              [plan]="plan()"
              [primaryActionLabel]="exportButtonLabel()"
              [disabled]="selectedCount() === 0"
              [errorMessage]="exportError()"
              [lastResult]="lastResult()"
              [canChainResult]="exportMode() === 'single-video'"
              [chainedNotice]="chainedNotice()"
              (exportRequested)="runExport()"
              (cancelRequested)="cancelExport()"
              (downloadAgain)="saveResult($event)"
              (chainRequested)="chainResult($event)"
            />
          </div>
        </div>
      }
    </div>
  `,
  styles: `
    .rv-segment-list {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      max-height: 360px;
      overflow-y: auto;
    }

    .rv-segment-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      padding: 0.55rem 0.65rem;
      border-radius: var(--rv-radius-md);
      border: 1px solid var(--rv-border);
      background: var(--rv-bg-subtle);

      &.is-active {
        border-color: var(--rv-accent);
        background: var(--rv-accent-soft);
      }

      &.is-deselected {
        opacity: 0.52;
      }

      input[type='checkbox'] {
        width: 18px;
        height: 18px;
        accent-color: var(--rv-accent);
        flex-shrink: 0;
        cursor: pointer;
      }
    }

    .rv-seg-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      cursor: pointer;

      strong {
        font-size: 0.85rem;
      }

      span {
        font-size: 0.76rem;
        color: var(--rv-text-muted);
      }
    }

    .rv-seg-actions {
      display: flex;
      align-items: center;
      gap: 0.1rem;
      flex-shrink: 0;
    }
  `,
})
export class SplitComponent {
  private readonly workspace = inject(WorkspaceStateService);
  private readonly engine = inject(MediabunnyEngine);
  private readonly saver = inject(FileSaverService);
  private readonly safety = inject(SessionSafetyService);
  private readonly caps = inject(CapabilitiesService);

  @ViewChild('player') private player?: MediaPlayerComponent;

  readonly asset = this.workspace.activeVideo;
  readonly importing = signal(false);
  readonly importError = signal<string | null>(null);
  readonly replaceMode = signal(false);

  readonly splitMode = signal<SplitMode>('fixed');
  readonly fixedIntervalSec = signal(10);
  readonly remainderPolicy = signal<RemainderPolicy>('keep');
  readonly randomMinSec = signal(3);
  readonly randomMaxSec = signal(7);
  readonly seed = signal('ritvena-1');
  readonly partCount = signal(4);
  readonly timestampsRaw = signal('00:10, 00:20');
  readonly extractCount = signal(3);
  readonly shuffleExtracted = signal(false);

  readonly precision = signal<PrecisionMode>('fast-keyframe');
  readonly exportMode = signal<'zip' | 'individual' | 'single-video'>('zip');

  readonly segments = signal<MediaSegment[]>([]);
  readonly activeSegmentId = signal<string | null>(null);
  readonly ruleError = signal<string | null>(null);
  readonly ruleWarnings = signal<string[]>([]);
  readonly alternatives = signal<SegmentationAlternative[]>([]);

  readonly exportError = signal<string | null>(null);
  readonly lastResult = signal<ExportResultItem | null>(null);
  readonly chainedNotice = signal(false);

  private abortController: AbortController | null = null;

  readonly activeSegment = computed(() => {
    const id = this.activeSegmentId();
    return this.segments().find((s) => s.id === id) ?? null;
  });

  readonly selectedCount = computed(() => this.segments().filter((s) => s.selected).length);

  readonly exportButtonLabel = computed(() => {
    const count = this.selectedCount();
    switch (this.exportMode()) {
      case 'zip':
        return `Exportar ${count} fragmentos en ZIP`;
      case 'individual':
        return `Descargar ${count} archivos`;
      case 'single-video':
        return `Unir ${count} fragmentos en 1 vídeo`;
    }
  });

  readonly plan = computed(() => {
    const a = this.asset();
    if (!a) {
      return null;
    }
    return planExportStrategy({
      operation: this.exportMode() === 'single-video' ? 'merge' : 'split',
      assets: [a],
      config: { ...this.workspace.exportConfig(), precision: this.precision() },
      capabilities: this.caps.capabilities(),
    });
  });

  constructor() {
    effect(() => {
      const a = this.asset();
      if (a) {
        this.replaceMode.set(false);
        this.recompute();
      }
    });
  }

  async onImport(files: File[]): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('import',async()=>{
    const file = files[0];
    if (!file) {
      return;
    }
    this.importing.set(true);
    this.importError.set(null);
    try {
      const asset = await this.engine.inspectFile(file);
      this.workspace.replaceActiveVideo(asset);
    } catch (err) {
      this.importError.set(err instanceof Error ? err.message : 'Archivo no compatible.');
    } finally {
      this.importing.set(false);
    }
    });
  }

  setMode(mode: SplitMode): void {
    this.splitMode.set(mode);
    this.recompute();
  }

  regenerateSeed(): void {
    this.seed.set(`rv-${Math.random().toString(36).slice(2, 8)}`);
    this.recompute();
  }

  recompute(): void {
    const a = this.asset();
    if (!a) {
      return;
    }
    const dur = a.metadata.duration;
    let res;

    switch (this.splitMode()) {
      case 'fixed':
        res = splitByFixedInterval(dur, this.fixedIntervalSec(), this.remainderPolicy());
        break;
      case 'random':
        res = splitByRandomInterval(dur, this.randomMinSec(), this.randomMaxSec(), this.seed());
        break;
      case 'count':
        res = splitByCount(dur, this.partCount());
        break;
      case 'timestamps': {
        const cuts = this.timestampsRaw()
          .split(/[\n,;]+/)
          .map((t) => parseTimecode(t))
          .filter((n): n is number => n !== null);
        res = splitByTimestamps(dur, cuts);
        break;
      }
      case 'extract':
        res = extractFragments(dur, {
          minDurationSec: this.randomMinSec(),
          maxDurationSec: this.randomMaxSec(),
          count: this.extractCount(),
          seed: this.seed(),
          shuffleOrder: this.shuffleExtracted(),
        });
        break;
    }

    this.ruleError.set(res.feasible ? null : (res.error ?? 'Regla inválida.'));
    this.ruleWarnings.set(res.warnings);
    this.alternatives.set(res.alternatives ?? []);
    this.segments.set(res.segments);
    this.activeSegmentId.set(res.segments[0]?.id ?? null);
  }

  applyAlternative(alt: SegmentationAlternative): void {
    if (alt.suggestedMinSec !== undefined && alt.suggestedMaxSec !== undefined) {
      this.randomMinSec.set(alt.suggestedMinSec);
      this.randomMaxSec.set(alt.suggestedMaxSec);
      this.recompute();
    } else if (alt.suggestedCount !== undefined) {
      this.partCount.set(alt.suggestedCount);
      this.splitMode.set('count');
      this.recompute();
    }
  }

  previewSegment(seg: MediaSegment): void {
    this.activeSegmentId.set(seg.id);
    this.player?.playSegment(seg.start, seg.end);
  }

  toggleSegment(id: string): void {
    this.segments.update((list) =>
      list.map((s) => (s.id === id ? { ...s, selected: !s.selected } : s)),
    );
  }

  toggleAll(selected: boolean): void {
    this.segments.update((list) => list.map((s) => ({ ...s, selected })));
  }

  moveSegment(from: number, to: number): void {
    this.segments.update((list) => {
      if (to < 0 || to >= list.length) {
        return list;
      }
      const next = [...list];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  removeSegment(id: string): void {
    this.segments.update((list) => list.filter((s) => s.id !== id));
  }

  async runExport(): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('render',async()=>{
    const a = this.asset();
    if (!a) {
      return;
    }
    const selected = this.segments().filter((s) => s.selected);
    if (selected.length === 0) {
      return;
    }

    this.exportError.set(null);
    this.chainedNotice.set(false);
    this.abortController = new AbortController();

    try {
      if (this.exportMode() === 'single-video') {
        const result = await this.engine.mergeVideos(
          [a],
          selected.map((s) => ({ assetId: a.id, startSec: s.start, endSec: s.end })),
          this.workspace.exportConfig(),
          (p) => this.workspace.setProgress(p),
          this.abortController.signal,
        );
        this.lastResult.set(result);
        this.workspace.setProgress(null);
        await this.saver.requireSave(result.blob, result.filename);
        return;
      }

      if (this.exportMode() === 'zip') {
        const zipResult = await this.engine.splitSegmentsToZip(
          a,
          selected,
          this.precision(),
          this.workspace.exportConfig(),
          (p) => this.workspace.setProgress(p),
          this.abortController.signal,
        );
        this.lastResult.set(zipResult);
        this.workspace.setProgress(null);
        await this.saver.requireSave(zipResult.blob, zipResult.filename);
      } else {
        const items = await this.engine.splitSegments(
          a,
          selected,
          this.precision(),
          this.workspace.exportConfig(),
          (p) => this.workspace.setProgress(p),
          this.abortController.signal,
        );
        for (const item of items) this.safety.track(item.blob,item.filename);
        for (const item of items) {
          await this.saver.requireSave(item.blob, item.filename);
        }
        this.lastResult.set(items[items.length - 1]);
        this.workspace.setProgress(null);
      }
    } catch (err) {
      this.workspace.setProgress(null);
      if ((err as DOMException)?.name === 'AbortError') {
        this.exportError.set('División cancelada.');
      } else {
        this.exportError.set(err instanceof Error ? err.message : 'Error al dividir el vídeo.');
      }
    } finally {
      this.abortController = null;
    }
    });
  }

  cancelExport(): void {
    this.abortController?.abort();
  }

  async saveResult(res: ExportResultItem): Promise<void> {
    try { await this.saver.saveBlob(res.blob,res.filename); } catch { /* result stays tracked */ }
  }

  async chainResult(res: ExportResultItem): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('import',async()=>{
    const file = new File([res.blob], res.filename, { type: res.blob.type });
    const nextAsset = await this.engine.inspectFile(file);
    this.workspace.setActiveVideoFromProcessed(nextAsset);
    this.chainedNotice.set(true);
    });
  }

  formatTime(sec: number): string {
    return formatTimecode(sec, false);
  }
}
