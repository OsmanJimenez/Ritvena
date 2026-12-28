import { SessionSafetyService } from '../../core/native/session-safety.service';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIconButton } from '@osmanjimenez/atralume/icon-button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { checkMergeCompatibility, planExportStrategy } from '../../domain/export/export-planner';
import { ExportResultItem, MediaAsset } from '../../domain/media/media.models';
import { formatFileSize, formatTimecode } from '../../domain/time/timecode';
import { FileSaverService } from '../../engines/export/file-saver.service';
import { MediabunnyEngine } from '../../engines/video/mediabunny.engine';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { ExportPanelComponent } from '../../shared/components/export-panel.component';
import { MediaDropzoneComponent } from '../../shared/components/media-dropzone.component';

interface ClipRange {
  startSec: number;
  endSec: number;
}

@Component({
  selector: 'rv-merge',
  standalone: true,
  imports: [
    FormsModule,
    AtralumeButton,
    AtralumeIconButton,
    AtralumeIcon,
    MediaDropzoneComponent,
    ExportPanelComponent,
  ],
  template: `
    <div class="rv-page">
      <header class="rv-page-header">
        <div>
          <h1>Unir vídeos</h1>
          <p>Ordena varios clips, ajusta opcionalmente su inicio y fin, y expórtalos en un único archivo.</p>
        </div>
        @if (videos().length > 0) {
          <span class="rv-badge rv-badge--accent rv-mono">
            Duración total: {{ formatTime(totalDuration()) }}
          </span>
        }
      </header>

      <div class="rv-workspace-grid">
        <div class="rv-stack">
          <rv-media-dropzone
            title="Agrega vídeos para unir"
            subtitle="Puedes seleccionar varios archivos a la vez · MP4, MOV, WebM, MKV"
            buttonLabel="Agregar vídeos"
            [multiple]="true"
            [compact]="videos().length > 0"
            [loading]="importing()"
            [errorMessage]="importError()"
            (filesSelected)="onImport($event)"
          />

          @if (videos().length > 0) {
            <div class="rv-card rv-stack">
              <div class="rv-card-title">
                <span>Secuencia ({{ videos().length }} clips)</span>
                <div class="rv-row">
                  <button atrButton appearance="outlined" size="small" type="button" (click)="sortBy('name')">
                    Nombre
                  </button>
                  <button atrButton appearance="outlined" size="small" type="button" (click)="sortBy('duration')">
                    Duración
                  </button>
                  <button atrButton appearance="outlined" size="small" type="button" (click)="sortBy('random')">
                    <atr-icon name="shuffle"></atr-icon>
                    Aleatorio
                  </button>
                </div>
              </div>

              @if (!compatibility().compatible) {
                <div class="rv-alert rv-alert--warning">
                  <strong>Diferencias técnicas detectadas:</strong>
                  {{ compatibility().reasons.join(' ') }}
                  Ritvena homogeneizará los clips automáticamente con WebCodecs.
                </div>
              }

              <div class="rv-clip-list">
                @for (clip of videos(); track clip.id; let i = $index) {
                  <div class="rv-clip-card">
                    <span class="rv-clip-num rv-mono">{{ i + 1 }}</span>

                    @if (clip.thumbnailUrl) {
                      <img [src]="clip.thumbnailUrl" [alt]="clip.name" class="rv-clip-thumb" />
                    } @else {
                      <div class="rv-clip-thumb rv-clip-thumb--empty">
                        <atr-icon name="film"></atr-icon>
                      </div>
                    }

                    <div class="rv-clip-body">
                      <strong [title]="clip.name">{{ clip.name }}</strong>
                      <span class="rv-mono rv-clip-meta">
                        @if (clip.metadata.video; as v) {
                          {{ v.displayWidth }}×{{ v.displayHeight }} ·
                        }
                        {{ formatTime(getRange(clip).endSec - getRange(clip).startSec) }} ·
                        {{ formatSize(clip.metadata.sizeBytes) }}
                      </span>

                      <div class="rv-clip-trim-row">
                        <label>
                          Inicio (s)
                          <input
                            type="number"
                            min="0"
                            [max]="clip.metadata.duration"
                            step="0.5"
                            [ngModel]="getRange(clip).startSec"
                            (ngModelChange)="updateRange(clip, +$event, getRange(clip).endSec)"
                          />
                        </label>
                        <label>
                          Fin (s)
                          <input
                            type="number"
                            min="0.2"
                            [max]="clip.metadata.duration"
                            step="0.5"
                            [ngModel]="getRange(clip).endSec"
                            (ngModelChange)="updateRange(clip, getRange(clip).startSec, +$event)"
                          />
                        </label>
                      </div>
                    </div>

                    <div class="rv-clip-actions">
                      <button
                        atrIconButton
                        type="button"
                        aria-label="Subir clip"
                        [disabled]="i === 0"
                        (click)="workspace.reorderVideos(i, i - 1)"
                      >
                        <atr-icon name="arrow-up"></atr-icon>
                      </button>
                      <button
                        atrIconButton
                        type="button"
                        aria-label="Bajar clip"
                        [disabled]="i === videos().length - 1"
                        (click)="workspace.reorderVideos(i, i + 1)"
                      >
                        <atr-icon name="arrow-down"></atr-icon>
                      </button>
                      <button
                        atrIconButton
                        type="button"
                        aria-label="Quitar clip"
                        (click)="workspace.removeAsset(clip.id, 'video')"
                      >
                        <atr-icon name="trash"></atr-icon>
                      </button>
                    </div>
                  </div>
                }
              </div>
            </div>
          }
        </div>

        <rv-export-panel
          [plan]="plan()"
          [primaryActionLabel]="'Unir ' + videos().length + ' vídeos'"
          [disabled]="videos().length < 2"
          [errorMessage]="exportError()"
          [lastResult]="lastResult()"
          [chainedNotice]="chainedNotice()"
          (exportRequested)="runExport()"
          (cancelRequested)="cancelExport()"
          (downloadAgain)="saveResult($event)"
          (chainRequested)="chainResult($event)"
        />
      </div>
    </div>
  `,
  styles: `
    .rv-clip-list {
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .rv-clip-card {
      display: flex;
      align-items: center;
      gap: 0.7rem;
      padding: 0.65rem;
      border-radius: var(--rv-radius-md);
      border: 1px solid var(--rv-border);
      background: var(--rv-bg-subtle);
      flex-wrap: wrap;
    }

    .rv-clip-num {
      width: 24px;
      height: 24px;
      border-radius: 999px;
      background: var(--rv-accent-soft);
      color: var(--rv-accent);
      display: grid;
      place-items: center;
      font-size: 0.78rem;
      font-weight: 700;
      flex-shrink: 0;
    }

    .rv-clip-thumb {
      width: 72px;
      height: 48px;
      border-radius: 6px;
      object-fit: cover;
      background: #000;
      flex-shrink: 0;
    }

    .rv-clip-thumb--empty {
      display: grid;
      place-items: center;
      color: var(--rv-text-muted);
    }

    .rv-clip-body {
      flex: 1;
      min-width: 170px;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;

      strong {
        font-size: 0.86rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    .rv-clip-meta {
      font-size: 0.75rem;
      color: var(--rv-text-muted);
    }

    .rv-clip-trim-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.25rem;

      label {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.74rem;
        color: var(--rv-text-muted);
      }

      input {
        width: 72px;
        padding: 0.2rem 0.4rem;
        border-radius: 6px;
        border: 1px solid var(--rv-border-strong);
        background: var(--rv-bg);
        color: var(--rv-text);
        font-size: 0.8rem;
      }
    }

    .rv-clip-actions {
      display: flex;
      align-items: center;
      gap: 0.1rem;
      margin-left: auto;
    }
  `,
})
export class MergeComponent {
  readonly workspace = inject(WorkspaceStateService);
  private readonly engine = inject(MediabunnyEngine);
  private readonly saver = inject(FileSaverService);
  private readonly safety = inject(SessionSafetyService);
  private readonly caps = inject(CapabilitiesService);

