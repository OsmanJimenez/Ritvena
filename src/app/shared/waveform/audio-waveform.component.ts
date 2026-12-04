import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import WaveSurfer from 'wavesurfer.js';
import RegionsPlugin from 'wavesurfer.js/dist/plugins/regions.esm.js';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { formatTimecode } from '../../domain/time/timecode';

@Component({
  selector: 'rv-audio-waveform',
  standalone: true,
  imports: [AtralumeButton, AtralumeIcon],
  template: `
    <div class="rv-wave-shell">
      <div #waveContainer class="rv-wave-canvas"></div>
      <div class="rv-row" style="justify-content: space-between; margin-top: 0.45rem;">
        <button
          atrButton
          appearance="outlined"
          size="small"
          type="button"
          (click)="togglePlay()"
        >
          <atr-icon [name]="isPlaying() ? 'pause' : 'play'"></atr-icon>
          {{ isPlaying() ? 'Pausar canción' : 'Escuchar fragmento' }}
        </button>

        <span class="rv-mono" style="font-size: 0.8rem; color: var(--rv-text-muted);">
          {{ formatTime(currentTime()) }} / {{ formatTime(duration()) }}
        </span>
      </div>
    </div>
  `,
  styles: `
    .rv-wave-shell {
      padding: 0.65rem;
      border-radius: var(--rv-radius-md);
      background: var(--rv-bg-subtle);
      border: 1px solid var(--rv-border);
    }

    .rv-wave-canvas {
      width: 100%;
      min-height: 76px;
    }
  `,
})
export class AudioWaveformComponent implements AfterViewInit, OnDestroy {
  readonly audioUrl = input.required<string>();
  readonly regionStart = input(0);
  readonly regionEnd = input(30);

  readonly regionChanged = output<{ start: number; end: number }>();

  @ViewChild('waveContainer', { static: true })
  private waveContainer!: ElementRef<HTMLDivElement>;

  private ws: WaveSurfer | null = null;
  private regions: ReturnType<typeof RegionsPlugin.create> | null = null;
  private initialized = false;

  readonly isPlaying = signal(false);
  readonly currentTime = signal(0);
  readonly duration = signal(0);

  constructor() {
    effect(() => {
      const url = this.audioUrl();
      if (this.initialized && url) {
        this.loadUrl(url);
      }
    });

    effect(() => {
      const start = this.regionStart();
      const end = this.regionEnd();
      this.syncRegion(start, end);
    });
  }

  ngAfterViewInit(): void {
    this.initialized = true;
    this.initWaveSurfer();
    this.loadUrl(this.audioUrl());
  }

  ngOnDestroy(): void {
    this.ws?.destroy();
    this.ws = null;
  }

  togglePlay(): void {
    if (!this.ws) {
      return;
    }
    if (this.ws.isPlaying()) {
      this.ws.pause();
    } else {
      const start = this.regionStart();
      if (this.ws.getCurrentTime() < start || this.ws.getCurrentTime() >= this.regionEnd()) {
        this.ws.setTime(start);
      }
      void this.ws.play();
    }
  }

  formatTime(sec: number): string {
    return formatTimecode(sec, false);
  }

  private initWaveSurfer(): void {
    this.regions = RegionsPlugin.create();
    this.ws = WaveSurfer.create({
      container: this.waveContainer.nativeElement,
      height: 72,
      waveColor: '#64748b',
      progressColor: '#0d9488',
      cursorColor: '#0d9488',
      barWidth: 2,
      barGap: 2,
      barRadius: 2,
      plugins: [this.regions],
    });

    this.ws.on('ready', (dur) => {
      this.duration.set(dur);
      this.syncRegion(this.regionStart(), Math.min(dur, this.regionEnd() || dur));
    });
    this.ws.on('play', () => this.isPlaying.set(true));
    this.ws.on('pause', () => this.isPlaying.set(false));
    this.ws.on('finish', () => this.isPlaying.set(false));
    this.ws.on('timeupdate', (t) => this.currentTime.set(t));

    this.regions.on('region-updated', (region) => {
      this.regionChanged.emit({
        start: Math.round(region.start * 10) / 10,
        end: Math.round(region.end * 10) / 10,
      });
    });
  }

  private loadUrl(url: string): void {
    if (!this.ws) {
      return;
    }
    void this.ws.load(url);
  }

  private syncRegion(start: number, end: number): void {
    if (!this.regions || this.duration() <= 0) {
      return;
    }
    const clampedStart = Math.max(0, Math.min(start, this.duration()));
    const clampedEnd = Math.max(clampedStart + 0.2, Math.min(end, this.duration()));
    const existing = this.regions.getRegions();
    if (existing.length > 0) {
      existing[0].setOptions({ start: clampedStart, end: clampedEnd });
    } else {
      this.regions.addRegion({
        start: clampedStart,
        end: clampedEnd,
        color: 'rgba(13, 148, 136, 0.22)',
        drag: true,
        resize: true,
      });
    }
  }
}
