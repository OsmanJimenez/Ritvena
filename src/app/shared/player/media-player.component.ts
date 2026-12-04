import {
  Component,
  ElementRef,
  ViewChild,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIconButton } from '@osmanjimenez/atralume/icon-button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { MediaAsset } from '../../domain/media/media.models';
import { formatBitrate, formatFileSize, formatTimecode } from '../../domain/time/timecode';

@Component({
  selector: 'rv-media-player',
  standalone: true,
  imports: [AtralumeButton, AtralumeIconButton, AtralumeIcon],
  template: `
    <div class="rv-player-shell">
      <div
        class="rv-video-stage"
        [style.aspect-ratio]="previewAspectRatio() || null"
        [style.background]="previewBackground()"
      >
        @if (previewBlurBackground() && asset()) {
          <video
            class="rv-video-blur-bg"
            [src]="asset()!.objectUrl"
            muted
            playsinline
            aria-hidden="true"
          ></video>
        }

        @if (asset()) {
          <video
            #videoEl
            class="rv-video-el"
            [src]="asset()!.objectUrl"
            [poster]="asset()!.thumbnailUrl || ''"
            controls
            playsinline
            webkit-playsinline="true"
            preload="auto"
            [style.object-fit]="previewObjectFit()"
            [style.transform]="previewTransform()"
            (timeupdate)="onTimeUpdate()"
            (loadedmetadata)="onLoadedMetadata()"
            (play)="isPlaying.set(true); playbackError.set(null); playStateChange.emit(true)"
            (pause)="isPlaying.set(false); playStateChange.emit(false)"
            (ended)="isPlaying.set(false); playStateChange.emit(false)"
            (error)="onVideoError()"
          ></video>
        }
      </div>

      @if (playbackError()) {
        <div class="rv-alert rv-alert--warning" role="status">
          {{ playbackError() }}
        </div>
      }

      <!-- Scrubber bar with optional highlight range -->
      <div class="rv-scrubber-wrap">
        <div class="rv-track-bg">
          @if (rangeHighlightStyle()) {
            <div
              class="rv-track-range"
              [class.is-remove]="rangeMode() === 'remove'"
              [style.left.%]="rangeHighlightStyle()!.left"
              [style.width.%]="rangeHighlightStyle()!.width"
            ></div>
          }
          <input
            type="range"
            class="rv-scrubber"
            [min]="0"
            [max]="effectiveDuration()"
            [step]="0.05"
            [value]="currentTime()"
            (input)="onSeekInput($event)"
            aria-label="Línea de tiempo del vídeo"
          />
        </div>

        <div class="rv-time-row rv-mono">
          <span>{{ formatTime(currentTime()) }}</span>
          <span>{{ formatTime(effectiveDuration()) }}</span>
        </div>
      </div>

      <!-- Touch-friendly transport controls -->
      <div class="rv-transport">
        <div class="rv-transport-left">
          <button
            atrButton
            appearance="filled"
            size="small"
            type="button"
            (click)="togglePlay()"
            [attr.aria-label]="isPlaying() ? 'Pausar' : 'Reproducir'"
          >
            <atr-icon [name]="isPlaying() ? 'pause' : 'play'"></atr-icon>
            {{ isPlaying() ? 'Pausar' : 'Reproducir' }}
          </button>

          <button atrButton appearance="outlined" size="small" type="button" (click)="nudge(-5)">
            -5s
          </button>
          <button atrButton appearance="outlined" size="small" type="button" (click)="nudge(-0.1)">
            -0.1s
          </button>
          <button atrButton appearance="outlined" size="small" type="button" (click)="nudge(0.1)">
            +0.1s
          </button>
          <button atrButton appearance="outlined" size="small" type="button" (click)="nudge(5)">
            +5s
          </button>
        </div>

        @if (rangeStart() !== null && rangeEnd() !== null) {
          <button
            atrButton
            appearance="text"
            size="small"
            type="button"
            (click)="previewRange()"
          >
            <atr-icon name="play"></atr-icon>
            Ver selección
          </button>
        }
      </div>

      <!-- Progressive disclosure metadata -->
      @if (asset()) {
        <div class="rv-asset-meta-bar">
          <span class="rv-meta-name" [title]="asset()!.name">{{ asset()!.name }}</span>
          <div class="rv-row">
            @if (asset()!.metadata.video; as v) {
              <span class="rv-badge">{{ v.displayWidth }}×{{ v.displayHeight }}</span>
              @if (v.fps) {
                <span class="rv-badge">{{ v.fps }} fps</span>
              }
            }
            <span class="rv-badge">{{ formatSize(asset()!.metadata.sizeBytes) }}</span>
            @if (showReplaceButton()) {
              <button
                atrIconButton
                type="button"
                title="Cambiar vídeo"
                aria-label="Cambiar vídeo"
                (click)="replaceRequested.emit()"
              >
                <atr-icon name="refresh"></atr-icon>
              </button>
            }
          </div>
        </div>

        <details class="rv-details" style="margin-top: 0.5rem;">
          <summary>Detalles técnicos del archivo</summary>
          <dl class="rv-tech-grid">
            <div>
              <dt>Contenedor</dt>
              <dd>{{ asset()!.metadata.container }}</dd>
            </div>
            <div>
              <dt>Códec vídeo</dt>
              <dd>{{ asset()!.metadata.video?.codec ?? 'Sin vídeo' }}</dd>
            </div>
            <div>
              <dt>Códec audio</dt>
              <dd>{{ asset()!.metadata.audio?.codec ?? 'Sin audio' }}</dd>
            </div>
            <div>
              <dt>Bitrate vídeo</dt>
              <dd>{{ formatRate(asset()!.metadata.video?.bitrate) }}</dd>
            </div>
            <div>
              <dt>Audio</dt>
              <dd>
                @if (asset()!.metadata.audio; as a) {
                  {{ a.sampleRate }} Hz · {{ a.channels }} ch
                } @else {
                  Ninguno
                }
              </dd>
            </div>
            <div>
              <dt>Color / HDR</dt>
              <dd>{{ asset()!.metadata.video?.isHdr ? 'HDR' : 'SDR' }}</dd>
            </div>
          </dl>
        </details>
      }
    </div>
  `,
  styles: `
    .rv-player-shell {
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .rv-video-stage {
      position: relative;
      width: 100%;
      max-height: min(56vh, 460px);
      min-height: 200px;
      background: #05070a;
      border-radius: var(--rv-radius-md);
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto;
    }

    .rv-video-blur-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      filter: blur(22px) brightness(0.65);
      transform: scale(1.1);
      pointer-events: none;
    }

    .rv-video-el {
      position: relative;
      z-index: 1;
      width: 100%;
      height: 100%;
      max-height: min(56vh, 460px);
      display: block;
      cursor: pointer;
    }

    .rv-scrubber-wrap {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .rv-track-bg {
      position: relative;
      display: flex;
      align-items: center;
      height: 28px;
    }

    .rv-track-range {
      position: absolute;
      height: 8px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--rv-accent) 42%, transparent);
      border: 1px solid var(--rv-accent);
      pointer-events: none;

      &.is-remove {
        background: color-mix(in srgb, var(--rv-danger) 35%, transparent);
        border-color: var(--rv-danger);
      }
    }

    .rv-scrubber {
      position: relative;
      z-index: 2;
      width: 100%;
      accent-color: var(--rv-accent);
      cursor: pointer;
      margin: 0;
    }

    .rv-time-row {
      display: flex;
      justify-content: space-between;
      font-size: 0.8rem;
      color: var(--rv-text-muted);
    }

    .rv-transport {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .rv-transport-left {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.35rem;
    }

    .rv-asset-meta-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding-top: 0.5rem;
      border-top: 1px solid var(--rv-border);
    }

    .rv-meta-name {
      font-size: 0.85rem;
      font-weight: 600;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .rv-tech-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: 0.6rem;
      margin: 0;

      dt {
        font-size: 0.72rem;
        color: var(--rv-text-subtle);
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }

      dd {
        margin: 0.1rem 0 0;
        font-size: 0.85rem;
        font-weight: 600;
      }
    }
  `,
})
export class MediaPlayerComponent {
  readonly asset = input<MediaAsset | null>(null);
  readonly rangeStart = input<number | null>(null);
  readonly rangeEnd = input<number | null>(null);
  readonly rangeMode = input<'keep' | 'remove'>('keep');
  readonly showReplaceButton = input(true);
  readonly muted = input(false);
  readonly volume = input(1);

