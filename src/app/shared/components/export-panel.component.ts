import { SessionSafetyService } from '../../core/native/session-safety.service';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { CapabilitiesService } from '../../core/capabilities/capabilities.service';
import { ExportLogService } from '../../core/diagnostics/export-log.service';
import {
  CompatibilityProfile,
  ExportConfiguration,
  ExportQualityPreset,
  ExportResultItem,
  OutputContainerFormat,
  ProcessingPlan,
  ProcessingProgress,
} from '../../domain/media/media.models';
import { formatFileSize, formatTimecode } from '../../domain/time/timecode';
import { FileSaverService } from '../../engines/export/file-saver.service';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';

@Component({
  selector: 'rv-export-panel',
  standalone: true,
  imports: [FormsModule, RouterLink, AtralumeButton, AtralumeIcon],
  template: `
    <div class="rv-card rv-stack">
      <div class="rv-card-title">
        <span>Exportación</span>
        @if (plan(); as p) {
          <span
            class="rv-badge"
            [class.rv-badge--success]="p.isLosslessVideo"
            [class.rv-badge--accent]="!p.isLosslessVideo"
          >
            {{ strategyLabel(p.strategy) }}
          </span>
        }
      </div>

      <!-- Centralized Compatibility Profile selector (Section 12) -->
      @if (!audioOnly()) {
        <div class="rv-field">
          <label>Perfil de compatibilidad</label>
          <div class="rv-segmented rv-segmented--wrap">
            @for (prof of compatibilityProfiles; track prof.value) {
              <button
                type="button"
                [class.is-active]="config().profile === prof.value"
                (click)="setProfile(prof.value)"
              >
                {{ prof.label }}
              </button>
            }
          </div>
        </div>
      }

      <!-- Simplified quality presets (RF-10) -->
      @if (!audioOnly() && config().profile !== 'preserve') {
        <div class="rv-field">
          <label>Calidad</label>
          <div class="rv-segmented rv-segmented--wrap">
            @for (opt of qualityPresets; track opt.value) {
              <button
                type="button"
                [class.is-active]="config().preset === opt.value"
                (click)="patch({ preset: opt.value })"
              >
                {{ opt.label }}
              </button>
            }
          </div>
        </div>
      }

      @if (plan(); as p) {
        @for (note of p.notes; track note) {
          <p class="rv-plan-note">{{ note }}</p>
        }
        @for (warn of p.warnings; track warn) {
          <div class="rv-alert rv-alert--warning">{{ warn }}</div>
        }
      }

      <!-- Progressive disclosure: Advanced export settings collapsed by default -->
      <details class="rv-details">
        <summary>Opciones avanzadas de exportación</summary>
        <div class="rv-field-grid">
          <div class="rv-field">
            <label for="rv-exp-name">Nombre base</label>
            <input
              id="rv-exp-name"
              type="text"
              [ngModel]="config().filenameBase"
              (ngModelChange)="patch({ filenameBase: $event })"
            />
          </div>

          <div class="rv-field">
            <label for="rv-exp-fmt">Formato</label>
            <select
              id="rv-exp-fmt"
              [ngModel]="config().format"
              (ngModelChange)="patch({ format: $event })"
            >
              @for (fmt of availableFormats(); track fmt) {
                <option [value]="fmt">{{ fmt.toUpperCase() }}</option>
              }
            </select>
          </div>

          @if (!audioOnly()) {
            <div class="rv-field">
              <label for="rv-exp-res">Resolución</label>
              <select
                id="rv-exp-res"
                [ngModel]="config().resolution"
                (ngModelChange)="patch({ resolution: $event })"
              >
                @for (r of availableResolutions(); track r.value) {
                  <option [value]="r.value">{{ r.label }}</option>
                }
              </select>
            </div>

            <div class="rv-field">
              <label for="rv-exp-fps">Fotogramas (FPS)</label>
              <select
                id="rv-exp-fps"
                [ngModel]="config().fps"
                (ngModelChange)="onFpsChange($event)"
              >
                <option value="original">Original</option>
                <option [value]="24">24 FPS</option>
                <option [value]="30">30 FPS</option>
                <option [value]="60">60 FPS</option>
              </select>
            </div>
          }
        </div>
      </details>

      <!-- Progress & Cancellation (CA-10) -->
      @if (progress(); as prog) {
        @if (
          prog.phase === 'preparing' ||
          prog.phase === 'processing' ||
          prog.phase === 'validating' ||
          prog.phase === 'recovering' ||
          prog.phase === 'packaging'
        ) {
          <div class="rv-progress-box">
            <div class="rv-row" style="justify-content: space-between;">
              <span class="rv-progress-msg">{{ prog.message }}</span>
              @if (prog.determinate) {
                <span class="rv-mono" style="font-size: 0.82rem;">{{ Math.round(prog.ratio * 100) }} %</span>
              }
            </div>
            <div class="rv-progress-bar">
              <div
                class="rv-progress-fill"
                [class.is-indeterminate]="!prog.determinate"
                [style.width.%]="prog.determinate ? prog.ratio * 100 : 40"
              ></div>
            </div>
            <button
              atrButton
              appearance="outlined"
              size="small"
              type="button"
              (click)="cancelRequested.emit()"
            >
              <atr-icon name="close"></atr-icon>
              Cancelar operación
            </button>
          </div>
        }
      }

      @if (errorMessage()) {
        <div class="rv-alert rv-alert--danger rv-stack" role="alert" style="gap: 0.5rem;">
          <span>{{ errorMessage() }}</span>
          <div class="rv-row">
            <button
              atrButton
              appearance="outlined"
              size="small"
              type="button"
              (click)="copyDiagnosticReport()"
            >
              {{ copiedDiag() ? 'Informe copiado' : 'Copiar informe técnico' }}
            </button>
          </div>
        </div>
      }

      <!-- Primary Export CTA -->
      <button
        atrButton
        appearance="filled"
        type="button"
        [disabled]="disabled() || isProcessing() || safety.busy()"
        data-export-run (click)="exportRequested.emit()"
      >
        <atr-icon name="download"></atr-icon>
        {{ isProcessing() ? 'Procesando localmente…' : primaryActionLabel() }}
      </button>

      @if (shareError()) { <div class="rv-alert" role="alert">{{ shareError() }}</div> }
      <!-- Completed Result Card + Chaining CTA (CA-12) -->
      @if (lastResult(); as res) {
        <div class="rv-result-card">
          <div class="rv-row" style="justify-content: space-between;">
            <span class="rv-badge rv-badge--success">
              <atr-icon name="check"></atr-icon>
              {{
                res.validation?.status === 'valid-with-warnings'
                  ? 'Exportado con avisos'
                  : 'Verificado y listo'
              }}
            </span>
            <span class="rv-mono" style="font-size: 0.8rem; color: var(--rv-text-muted);">
              {{ formatSize(res.sizeBytes) }} · {{ formatTime(res.durationSec) }}
            </span>
          </div>
          <strong class="rv-result-name">{{ res.filename }}</strong>
          <div class="rv-row">
            <button
              atrButton
              appearance="filled"
              size="small"
              type="button"
              data-export-save (click)="downloadAgain.emit(res)"
            >
              <atr-icon name="download"></atr-icon>
              Descargar de nuevo
            </button>

            @if (canShare(res)) {
              <button
                atrButton
                appearance="outlined"
                size="small"
                type="button"
                (click)="shareResult(res)"
              >
                <atr-icon name="upload"></atr-icon>
                Guardar / Compartir
              </button>
            }

            @if (canChainResult() && (res.format === 'mp4' || res.format === 'webm')) {
              <button
                atrButton
                appearance="outlined"
                size="small"
                type="button"
                (click)="chainRequested.emit(res)"
              >
                <atr-icon name="plus"></atr-icon>
                Seguir editando
              </button>
            }
          </div>

          @if (chainedNotice()) {
            <div class="rv-alert rv-alert--info" style="margin-top: 0.4rem;">
              Resultado cargado como vídeo activo. Elige tu siguiente herramienta:
              <div class="rv-row" style="margin-top: 0.45rem;">
                <a routerLink="/music" class="rv-chip-link">Agregar música</a>
                <a routerLink="/resize" class="rv-chip-link">Adaptar formato</a>
                <a routerLink="/split" class="rv-chip-link">Dividir</a>
                <a routerLink="/trim" class="rv-chip-link">Cortar</a>
              </div>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .rv-plan-note {
      margin: 0;
      font-size: 0.82rem;
      color: var(--rv-text-muted);
    }

    .rv-progress-box {
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
      padding: 0.8rem;
      border-radius: var(--rv-radius-md);
      background: var(--rv-bg-subtle);
      border: 1px solid var(--rv-border);
    }

    .rv-progress-msg {
      font-size: 0.84rem;
      font-weight: 600;
    }

    .rv-progress-bar {
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: var(--rv-border);
      overflow: hidden;
    }

    .rv-progress-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--rv-accent);
      transition: width 0.15s ease;

      &.is-indeterminate {
        animation: rv-indet 1.2s ease-in-out infinite;
      }
    }

    @keyframes rv-indet {
      0% {
        transform: translateX(-100%);
      }
      100% {
        transform: translateX(300%);
      }
    }

    .rv-result-card {
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
      padding: 0.85rem;
      border-radius: var(--rv-radius-md);
      border: 1px solid color-mix(in srgb, var(--rv-success) 35%, transparent);
      background: var(--rv-success-soft);
    }

    .rv-result-name {
      font-size: 0.86rem;
      word-break: break-all;
    }

    .rv-chip-link {
      display: inline-flex;
      padding: 0.28rem 0.65rem;
      border-radius: 999px;
      background: var(--rv-bg-elevated);
      border: 1px solid var(--rv-border-strong);
      color: var(--rv-accent);
      text-decoration: none;
      font-size: 0.8rem;
      font-weight: 600;
    }
  `,
})
export class ExportPanelComponent {
  private readonly capabilities = inject(CapabilitiesService);
  private readonly workspace = inject(WorkspaceStateService);
  private readonly saver = inject(FileSaverService);
  private readonly exportLog = inject(ExportLogService);

