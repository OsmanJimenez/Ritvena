import { SessionSafetyService } from '../../core/native/session-safety.service';
import { Component, ViewChild, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { planExportStrategy } from '../../domain/export/export-planner';
import { ExportResultItem, PrecisionMode } from '../../domain/media/media.models';
import { clampTime, formatTimecode, parseTimecode } from '../../domain/time/timecode';
import { FileSaverService } from '../../engines/export/file-saver.service';
import { MediabunnyEngine } from '../../engines/video/mediabunny.engine';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { ExportPanelComponent } from '../../shared/components/export-panel.component';
import { MediaDropzoneComponent } from '../../shared/components/media-dropzone.component';
import { MediaPlayerComponent } from '../../shared/player/media-player.component';

@Component({
  selector: 'rv-trim',
  standalone: true,
  imports: [
    FormsModule,
    AtralumeButton,
    MediaDropzoneComponent,
    MediaPlayerComponent,
    ExportPanelComponent,
  ],
  template: `
    <div class="rv-page">
      <header class="rv-page-header">
        <div>
          <h1>Cortar vídeo</h1>
          <p>Conserva exactamente el fragmento que necesitas o elimina una sección sin pasos extra.</p>
        </div>
      </header>

      @if (!asset()) {
        <rv-media-dropzone
          title="Importa el vídeo que quieres cortar"
          [loading]="importing()"
          [errorMessage]="importError()"
          (filesSelected)="onImport($event)"
        />
      } @else {
        <div class="rv-workspace-grid">
          <div class="rv-card">
            <rv-media-player
              #player
              [asset]="asset()"
              [rangeStart]="startSec()"
              [rangeEnd]="endSec()"
              [rangeMode]="mode()"
              (timeChange)="playerTime.set($event)"
              (replaceRequested)="replaceMode.set(true)"
            />

            @if (replaceMode()) {
              <div style="margin-top: 0.85rem;">
                <rv-media-dropzone
                  title="Reemplazar vídeo actual"
                  subtitle="Selecciona otro archivo local"
                  buttonLabel="Cambiar archivo"
                  [compact]="true"
                  [loading]="importing()"
                  [errorMessage]="importError()"
                  (filesSelected)="onImport($event)"
                />
              </div>
            }
          </div>

          <div class="rv-stack">
            <div class="rv-card rv-stack">
              <div class="rv-card-title">
                <span>Selección del corte</span>
                <span class="rv-badge rv-badge--accent rv-mono">
                  {{ formatTime(selectedDuration()) }}
                </span>
              </div>

              <!-- Keep vs Remove toggle -->
              <div class="rv-field">
                <label>Acción sobre el intervalo</label>
                <div class="rv-segmented">
                  <button
                    type="button"
                    [class.is-active]="mode() === 'keep'"
                    (click)="mode.set('keep')"
                  >
                    Conservar intervalo
                  </button>
                  <button
                    type="button"
                    [class.is-active]="mode() === 'remove'"
                    (click)="mode.set('remove')"
                  >
                    Eliminar intervalo
                  </button>
                </div>
              </div>

              <!-- Start & End time controls -->
              <div class="rv-field-grid">
                <div class="rv-field">
                  <label for="trim-start">Inicio</label>
                  <input
                    id="trim-start"
                    type="text"
                    class="rv-mono"
                    [ngModel]="startText()"
                    (change)="onStartTextChange($any($event.target).value)"
                  />
                  <input
                    type="range"
                    [min]="0"
                    [max]="duration()"
                    [step]="0.1"
                    [value]="startSec()"
                    (input)="setStart(+$any($event.target).value)"
                    aria-label="Ajustar tiempo de inicio"
                  />
                  <button
                    atrButton
                    appearance="outlined"
                    size="small"
                    type="button"
                    (click)="setStart(playerTime())"
                  >
                    Usar tiempo actual
                  </button>
                </div>

                <div class="rv-field">
                  <label for="trim-end">Fin</label>
                  <input
                    id="trim-end"
                    type="text"
                    class="rv-mono"
                    [ngModel]="endText()"
                    (change)="onEndTextChange($any($event.target).value)"
                  />
                  <input
                    type="range"
                    [min]="0"
                    [max]="duration()"
                    [step]="0.1"
                    [value]="endSec()"
                    (input)="setEnd(+$any($event.target).value)"
                    aria-label="Ajustar tiempo de fin"
                  />
                  <button
                    atrButton
                    appearance="outlined"
                    size="small"
                    type="button"
                    (click)="setEnd(playerTime())"
                  >
                    Usar tiempo actual
                  </button>
                </div>
              </div>

              <!-- Precision mode -->
              <div class="rv-field">
                <label>Precisión del corte</label>
                <div class="rv-segmented">
                  <button
                    type="button"
                    [class.is-active]="precision() === 'fast-keyframe'"
                    (click)="setPrecision('fast-keyframe')"
                  >
                    Rápido (sin recodificar)
                  </button>
                  <button
                    type="button"
                    [class.is-active]="precision() === 'precise-reencode'"
                    (click)="setPrecision('precise-reencode')"
                  >
                    Preciso (fotograma exacto)
                  </button>
                </div>
                <small style="color: var(--rv-text-muted); font-size: 0.78rem;">
                  @if (precision() === 'fast-keyframe') {
                    Exportación instantánea sin pérdida generacional; el inicio se ajusta al fotograma clave más cercano.
                  } @else {
                    Recodifica con WebCodecs para cortar exactamente en el segundo indicado.
                  }
                </small>
              </div>
            </div>

            <rv-export-panel
              [plan]="plan()"
              [primaryActionLabel]="mode() === 'keep' ? 'Exportar recorte' : 'Exportar sin la sección'"
              [disabled]="!isValidRange()"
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
      }
    </div>
  `,
})
export class TrimComponent {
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

  readonly mode = signal<'keep' | 'remove'>('keep');
  readonly startSec = signal(0);
  readonly endSec = signal(10);
  readonly playerTime = signal(0);
  readonly precision = signal<PrecisionMode>('fast-keyframe');

  readonly exportError = signal<string | null>(null);
  readonly lastResult = signal<ExportResultItem | null>(null);
  readonly chainedNotice = signal(false);

  private abortController: AbortController | null = null;

  readonly duration = computed(() => this.asset()?.metadata.duration ?? 0);
  readonly startText = computed(() => formatTimecode(this.startSec()));
  readonly endText = computed(() => formatTimecode(this.endSec()));

  readonly selectedDuration = computed(() => {
    const dur = this.duration();
    const span = Math.max(0, this.endSec() - this.startSec());
    return this.mode() === 'keep' ? span : Math.max(0, dur - span);
  });

  readonly isValidRange = computed(() => {
    return this.duration() > 0 && this.endSec() - this.startSec() >= 0.2;
  });

  readonly plan = computed(() => {
    const a = this.asset();
    if (!a) {
      return null;
    }
    return planExportStrategy({
      operation: 'trim',
      assets: [a],
      config: { ...this.workspace.exportConfig(), precision: this.precision() },
      capabilities: this.caps.capabilities(),
    });
  });

  constructor() {
    effect(() => {
      const a = this.asset();
      if (a) {
        this.startSec.set(0);
        this.endSec.set(Math.max(0.2, Math.round(a.metadata.duration * 10) / 10));
        this.replaceMode.set(false);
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
      this.lastResult.set(null);
      this.chainedNotice.set(false);
    } catch (err) {
      this.importError.set(err instanceof Error ? err.message : 'Archivo no compatible.');
    } finally {
      this.importing.set(false);
    }
    });
  }

  setStart(sec: number): void {
    const clamped = clampTime(sec, 0, Math.max(0, this.endSec() - 0.2));
    this.startSec.set(Math.round(clamped * 10) / 10);
    this.player?.seekTo(this.startSec());
  }

  setEnd(sec: number): void {
    const clamped = clampTime(sec, Math.min(this.duration(), this.startSec() + 0.2), this.duration());
    this.endSec.set(Math.round(clamped * 10) / 10);
  }

  onStartTextChange(raw: string): void {
    const parsed = parseTimecode(raw);
    if (parsed !== null) {
      this.setStart(parsed);
    }
  }

  onEndTextChange(raw: string): void {
    const parsed = parseTimecode(raw);
    if (parsed !== null) {
      this.setEnd(parsed);
    }
  }

  setPrecision(p: PrecisionMode): void {
    this.precision.set(p);
    this.workspace.updateExportConfig({ precision: p });
  }

  async runExport(): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('render',async()=>{
    const a = this.asset();
    if (!a) {
      return;
    }
    this.exportError.set(null);
    this.chainedNotice.set(false);
    this.abortController = new AbortController();

    try {
      const result = await this.engine.trimVideo(
        a,
        {
          mode: this.mode(),
          start: this.startSec(),
          end: this.endSec(),
          precision: this.precision(),
        },
        this.workspace.exportConfig(),
        (prog) => this.workspace.setProgress(prog),
        this.abortController.signal,
      );
      this.lastResult.set(result);
      this.workspace.setProgress(null);
      await this.saver.requireSave(result.blob, result.filename);
    } catch (err) {
      this.workspace.setProgress(null);
      if ((err as DOMException)?.name === 'AbortError') {
        this.exportError.set('Operación cancelada.');
      } else {
        this.exportError.set(err instanceof Error ? err.message : 'Error al exportar el corte.');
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
    return formatTimecode(sec);
  }
}