  // Visual preview overrides (used by Resize tool)
  readonly previewAspectRatio = input<string | null>(null);
  readonly previewObjectFit = input<'contain' | 'cover'>('contain');
  readonly previewBackground = input('#05070a');
  readonly previewBlurBackground = input(false);
  readonly previewTransform = input('none');

  readonly timeChange = output<number>();
  readonly playStateChange = output<boolean>();
  readonly replaceRequested = output<void>();

  @ViewChild('videoEl') private videoEl?: ElementRef<HTMLVideoElement>;

  readonly currentTime = signal(0);
  readonly duration = signal(0);
  readonly isPlaying = signal(false);
  readonly playbackError = signal<string | null>(null);

  private stopAtSec: number | null = null;

  readonly effectiveDuration = computed(() => {
    const d = this.duration();
    if (d > 0) {
      return d;
    }
    return this.asset()?.metadata.duration ?? 0;
  });

  readonly rangeHighlightStyle = computed(() => {
    const start = this.rangeStart();
    const end = this.rangeEnd();
    const total = this.effectiveDuration();
    if (start === null || end === null || total <= 0) {
      return null;
    }
    const left = Math.max(0, Math.min(100, (start / total) * 100));
    const right = Math.max(left, Math.min(100, (end / total) * 100));
    return { left, width: Math.max(0.5, right - left) };
  });