  readonly copiedDiag = signal(false);
  readonly shareError = signal<string|null>(null);

  readonly plan = input<ProcessingPlan | null>(null);
  readonly primaryActionLabel = input('Exportar vídeo');
  readonly disabled = input(false);
  readonly audioOnly = input(false);
  readonly canChainResult = input(true);
  readonly chainedNotice = input(false);
  readonly errorMessage = input<string | null>(null);
  readonly lastResult = input<ExportResultItem | null>(null);

  readonly exportRequested = output<void>();
  readonly cancelRequested = output<void>();
  readonly downloadAgain = output<ExportResultItem>();
  readonly chainRequested = output<ExportResultItem>();

  readonly Math = Math;
  readonly config = this.workspace.exportConfig;
  readonly progress = this.workspace.progress;
  readonly safety=inject(SessionSafetyService);
  readonly isProcessing = this.workspace.isProcessing;

  readonly compatibilityProfiles: Array<{ value: CompatibilityProfile; label: string }> = [
    { value: 'compatibility', label: 'Máxima compatibilidad' },
    { value: 'preserve', label: 'Conservar original' },
    { value: 'high-quality', label: 'Alta calidad' },
  ];

  readonly qualityPresets: Array<{ value: ExportQualityPreset; label: string }> = [
    { value: 'high', label: 'Alta' },
    { value: 'balanced', label: 'Equilibrado' },
    { value: 'light', label: 'Ligero' },
  ];

