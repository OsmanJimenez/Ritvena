import '@khmyznikov/pwa-install';
import type { PWAInstallElement } from '@khmyznikov/pwa-install';
import {
  AfterViewInit,
  CUSTOM_ELEMENTS_SCHEMA,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  effect,
  inject,
  signal,
} from '@angular/core';
import { AtralumeButton } from '@osmanjimenez/atralume/button';
import { AtralumeIconButton } from '@osmanjimenez/atralume/icon-button';
import { AtralumeIcon } from '@osmanjimenez/atralume/icon';
import { PwaInstallService } from '../../../core/pwa/pwa-install.service';

@Component({
  selector: 'rv-pwa-install',
  standalone: true,
  imports: [AtralumeButton, AtralumeIconButton, AtralumeIcon],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <!-- Specialized @khmyznikov/pwa-install Web Component (bundled locally via NPM, zero CDN) -->
    <pwa-install
      #pwaEl
      manifest-url="manifest.webmanifest"
      [attr.manifest-id]="manifestId"
      name="Ritvena"
      description="Edición y automatización multimedia 100 % local en tu navegador."
      install-description="Accede directamente desde tu pantalla de inicio y utiliza Ritvena como una aplicación independiente."
      icon="icons/icon-192.png"
      manual-apple="true"
      manual-chrome="true"
      (pwa-install-available-event)="onPluginEvent('pwa-install-available-event', $event)"
      (pwa-install-success-event)="onPluginEvent('pwa-install-success-event', $event)"
      (pwa-install-fail-event)="onPluginEvent('pwa-install-fail-event', $event)"
      (pwa-user-choice-result-event)="onPluginEvent('pwa-user-choice-result-event', $event)"
      (pwa-install-how-to-event)="onPluginEvent('pwa-install-how-to-event', $event)"
      (pwa-install-backend-event)="onPluginEvent('pwa-install-backend-event', $event)"
    ></pwa-install>

    <!-- Contextual Atralume Install Popover (touch-friendly, accessible, non-blocking) -->
    @if (pwa.showPopover()) {
      <aside
        class="rv-install-popover"
        role="dialog"
        aria-modal="false"
        aria-labelledby="rv-install-title"
      >
        <div class="rv-install-head">
          <img src="icons/icon-192.png" alt="Ritvena" width="40" height="40" class="rv-install-logo" />
          <div class="rv-install-copy">
            <strong id="rv-install-title">Instala Ritvena</strong>
            <p>
              Accede directamente desde tu pantalla de inicio y utiliza Ritvena como una aplicación independiente.
            </p>
          </div>
          <button
            atrIconButton
            type="button"
            aria-label="Cerrar aviso de instalación"
            (click)="pwa.dismissPopover()"
          >
            <atr-icon name="close"></atr-icon>
          </button>
        </div>

        <div class="rv-install-actions">
          <button
            atrButton
            appearance="text"
            size="small"
            type="button"
            (click)="pwa.dismissPopover()"
          >
            Ahora no
          </button>
          <button
            atrButton
            appearance="filled"
            size="small"
            type="button"
            (click)="pwa.openInstallDialog()"
          >
            <atr-icon name="download"></atr-icon>
            Instalar
          </button>
        </div>
      </aside>
    }

    <!-- Honest browser-specific manual install guide when Chromium/Android did not emit beforeinstallprompt -->
    @if (pwa.manualGuideOpen()) {
      <aside
        class="rv-install-popover"
        role="dialog"
        aria-modal="false"
        aria-labelledby="rv-manual-install-title"
      >
        <div class="rv-install-head">
          <img src="icons/icon-192.png" alt="Ritvena" width="36" height="36" class="rv-install-logo" />
          <div class="rv-install-copy">
            <strong id="rv-manual-install-title">
              Instalar desde {{ manualGuide().browserLabel }}
            </strong>
            <p>
              Tu navegador no ofreció el diálogo automático en este momento. Puedes instalar Ritvena directamente desde el menú:
            </p>
          </div>
          <button
            atrIconButton
            type="button"
            aria-label="Cerrar instrucciones de instalación"
            (click)="pwa.closeManualGuide()"
          >
            <atr-icon name="close"></atr-icon>
          </button>
        </div>

        <ol class="rv-install-steps">
          @for (step of manualGuide().steps; track step) {
            <li>{{ step }}</li>
          }
        </ol>

        <div class="rv-install-actions">
          <button
            atrButton
            appearance="outlined"
            size="small"
            type="button"
            (click)="copyDiagnostics()"
          >
            {{ copied() ? 'Diagnóstico copiado' : 'Copiar diagnóstico' }}
          </button>
          <button
            atrButton
            appearance="filled"
            size="small"
            type="button"
            (click)="pwa.closeManualGuide()"
          >
            Entendido
          </button>
        </div>
      </aside>
    }

    <!-- Discreet diagnostic banner if a plugin install attempt fails -->
    @if (pwa.lastError(); as err) {
      <div class="rv-install-popover rv-install-popover--error" role="status">
        <div class="rv-install-copy">
          <strong>Instalación manual disponible</strong>
          <p>{{ err }}</p>
        </div>
        <div class="rv-install-actions">
          <button
            atrButton
            appearance="outlined"
            size="small"
            type="button"
            (click)="copyDiagnostics()"
          >
            {{ copied() ? 'Diagnóstico copiado' : 'Copiar diagnóstico' }}
          </button>
          <button
            atrButton
            appearance="text"
            size="small"
            type="button"
            (click)="pwa.lastError.set(null)"
          >
            Cerrar
          </button>
        </div>
      </div>
    }
  `,
  styles: `
    .rv-install-popover {
      position: fixed;
      right: 1rem;
      bottom: 1rem;
      z-index: 45;
      width: min(370px, calc(100vw - 1.5rem));
      background: var(--rv-bg-elevated);
      color: var(--rv-text);
      border: 1px solid var(--rv-border-strong);
      border-radius: var(--rv-radius-lg);
      padding: 0.9rem 1rem;
      box-shadow: var(--rv-shadow-md);
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
    }

    .rv-install-popover--error {
      border-color: color-mix(in srgb, var(--rv-warning) 50%, transparent);
    }

    .rv-install-head {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
    }

    .rv-install-logo {
      border-radius: 10px;
      flex-shrink: 0;
    }

    .rv-install-copy {
      flex: 1;
      min-width: 0;

      strong {
        display: block;
        font-size: 0.94rem;
        font-weight: 700;
        margin-bottom: 0.2rem;
      }

      p {
        margin: 0;
        font-size: 0.82rem;
        color: var(--rv-text-muted);
        line-height: 1.42;
      }
    }

    .rv-install-steps {
      margin: 0;
      padding-left: 1.2rem;
      font-size: 0.82rem;
      color: var(--rv-text);
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      line-height: 1.4;
    }

    .rv-install-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.45rem;
      flex-wrap: wrap;
    }

    @media (max-width: 767px) {
      .rv-install-popover {
        left: 0.75rem;
        right: 0.75rem;
        width: auto;
        bottom: calc(4.4rem + env(safe-area-inset-bottom, 0px));
      }
    }
  `,
})
export class PwaInstallComponent implements AfterViewInit, OnDestroy {
  readonly pwa = inject(PwaInstallService);
  readonly copied = signal(false);
  readonly manifestId =
    typeof document !== 'undefined' ? new URL('./', document.baseURI).pathname : '/Ritvena/';

  @ViewChild('pwaEl') private pwaEl?: ElementRef<PWAInstallElement>;

  constructor() {
    effect(() => {
      const promptEvent = this.pwa.capturedPromptEvent();
      const el = this.pwaEl?.nativeElement;
      if (el && promptEvent) {
        el.externalPromptEvent = promptEvent as unknown as PWAInstallElement['externalPromptEvent'];
      }
    });
  }

  manualGuide() {
    return this.pwa.getManualInstructions();
  }

  ngAfterViewInit(): void {
    const el = this.pwaEl?.nativeElement;
    if (el) {
      const promptEvent = this.pwa.capturedPromptEvent();
      if (promptEvent) {
        el.externalPromptEvent = promptEvent as unknown as PWAInstallElement['externalPromptEvent'];
      }
    }

    this.pwa.registerDialogHandler((forced = true) => {
      const host = this.pwaEl?.nativeElement;
      if (!host) {
        return;
      }
      const latestPrompt = this.pwa.capturedPromptEvent();
      if (latestPrompt) {
        host.externalPromptEvent = latestPrompt as unknown as PWAInstallElement['externalPromptEvent'];
      }
      host.showDialog(forced);
    });
  }

  ngOnDestroy(): void {
    this.pwa.unregisterDialogHandler();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.pwa.showPopover()) {
      this.pwa.dismissPopover();
    } else if (this.pwa.manualGuideOpen()) {
      this.pwa.closeManualGuide();
    }
  }

  onPluginEvent(name: string, event: Event): void {
    const host = this.pwaEl?.nativeElement;
    const detail = (event as CustomEvent)?.detail;
    this.pwa.recordPluginEvent(name, detail, host?.isInstallAvailable);
  }

  async copyDiagnostics(): Promise<void> {
    try {
      const json = await this.pwa.getDiagnosticReportJson();
      await navigator.clipboard.writeText(json);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 3000);
    } catch {
      // Clipboard unavailable
    }
  }
}