  readonly videos = this.workspace.videoAssets;
  readonly importing = signal(false);
  readonly importError = signal<string | null>(null);
  readonly exportError = signal<string | null>(null);
  readonly lastResult = signal<ExportResultItem | null>(null);
  readonly chainedNotice = signal(false);

  private readonly clipRanges = signal<Record<string, ClipRange>>({});
  private abortController: AbortController | null = null;

  readonly compatibility = computed(() => checkMergeCompatibility(this.videos()));

  readonly totalDuration = computed(() =>
    this.videos().reduce((sum, clip) => {
      const r = this.getRange(clip);
      return sum + Math.max(0, r.endSec - r.startSec);
    }, 0),
  );

  readonly plan = computed(() => {
    const list = this.videos();
    if (list.length < 2) {
      return null;
    }
    return planExportStrategy({
      operation: 'merge',
      assets: list,
      config: this.workspace.exportConfig(),
      capabilities: this.caps.capabilities(),
    });
  });

  async onImport(files: File[]): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('import',async()=>{
    this.importing.set(true);
    this.importError.set(null);
    try {
      for (const file of files) {
        const asset = await this.engine.inspectFile(file);
        this.workspace.addAsset(asset);
      }
    } catch (err) {
      this.importError.set(err instanceof Error ? err.message : 'Error al importar vídeos.');
    } finally {
      this.importing.set(false);
    }
    });
  }

  getRange(clip: MediaAsset): ClipRange {
    const saved = this.clipRanges()[clip.id];
    if (saved) {
      return saved;
    }
    return { startSec: 0, endSec: Math.round(clip.metadata.duration * 10) / 10 };
  }

  updateRange(clip: MediaAsset, start: number, end: number): void {
    const dur = clip.metadata.duration;
    const safeStart = Math.max(0, Math.min(start, Math.max(0, dur - 0.2)));
    const safeEnd = Math.max(safeStart + 0.2, Math.min(end, dur));
    this.clipRanges.update((map) => ({
      ...map,
      [clip.id]: { startSec: safeStart, endSec: safeEnd },
    }));
  }

  sortBy(mode: 'name' | 'duration' | 'random'): void {
    this.workspace.videoAssets.update((list) => {
      const next = [...list];
      if (mode === 'name') {
        next.sort((a, b) => a.name.localeCompare(b.name));
      } else if (mode === 'duration') {
        next.sort((a, b) => a.metadata.duration - b.metadata.duration);
      } else {
        for (let i = next.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [next[i], next[j]] = [next[j], next[i]];
        }
      }
      return next;
    });
  }

  async runExport(): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('render',async()=>{
    const list = this.videos();
    if (list.length < 2) {
      return;
    }
    this.exportError.set(null);
    this.chainedNotice.set(false);
    this.abortController = new AbortController();

    try {
      const clips = list.map((asset) => {
        const r = this.getRange(asset);
        return { assetId: asset.id, startSec: r.startSec, endSec: r.endSec };
      });
      const result = await this.engine.mergeVideos(
        list,
        clips,
        this.workspace.exportConfig(),
        (p) => this.workspace.setProgress(p),
        this.abortController.signal,
      );
      this.lastResult.set(result);
      this.workspace.setProgress(null);
      await this.saver.requireSave(result.blob, result.filename);
    } catch (err) {
      this.workspace.setProgress(null);
      if ((err as DOMException)?.name === 'AbortError') {
        this.exportError.set('Unión cancelada.');
      } else {
        this.exportError.set(err instanceof Error ? err.message : 'Error al unir los vídeos.');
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

  formatSize(bytes: number): string {
    return formatFileSize(bytes);
  }
}