  readonly availableFormats = computed<OutputContainerFormat[]>(() => {
    const supported = this.capabilities.capabilities().supportedFormats;
    if (this.audioOnly()) {
      return supported.filter((f) => f === 'm4a' || f === 'wav');
    }
    return supported.filter((f) => f === 'mp4' || f === 'webm');
  });

  readonly availableResolutions = computed(() => this.capabilities.getAvailableResolutions());

  setProfile(profile: CompatibilityProfile): void {
    if (profile === 'preserve') {
      this.patch({ profile, preset: 'preserve', precision: 'fast-keyframe' });
    } else if (profile === 'high-quality') {
      this.patch({ profile, preset: 'high', precision: 'precise-reencode' });
    } else {
      this.patch({ profile, preset: 'high', precision: 'precise-reencode', format: 'mp4' });
    }
  }

  async copyDiagnosticReport(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.exportLog.getLatestReportJson());
      this.copiedDiag.set(true);
      setTimeout(() => this.copiedDiag.set(false), 3000);
    } catch {
      // Clipboard unavailable
    }
  }

  patch(update: Partial<ExportConfiguration>): void {
    this.workspace.updateExportConfig(update);
  }

  onFpsChange(raw: string | number): void {
    if (raw === 'original') {
      this.patch({ fps: 'original' });
      return;
    }
    const n = Number(raw);
    if (n === 24 || n === 25 || n === 30 || n === 50 || n === 60) {
      this.patch({ fps: n });
    }
  }

  strategyLabel(strategy: ProcessingPlan['strategy']): string {
    switch (strategy) {
      case 'stream-copy':
        return 'Sin recodificar';
      case 'selective-reencode':
        return 'Vídeo intacto';
      case 'webcodecs-transcode':
        return 'WebCodecs';
    }
  }

  canShare(res: ExportResultItem): boolean {
    return this.saver.canShareFile(res.blob, res.filename);
  }

  async shareResult(res: ExportResultItem): Promise<void> {
    this.shareError.set(null);
    try { if (!await this.saver.shareBlob(res.blob,res.filename)) this.shareError.set("No se pudo compartir el archivo."); } catch { this.shareError.set("No se pudo preparar el archivo para compartir."); }
  }

  formatSize(bytes: number): string {
    return formatFileSize(bytes);
  }

  formatTime(sec: number): string {
    return formatTimecode(sec, false);
  }
}
