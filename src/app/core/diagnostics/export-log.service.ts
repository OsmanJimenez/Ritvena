import { Injectable, signal } from '@angular/core';
import {
  CompatibilityProfile,
  ExportStrategy,
  OutputContainerFormat,
  ValidationStatus,
} from '../../domain/media/media.models';

export interface ExportLogEntry {
  id: string;
  timestamp: string;
  operation: string;
  engine: string;
  profile: CompatibilityProfile;
  strategy: ExportStrategy;
  outputFormat: OutputContainerFormat;
  inputSummary: {
    container: string;
    durationSec: number;
    resolution: string;
    fps: number | null;
    isVfr: boolean;
    isHdr: boolean;
    videoCodec: string | null;
    audioCodec: string | null;
  };
  recoveredWithFallback: boolean;
  validationStatus: ValidationStatus | 'not-run';
  durationMs: number;
  outputBytes: number;
  warnings: string[];
  errorMessage?: string;
}

const MAX_LOG_ENTRIES = 30;

/**
 * Local-only bounded diagnostic log (Section 29).
 * Never stores file names, media content, frames, audio, or personal paths.
 * Never transmits anything externally.
 */
@Injectable({ providedIn: 'root' })
export class ExportLogService {
  readonly entries = signal<ExportLogEntry[]>([]);

  record(entry: Omit<ExportLogEntry, 'id' | 'timestamp'>): void {
    const full: ExportLogEntry = {
      ...entry,
      id: `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
    };
    this.entries.update((list) => [full, ...list].slice(0, MAX_LOG_ENTRIES));
  }

  getLatestReportJson(): string {
    const latest = this.entries()[0];
    return JSON.stringify(
      {
        app: 'Ritvena',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
        latestOperation: latest ?? null,
      },
      null,
      2,
    );
  }

  clear(): void {
    this.entries.set([]);
  }
}
