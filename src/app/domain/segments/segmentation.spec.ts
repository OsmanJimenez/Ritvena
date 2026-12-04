import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  extractFragments,
  splitByCount,
  splitByFixedInterval,
  splitByRandomInterval,
  splitByTimestamps,
} from './segmentation';

describe('segmentation algorithms (RF-02)', () => {
  it('CA-02: splits a 60s video into 6 segments of 10s without gaps or overlaps', () => {
    const res = splitByFixedInterval(60, 10, 'keep');
    expect(res.feasible).toBe(true);
    expect(res.segments).toHaveLength(6);
    expect(res.segments[0].start).toBe(0);
    expect(res.segments[5].end).toBe(60);
    for (let i = 0; i < res.segments.length; i++) {
      expect(res.segments[i].duration).toBeCloseTo(10, 3);
      if (i > 0) {
        expect(res.segments[i].start).toBe(res.segments[i - 1].end);
      }
    }
  });

  it('handles remainder policies explicitly without silent loss', () => {
    const keep = splitByFixedInterval(25, 10, 'keep');
    expect(keep.segments.map((s) => s.duration)).toEqual([10, 10, 5]);

    const discard = splitByFixedInterval(25, 10, 'discard');
    expect(discard.segments.map((s) => s.duration)).toEqual([10, 10]);
    expect(discard.warnings.length).toBeGreaterThan(0);

    const mergePrev = splitByFixedInterval(25, 10, 'merge-previous');
    expect(mergePrev.segments.map((s) => s.duration)).toEqual([10, 15]);

    const redist = splitByFixedInterval(25, 10, 'redistribute');
    expect(redist.segments).toHaveLength(3);
    expect(redist.segments[redist.segments.length - 1].end).toBe(25);
  });

  it('CA-03 & CA-04: random intervals respect [min, max], total duration, and seed reproducibility', () => {
    const a = splitByRandomInterval(180, 3, 7, 'ritvena-seed-42');
    const b = splitByRandomInterval(180, 3, 7, 'ritvena-seed-42');

    expect(a.feasible).toBe(true);
    expect(b.feasible).toBe(true);
    expect(a.segments.map((s) => [s.start, s.end])).toEqual(
      b.segments.map((s) => [s.start, s.end]),
    );

    expect(a.segments[0].start).toBe(0);
    expect(a.segments[a.segments.length - 1].end).toBe(180);
    for (let i = 0; i < a.segments.length; i++) {
      expect(a.segments[i].duration).toBeGreaterThanOrEqual(3 - 0.001);
      expect(a.segments[i].duration).toBeLessThanOrEqual(7 + 0.001);
      if (i > 0) {
        expect(a.segments[i].start).toBe(a.segments[i - 1].end);
      }
    }
  });

  it('detects mathematically impossible random partitions and proposes alternatives', () => {
    // 10s cannot be partitioned into segments strictly in [6s, 8s]
    const res = splitByRandomInterval(10, 6, 8, 'impossible');
    expect(res.feasible).toBe(false);
    expect(res.segments).toHaveLength(0);
    expect(res.error).toBeTruthy();
    expect(res.alternatives && res.alternatives.length).toBeGreaterThan(0);
  });

  it('property-based: every feasible random split has zero gaps, zero overlaps, and respects bounds', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 15, max: 300 }),
        fc.integer({ min: 2, max: 10 }),
        fc.integer({ min: 1, max: 12 }),
        fc.string({ minLength: 1, maxLength: 16 }),
        (totalSec, minSec, extraSec, seed) => {
          const maxSec = minSec + extraSec;
          const minCount = Math.ceil(totalSec / maxSec);
          const maxCount = Math.floor(totalSec / minSec);
          const res = splitByRandomInterval(totalSec, minSec, maxSec, seed);

          if (minCount <= maxCount && maxCount >= 1) {
            expect(res.feasible).toBe(true);
            expect(res.segments[0].start).toBe(0);
            expect(res.segments[res.segments.length - 1].end).toBe(totalSec);
            for (let i = 0; i < res.segments.length; i++) {
              const seg = res.segments[i];
              expect(seg.duration).toBeGreaterThanOrEqual(minSec - 0.001);
              expect(seg.duration).toBeLessThanOrEqual(maxSec + 0.001);
              if (i > 0) {
                expect(seg.start).toBe(res.segments[i - 1].end);
              }
            }
          } else {
            expect(res.feasible).toBe(false);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('splits by count evenly covering exact total duration', () => {
    const res = splitByCount(100, 3);
    expect(res.feasible).toBe(true);
    expect(res.segments).toHaveLength(3);
    expect(res.segments[0].start).toBe(0);
    expect(res.segments[2].end).toBe(100);
  });

  it('splits by timestamps sorting and deduplicating while warning on invalid cuts', () => {
    const res = splitByTimestamps(60, [30, 10, 30, 75, -2]);
    expect(res.feasible).toBe(true);
    expect(res.segments.map((s) => [s.start, s.end])).toEqual([
      [0, 10],
      [10, 30],
      [30, 60],
    ]);
    expect(res.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('extracts non-overlapping fragments with reproducible seed', () => {
    const res = extractFragments(120, {
      minDurationSec: 3,
      maxDurationSec: 6,
      count: 5,
      seed: 'extract-seed',
    });
    expect(res.feasible).toBe(true);
    expect(res.segments).toHaveLength(5);
    for (let i = 1; i < res.segments.length; i++) {
      expect(res.segments[i].start).toBeGreaterThanOrEqual(res.segments[i - 1].end);
    }
  });
});
