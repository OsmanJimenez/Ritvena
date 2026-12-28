import { SessionSafetyService } from '../../core/native/session-safety.service';
import { Component, ElementRef, OnDestroy, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { planExportStrategy } from '../../domain/export/export-planner';
import { ExportResultItem } from '../../domain/media/media.models';
import { MusicMixMode, MusicOperationParams } from '../../domain/operations/operation.models';
import { formatTimecode, parseTimecode } from '../../domain/time/timecode';
import { FileSaverService } from '../../engines/export/file-saver.service';
import { MediabunnyEngine } from '../../engines/video/mediabunny.engine';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { ExportPanelComponent } from '../../shared/components/export-panel.component';
import { MediaDropzoneComponent } from '../../shared/components/media-dropzone.component';
import { MediaPlayerComponent } from '../../shared/player/media-player.component';
import { AudioWaveformComponent } from '../../shared/waveform/audio-waveform.component';

@Component({
  selector: 'rv-music',
  standalone: true,
  imports: [
    FormsModule,
    AtralumeButton,
    AtralumeIcon,
    MediaDropzoneComponent,
    MediaPlayerComponent,
    AudioWaveformComponent,
    ExportPanelComponent,
  ],
  template: `
    <div class="rv-page">
      <header class="rv-page-header">
        <div>
          <h1>Agregar música</h1>
          <p>
            Elige el momento exacto del vídeo y el fragmento exacto de tu canción, ajusta volúmenes y fundidos.
          </p>
        </div>
      </header>

      @if (!videoAsset()) {
        <rv-media-dropzone
          title="Primero importa tu vídeo"
          [loading]="importingVideo()"
          [errorMessage]="importError()"
          (filesSelected)="onImportVideo($event)"
        />
      } @else {
        <div class="rv-workspace-grid">
          <div class="rv-stack">
            <div class="rv-card">
              <rv-media-player
                #player
                [asset]="videoAsset()"
                [muted]="mixMode() === 'replace'"
                [volume]="originalVolume()"
                (playStateChange)="onVideoPlayChange($event)"
                (timeChange)="onVideoTimeUpdate($event)"
                (replaceRequested)="replaceVideo.set(true)"
              />

              <!-- Hidden synchronized preview audio element -->
              @if (audioAsset(); as song) {
                <audio #previewAudio [src]="song.objectUrl" preload="auto"></audio>
              }

              @if (replaceVideo()) {
                <div style="margin-top: 0.75rem;">
                  <rv-media-dropzone
                    title="Cambiar vídeo"
                    [compact]="true"
                    [loading]="importingVideo()"
                    (filesSelected)="onImportVideo($event)"
                  />
                </div>
              }
            </div>

            <!-- Music file import + WaveSurfer waveform -->
            <div class="rv-card rv-stack">
              <div class="rv-card-title">
                <span>Pista musical</span>
                @if (audioAsset(); as song) {
                  <span class="rv-badge rv-badge--accent">{{ song.name }}</span>
                }
              </div>

              @if (!audioAsset()) {
                <rv-media-dropzone
                  title="Importa una canción o audio"
                  subtitle="MP3, WAV, M4A, AAC, OGG, FLAC · 100 % local"
                  buttonLabel="Elegir música"
                  accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                  icon="music"
                  [compact]="true"
                  [loading]="importingAudio()"
                  [errorMessage]="audioError()"
                  (filesSelected)="onImportAudio($event)"
                />
              } @else {
                <rv-audio-waveform
                  [audioUrl]="audioAsset()!.objectUrl"
                  [regionStart]="musicStartSec()"
                  [regionEnd]="musicRegionEnd()"
                  (regionChanged)="onWaveformRegionChange($event)"
                />
                <div class="rv-row" style="justify-content: flex-end;">
                  <button
                    atrButton
                    appearance="text"
                    size="small"
                    type="button"
                    (click)="clearAudio()"
                  >
                    <atr-icon name="trash"></atr-icon>
                    Cambiar canción
                  </button>
                </div>
              }
            </div>
          </div>

          <div class="rv-stack">
            <div class="rv-card rv-stack">
              <div class="rv-card-title">Mezcla y sincronización</div>

              <div class="rv-field">
                <label>Modo de audio</label>
                <div class="rv-segmented">
                  <button
                    type="button"
                    [class.is-active]="mixMode() === 'mix'"
                    (click)="mixMode.set('mix')"
                  >
                    Mantener ambos
                  </button>
                  <button
                    type="button"
                    [class.is-active]="mixMode() === 'replace'"
                    (click)="mixMode.set('replace')"
                  >
                    Reemplazar original
                  </button>
                </div>
              </div>

              <!-- CA-05: Clear separation of video start vs song start -->
              <div class="rv-field-grid">
                <div class="rv-field">
                  <label for="m-vstart">Inicio en el vídeo</label>
                  <input
                    id="m-vstart"
                    type="text"
                    class="rv-mono"
                    [ngModel]="formatTime(videoStartSec())"
                    (change)="onVideoStartInput($any($event.target).value)"
                  />
                  <small style="color: var(--rv-text-muted); font-size: 0.75rem;">
                    Segundo del vídeo donde entra la música
                  </small>
                </div>

                <div class="rv-field">
                  <label for="m-sstart">Inicio dentro de la canción</label>
                  <input
                    id="m-sstart"
                    type="text"
                    class="rv-mono"
                    [ngModel]="formatTime(musicStartSec())"
                    (change)="onMusicStartInput($any($event.target).value)"
                  />
                  <small style="color: var(--rv-text-muted); font-size: 0.75rem;">
                    Ej. 01:25 para empezar desde el coro
                  </small>
                </div>
              </div>

              <!-- CA-06: Independent volumes -->
              <div class="rv-field-grid">
                <div class="rv-field">
                  <label for="m-vol">Volumen música ({{ Math.round(musicVolume() * 100) }} %)</label>
                  <input
                    id="m-vol"
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.05"
                    [ngModel]="musicVolume()"
                    (ngModelChange)="musicVolume.set(+$event)"
                  />
                </div>

                <div class="rv-field">
                  <label for="o-vol">
                    Volumen original ({{ mixMode() === 'replace' ? '0' : Math.round(originalVolume() * 100) }} %)
                  </label>
                  <input
                    id="o-vol"
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.05"
                    [disabled]="mixMode() === 'replace'"
                    [ngModel]="originalVolume()"
                    (ngModelChange)="originalVolume.set(+$event)"
                  />
                </div>
              </div>

              <!-- Fade in / Fade out -->
              <div class="rv-field-grid">
                <div class="rv-field">
                  <label for="m-fi">Fade in ({{ fadeInSec() }} s)</label>
                  <input
                    id="m-fi"
                    type="range"
                    min="0"
                    max="10"
                    step="0.5"
                    [ngModel]="fadeInSec()"
                    (ngModelChange)="fadeInSec.set(+$event)"
                  />
                </div>

                <div class="rv-field">
                  <label for="m-fo">Fade out ({{ fadeOutSec() }} s)</label>
                  <input
                    id="m-fo"
                    type="range"
                    min="0"
                    max="10"
                    step="0.5"
                    [ngModel]="fadeOutSec()"
                    (ngModelChange)="fadeOutSec.set(+$event)"
                  />
                </div>
              </div>

              <div class="rv-row">
                <label style="display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.85rem;">
                  <input
                    type="checkbox"
                    [checked]="loopMusic()"
                    (change)="loopMusic.set($any($event.target).checked)"
                  />
                  Repetir canción si es más corta
                </label>

                <label style="display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.85rem;">
                  <input
                    type="checkbox"
                    [checked]="trimToVideoEnd()"
                    (change)="trimToVideoEnd.set($any($event.target).checked)"
                  />
                  Recortar al terminar el vídeo
                </label>
              </div>
            </div>

            <rv-export-panel
              [plan]="plan()"
              primaryActionLabel="Exportar vídeo con música"
              [disabled]="!audioAsset()"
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
export class MusicComponent implements OnDestroy {
  private readonly workspace = inject(WorkspaceStateService);
  private readonly engine = inject(MediabunnyEngine);
  private readonly saver = inject(FileSaverService);
  private readonly safety = inject(SessionSafetyService);
  private readonly caps = inject(CapabilitiesService);

  @ViewChild('previewAudio') private previewAudio?: ElementRef<HTMLAudioElement>;

  readonly Math = Math;
  readonly videoAsset = this.workspace.activeVideo;
  readonly audioAsset = this.workspace.activeAudio;

  readonly importingVideo = signal(false);
  readonly importingAudio = signal(false);
  readonly importError = signal<string | null>(null);
  readonly audioError = signal<string | null>(null);
  readonly replaceVideo = signal(false);

  readonly mixMode = signal<MusicMixMode>('mix');
  readonly videoStartSec = signal(0);
  readonly musicStartSec = signal(0);
  readonly musicDurationSec = signal<number | null>(null);
  readonly musicVolume = signal(0.85);
  readonly originalVolume = signal(0.35);
  readonly fadeInSec = signal(1.5);
  readonly fadeOutSec = signal(2);
  readonly loopMusic = signal(false);
  readonly trimToVideoEnd = signal(true);

  readonly exportError = signal<string | null>(null);
  readonly lastResult = signal<ExportResultItem | null>(null);
  readonly chainedNotice = signal(false);

  private abortController: AbortController | null = null;
  private videoPlaying = false;

  readonly musicRegionEnd = computed(() => {
    const songDur = this.audioAsset()?.metadata.duration ?? 30;
    const vidDur = this.videoAsset()?.metadata.duration ?? 30;
    const desired = this.musicDurationSec() ?? Math.max(1, vidDur - this.videoStartSec());
    return Math.min(songDur, this.musicStartSec() + desired);
  });

  readonly plan = computed(() => {
    const v = this.videoAsset();
    const a = this.audioAsset();
    if (!v || !a) {
      return null;
    }
    return planExportStrategy({
      operation: 'music',
      assets: [v, a],
      config: this.workspace.exportConfig(),
      capabilities: this.caps.capabilities(),
      requiresAudioMix: true,
    });
  });

  ngOnDestroy(): void {
    this.previewAudio?.nativeElement.pause();
  }

  async onImportVideo(files: File[]): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('import',async()=>{
    const file = files[0];
    if (!file) {
      return;
    }
    this.importingVideo.set(true);
    this.importError.set(null);
    try {
      const asset = await this.engine.inspectFile(file);
      this.workspace.replaceActiveVideo(asset);
      this.replaceVideo.set(false);
    } catch (err) {
      this.importError.set(err instanceof Error ? err.message : 'Archivo de vídeo no compatible.');
    } finally {
      this.importingVideo.set(false);
    }
    });
  }

  async onImportAudio(files: File[]): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('import',async()=>{
    const file = files[0];
    if (!file) {
      return;
    }
    this.importingAudio.set(true);
    this.audioError.set(null);
    try {
      const asset = await this.engine.inspectFile(file);
      this.workspace.addAsset({ ...asset, kind: 'audio' });
    } catch (err) {
      this.audioError.set(err instanceof Error ? err.message : 'Archivo de audio no compatible.');
    } finally {
      this.importingAudio.set(false);
    }
    });
  }

  clearAudio(): void {
    const a = this.audioAsset();
    if (a) {
      this.workspace.removeAsset(a.id, 'audio');
    }
  }

  onWaveformRegionChange(region: { start: number; end: number }): void {
    this.musicStartSec.set(region.start);
    this.musicDurationSec.set(Math.max(0.5, Math.round((region.end - region.start) * 10) / 10));
  }

  onVideoStartInput(raw: string): void {
    const parsed = parseTimecode(raw);
    if (parsed !== null) {
      this.videoStartSec.set(Math.max(0, Math.min(parsed, this.videoAsset()?.metadata.duration ?? parsed)));
    }
  }

  onMusicStartInput(raw: string): void {
    const parsed = parseTimecode(raw);
    if (parsed !== null) {
      this.musicStartSec.set(Math.max(0, Math.min(parsed, this.audioAsset()?.metadata.duration ?? parsed)));
    }
  }

  onVideoPlayChange(playing: boolean): void {
    this.videoPlaying = playing;
    const audioEl = this.previewAudio?.nativeElement;
    if (!audioEl) {
      return;
    }
    if (!playing) {
      audioEl.pause();
    }
  }

  onVideoTimeUpdate(videoSec: number): void {
    const audioEl = this.previewAudio?.nativeElement;
    if (!audioEl || !this.videoPlaying) {
      return;
    }
    audioEl.volume = Math.max(0, Math.min(1, this.musicVolume()));
    const startInVideo = this.videoStartSec();
    if (videoSec < startInVideo) {
      if (!audioEl.paused) {
        audioEl.pause();
      }
      return;
    }

    const expectedAudioTime = this.musicStartSec() + (videoSec - startInVideo);
    if (audioEl.paused && expectedAudioTime < (audioEl.duration || Infinity)) {
      audioEl.currentTime = expectedAudioTime;
      void audioEl.play().catch(() => undefined);
    } else if (Math.abs(audioEl.currentTime - expectedAudioTime) > 0.35) {
      audioEl.currentTime = expectedAudioTime;
    }
  }

  async runExport(): Promise<void> {
    if(this.safety.busy())return;
    await this.safety.run('render',async()=>{
    const video = this.videoAsset();
    const audio = this.audioAsset();
    if (!video || !audio) {
      return;
    }
    this.exportError.set(null);
    this.chainedNotice.set(false);
    this.abortController = new AbortController();

    const params: MusicOperationParams = {
      audioAssetId: audio.id,
      mixMode: this.mixMode(),
      videoStartSec: this.videoStartSec(),
      musicStartSec: this.musicStartSec(),
      musicDurationSec: this.musicDurationSec(),
      musicVolume: this.musicVolume(),
      originalVolume: this.originalVolume(),
      fadeInSec: this.fadeInSec(),
      fadeOutSec: this.fadeOutSec(),
      loopMusic: this.loopMusic(),
      trimToVideoEnd: this.trimToVideoEnd(),
    };

    try {
      const result = await this.engine.addMusicToVideo(
        video,
        audio,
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
        this.exportError.set(err instanceof Error ? err.message : 'Error al mezclar la música.');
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