  constructor() {
    effect(() => {
      const m = this.muted();
      const v = Math.max(0, Math.min(1, this.volume()));
      const el = this.videoEl?.nativeElement;
      if (el) {
        el.muted = m;
        el.volume = v;
      }
    });

    effect(() => {
      const url = this.asset()?.objectUrl;
      const el = this.videoEl?.nativeElement;
      if (url && el) {
        this.playbackError.set(null);
        el.load();
      }
    });
  }

  togglePlay(): void {
    const el = this.videoEl?.nativeElement;
    if (!el) {
      return;
    }
    this.stopAtSec = null;
    if (el.paused) {
      void this.safePlay(el);
    } else {
      el.pause();
    }
  }

  private async safePlay(el: HTMLVideoElement): Promise<void> {
    try {
      await el.play();
    } catch {
      try {
        el.muted = true;
        await el.play();
        this.playbackError.set(
          'Reproducción iniciada sin sonido por política del navegador móvil. Toca el icono de volumen en el vídeo para activarlo.',
        );
      } catch {
        this.playbackError.set(
          'Este navegador móvil no puede previsualizar este códec directamente, pero aún puedes recortar y exportar el archivo.',
        );
      }
    }
  }

  onVideoError(): void {
    this.isPlaying.set(false);
    this.playbackError.set(
      'No se pudo reproducir la vista previa en este navegador móvil. Si el vídeo usa HEVC/MKV, prueba exportar en modo preciso (WebCodecs) para convertirlo a MP4 compatible.',
    );
  }

  seekTo(seconds: number): void {
    const el = this.videoEl?.nativeElement;
    if (!el) {
      return;
    }
    const clamped = Math.max(0, Math.min(seconds, this.effectiveDuration()));
    el.currentTime = clamped;
    this.currentTime.set(clamped);
    this.timeChange.emit(clamped);
  }

  playSegment(start: number, end: number): void {
    const el = this.videoEl?.nativeElement;
    if (!el) {
      return;
    }
    this.stopAtSec = end;
    el.currentTime = Math.max(0, start);
    this.currentTime.set(el.currentTime);
    void this.safePlay(el);
  }

  previewRange(): void {
    const s = this.rangeStart();
    const e = this.rangeEnd();
    if (s !== null && e !== null) {
      this.playSegment(s, e);
    }
  }

  nudge(deltaSec: number): void {
    this.seekTo(this.currentTime() + deltaSec);
  }

  onLoadedMetadata(): void {
    const el = this.videoEl?.nativeElement;
    if (el && Number.isFinite(el.duration)) {
      this.duration.set(el.duration);
      el.muted = this.muted();
      el.volume = Math.max(0, Math.min(1, this.volume()));
    }
  }

  onTimeUpdate(): void {
    const el = this.videoEl?.nativeElement;
    if (!el) {
      return;
    }
    this.currentTime.set(el.currentTime);
    this.timeChange.emit(el.currentTime);
    if (this.stopAtSec !== null && el.currentTime >= this.stopAtSec) {
      el.pause();
      this.stopAtSec = null;
    }
  }

  onSeekInput(event: Event): void {
    const val = Number.parseFloat((event.target as HTMLInputElement).value);
    if (Number.isFinite(val)) {
      this.seekTo(val);
    }
  }

  formatTime(sec: number): string {
    return formatTimecode(sec);
  }

  formatSize(bytes: number): string {
    return formatFileSize(bytes);
  }

  formatRate(bps: number | null | undefined): string {
    return formatBitrate(bps);
  }
}
