import { describe, expect, it } from 'vitest';
import {
  formatBitrate,
  formatFileSize,
  formatTimecode,
  msToSeconds,
  parseTimecode,
  secondsToMs,
} from './timecode';

describe('timecode utilities', () => {
  it('converts seconds and milliseconds deterministically', () => {
    expect(secondsToMs(10.25)).toBe(10250);
    expect(msToSeconds(10250)).toBe(10.25);
    expect(secondsToMs(-5)).toBe(0);
  });

  it('formats timecodes cleanly for minutes and hours', () => {
    expect(formatTimecode(0)).toBe('00:00.0');
    expect(formatTimecode(85.4)).toBe('01:25.4');
    expect(formatTimecode(3661.2)).toBe('01:01:01.2');
    expect(formatTimecode(85.4, false)).toBe('01:25');
  });

  it('parses seconds, MM:SS, and HH:MM:SS formats', () => {
    expect(parseTimecode('45')).toBe(45);
    expect(parseTimecode('45.5')).toBe(45.5);
    expect(parseTimecode('1:25')).toBe(85);
    expect(parseTimecode('01:25.5')).toBe(85.5);
    expect(parseTimecode('1:02:03')).toBe(3723);
    expect(parseTimecode('1:75')).toBeNull();
    expect(parseTimecode('abc')).toBeNull();
    expect(parseTimecode('')).toBeNull();
  });

  it('formats file sizes and bitrates readably', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBitrate(4_500_000)).toBe('4.50 Mbps');
    expect(formatBitrate(192_000)).toBe('192 kbps');
    expect(formatBitrate(null)).toBe('N/D');
  });
});
