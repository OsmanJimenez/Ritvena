import { SessionSafetyService } from '../../core/native/session-safety.service';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { planExportStrategy } from '../../domain/export/export-planner';
import { ExportResultItem } from '../../domain/media/media.models';
import { AudioEditParams } from '../../domain/operations/operation.models';
import { FileSaverService } from '../../engines/export/file-saver.service';
import { MediabunnyEngine } from '../../engines/video/mediabunny.engine';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { ExportPanelComponent } from '../../shared/components/export-panel.component';
import { MediaDropzoneComponent } from '../../shared/components/media-dropzone.component';
import { MediaPlayerComponent } from '../../shared/player/media-player.component';

@Component({
  selector: 'rv-audio',
  standalone: true,
  imports: [FormsModule, MediaDropzoneComponent, MediaPlayerComponent, ExportPanelComponent],
  template: `
    <div class="rv-page">
      <header class="rv-page-header">
        <div>
          <h1>Editar audio</h1>
          <p>Elimina el audio original sin recodificar el vídeo, ajusta el volumen o extrae la pista de audio.</p>
        </div>
      </header>

      @if (!asset()) {
        <rv-media-dropzone
          title="Importa tu vídeo"
          [loading]="importing()"
          [errorMessage]="importError()"
          (filesSelected)="onImport($event)"
        />
      } @else {
        <div class="rv-workspace-grid">
          <div class="rv-card">
            <rv-media-player
              [asset]="asset()"
              [muted]="action() === 'mute'"
              [volume]="action() === 'volume' ? Math.min(1, volume()) : 1"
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
              <div class="rv-card-title">Operación de audio</div>

              <div class="rv-segmented rv-segmented--wrap">
                <button
                  type="button"
                  [class.is-active]="action() === 'mute'"
                  (click)="action.set('mute')"
                >
                  Eliminar audio
                </button>
                <button
                  type="button"
                  [class.is-active]="action() === 'volume'"
                  (click)="action.set('volume')"
                >
                  Ajustar volumen
                </button>
                <button
                  type="button"
                  [class.is-active]="action() === 'extract-audio'"
                  (click)="action.set('extract-audio')"
                >
                  Extraer audio
                </button>
              </div>

              @if (action() === 'mute') {
                <p style="margin: 0; font-size: 0.85rem; color: var(--rv-text-muted);">
                  Se conservará el vídeo original sin pérdida de calidad y se eliminará completamente la pista de audio.
                </p>
              }

              @if (action() === 'volume') {
                <div class="rv-field">
                  <label for="aud-vol">Volumen resultante ({{ Math.round(volume() * 100) }} %)</label>
                  <input
                    id="aud-vol"
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    [ngModel]="volume()"
                    (ngModelChange)="volume.set(+$event)"
                  />
                </div>
              }

              @if (action() === 'extract-audio') {
                <p style="margin: 0; font-size: 0.85rem; color: var(--rv-text-muted);">
                  Exporta únicamente la pista sonora en formato M4A (AAC) o WAV sin vídeo.
                </p>
              }
            </div>

            <rv-export-panel
              [plan]="plan()"
              [audioOnly]="action() === 'extract-audio'"
              [primaryActionLabel]="ctaLabel()"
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
export class AudioComponent {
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

  readonly action = signal<AudioEditParams['action']>('mute');
  readonly volume = signal(1.0);

  readonly exportError = signal<string | null>(null);
  readonly lastResult = signal<ExportResultItem | null>(null);
  readonly chainedNotice = signal(false);
  private abortController: AbortController | null = null;

  readonly ctaLabel = computed(() => {
    switch (this.action()) {
      case 'mute':
        return 'Exportar vídeo sin audio';
      case 'volume':
        return 'Exportar con volumen ajustado';
      case 'extract-audio':
        return 'Extraer pista de audio';
    }
  });

  readonly plan = computed(() => {
    const a = this.asset();
    if (!a) {
      return null;
    }
    const cfg =
      this.action() === 'extract-audio'
        ? { ...this.workspace.exportConfig(), format: 'm4a' as const }
        : this.workspace.exportConfig();
    return planExportStrategy({
      operation: 'audio-edit',
      assets: [a],
      config: cfg,
      capabilities: this.caps.capabilities(),
      requiresAudioMix: this.action() === 'volume',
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

    try {
      const result = await this.engine.editAudio(
        a,
        { action: this.action(), volume: this.volume() },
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
        this.exportError.set(err instanceof Error ? err.message : 'Error al procesar el audio.');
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
