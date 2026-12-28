import { SessionSafetyService } from '../../core/native/session-safety.service';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { planExportStrategy } from '../../domain/export/export-planner';
import { ExportResultItem } from '../../domain/media/media.models';
import {
  AspectRatioPreset,
  FramingMode,
  ResizeOperationParams,
} from '../../domain/operations/operation.models';
import { FileSaverService } from '../../engines/export/file-saver.service';
import { MediabunnyEngine } from '../../engines/video/mediabunny.engine';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { ExportPanelComponent } from '../../shared/components/export-panel.component';
import { MediaDropzoneComponent } from '../../shared/components/media-dropzone.component';
import { MediaPlayerComponent } from '../../shared/player/media-player.component';

@Component({
  selector: 'rv-resize',
  standalone: true,
  imports: [FormsModule, MediaDropzoneComponent, MediaPlayerComponent, ExportPanelComponent],
  template: `
    <div class="rv-page">
      <header class="rv-page-header">
        <div>
          <h1>Adaptar formato y encuadre</h1>
          <p>Convierte a vertical 9:16, cuadrado 1:1, 4:5 o 16:9 con vista previa fiel antes de exportar.</p>
        </div>
      </header>

      @if (!asset()) {
        <rv-media-dropzone
          title="Importa el vídeo que quieres adaptar"
          [loading]="importing()"
          [errorMessage]="importError()"
          (filesSelected)="onImport($event)"
        />
      } @else {
        <div class="rv-workspace-grid">
          <div class="rv-card">
            <rv-media-player
              [asset]="asset()"
              [previewAspectRatio]="cssAspectRatio()"
              [previewObjectFit]="framing() === 'fill' ? 'cover' : 'contain'"
              [previewBackground]="framing() === 'solid-bg' ? backgroundColor() : '#05070a'"
              [previewBlurBackground]="framing() === 'blur-bg'"
              [previewTransform]="previewTransform()"
              (replaceRequested)="replaceMode.set(true)"
            />

            @if (replaceMode()) {
              <div style="margin-top: 0.75rem;">
                <rv-media-dropzone
                  title="Cambiar vídeo"
                  [compact]="true"
                  [loading]="importing()"
                  (filesSelected)="onImport($event)"
                />
              </div>
            }
          </div>

          <div class="rv-stack">
            <div class="rv-card rv-stack">
              <div class="rv-card-title">Relación de aspecto y composición</div>

              <div class="rv-field">
                <label>Relación de aspecto</label>
                <div class="rv-segmented rv-segmented--wrap">
                  @for (ratio of ratios; track ratio.value) {
                    <button
                      type="button"
                      [class.is-active]="aspectRatio() === ratio.value"
                      (click)="aspectRatio.set(ratio.value)"
                    >
                      {{ ratio.label }}
                    </button>
                  }
                </div>
              </div>

              <div class="rv-field">
                <label>Modo de composición</label>
                <div class="rv-segmented rv-segmented--wrap">
                  @for (mode of framingModes; track mode.value) {
                    <button
                      type="button"
                      [class.is-active]="framing() === mode.value"
                      (click)="framing.set(mode.value)"
                    >
                      {{ mode.label }}
                    </button>
                  }
                </div>
              </div>

              @if (framing() === 'solid-bg') {
                <div class="rv-field">
                  <label for="rz-color">Color de fondo</label>
                  <input
                    id="rz-color"
                    type="color"
                    [ngModel]="backgroundColor()"
                    (ngModelChange)="backgroundColor.set($event)"
                    style="width: 64px; height: 38px; padding: 2px; border-radius: 8px; border: 1px solid var(--rv-border-strong);"
                  />
                </div>
              }

              <div class="rv-field">
                <label for="rz-scale">Escala ({{ Math.round(scale() * 100) }} %)</label>
                <input
                  id="rz-scale"
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.05"
                  [ngModel]="scale()"
                  (ngModelChange)="scale.set(+$event)"
                />
              </div>

              <div class="rv-field-grid">
                <div class="rv-field">
                  <label for="rz-ox">Posición horizontal ({{ Math.round(offsetX() * 100) }} %)</label>
                  <input
                    id="rz-ox"
                    type="range"
                    min="-1"
                    max="1"
                    step="0.05"
                    [ngModel]="offsetX()"
                    (ngModelChange)="offsetX.set(+$event)"
                  />
                </div>
                <div class="rv-field">
                  <label for="rz-oy">Posición vertical ({{ Math.round(offsetY() * 100) }} %)</label>
                  <input
                    id="rz-oy"
                    type="range"
                    min="-1"
                    max="1"
                    step="0.05"
                    [ngModel]="offsetY()"
                    (ngModelChange)="offsetY.set(+$event)"
                  />
                </div>
              </div>
            </div>

            <rv-export-panel
              [plan]="plan()"
              [primaryActionLabel]="'Exportar en ' + aspectRatio()"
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
export class ResizeComponent {
  private readonly workspace = inject(WorkspaceStateService);
  private readonly engine = inject(MediabunnyEngine);
  private readonly saver = inject(FileSaverService);
  private readonly safety = inject(SessionSafetyService);
  private readonly caps = inject(CapabilitiesService);

  readonly Math = Math;
  readonly asset = this.workspace.activeVideo;
  readonly importing = signal(false);
  readonly importError = signal<string | null>(null);
  readonly replaceMode = signal(false);

  readonly aspectRatio = signal<AspectRatioPreset>('9:16');
  readonly framing = signal<FramingMode>('blur-bg');
  readonly backgroundColor = signal('#0f172a');
  readonly scale = signal(1);
  readonly offsetX = signal(0);
  readonly offsetY = signal(0);

  readonly exportError = signal<string | null>(null);
  readonly lastResult = signal<ExportResultItem | null>(null);
  readonly chainedNotice = signal(false);
  private abortController: AbortController | null = null;

  readonly ratios: Array<{ value: AspectRatioPreset; label: string }> = [
    { value: '9:16', label: '9:16 Vertical' },
    { value: '1:1', label: '1:1 Cuadrado' },
    { value: '4:5', label: '4:5 Retrato' },
    { value: '16:9', label: '16:9 Panorámico' },
    { value: 'original', label: 'Original' },
  ];

  readonly framingModes: Array<{ value: FramingMode; label: string }> = [
    { value: 'blur-bg', label: 'Fondo desenfocado' },
    { value: 'fill', label: 'Rellenar' },
    { value: 'fit', label: 'Ajustar' },
    { value: 'solid-bg', label: 'Fondo sólido' },
  ];

  readonly cssAspectRatio = computed(() => {
    switch (this.aspectRatio()) {
      case '9:16':
        return '9 / 16';
      case '16:9':
        return '16 / 9';
      case '1:1':
        return '1 / 1';
      case '4:5':
        return '4 / 5';
      default:
        return null;
    }
  });

  readonly previewTransform = computed(() => {
    const tx = this.offsetX() * 35;
    const ty = this.offsetY() * 35;
    return `translate(${tx}%, ${ty}%) scale(${this.scale()})`;
  });

  readonly plan = computed(() => {
    const a = this.asset();
    if (!a) {
      return null;
    }
    return planExportStrategy({
      operation: 'resize',
      assets: [a],
      config: this.workspace.exportConfig(),
      capabilities: this.caps.capabilities(),
      requiresVisualTransform: true,
    });
  });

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
      this.replaceMode.set(false);
    } catch (err) {
      this.importError.set(err instanceof Error ? err.message : 'Archivo no compatible.');
    } finally {
      this.importing.set(false);
    }
    });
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

    const params: ResizeOperationParams = {
      aspectRatio: this.aspectRatio(),
      framing: this.framing(),
      backgroundColor: this.backgroundColor(),
      scale: this.scale(),
      offsetX: this.offsetX(),
      offsetY: this.offsetY(),
    };

    try {
      const result = await this.engine.resizeVideo(
        a,
        params,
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
        this.exportError.set('Operación cancelada.');
      } else {
        this.exportError.set(err instanceof Error ? err.message : 'Error al adaptar el formato.');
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
}
