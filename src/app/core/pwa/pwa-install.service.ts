import { Injectable, computed, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';

export interface PwaDiagnosticEvent {
  timestamp: string;
  event: string;
  detail?: string;
}

const DISMISS_KEY = 'ritvena-pwa-popover-dismissed-at';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Single owner of PWA installation state, early `beforeinstallprompt` capture,
 * Web Component coordination (`@khmyznikov/pwa-install`), and safe `SwUpdate` lifecycle.
 */
@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly workspace = inject(WorkspaceStateService);

  private initialized = false;
  private openDialogCallback: ((forced?: boolean) => void) | null = null;

  /** Raw early-captured `beforeinstallprompt` event forwarded to `<pwa-install>.externalPromptEvent` */
  readonly capturedPromptEvent = signal<Event | null>(null);

  readonly isStandalone = signal(false);
  readonly isWebInstallSupported = signal(false);
  readonly pluginAvailable = signal(false);
  readonly updateAvailable = signal(false);
  readonly lastError = signal<string | null>(null);
  readonly diagnosticLog = signal<PwaDiagnosticEvent[]>([]);

  private readonly popoverDismissed = signal(this.isDismissedInStorage());
  private readonly popoverReady = signal(false);

  /**
   * Shows the contextual Atralume install popover ONLY when:
   * - Running in browser (not standalone)
   * - Not recently dismissed by user
   * - Not actively editing or exporting media
   * - Either native install is available or mobile manual guidance is helpful
   */
  readonly showPopover = computed(() => {
    if (this.isStandalone() || this.popoverDismissed() || !this.popoverReady()) {
      return false;
    }
    if (this.workspace.isProcessing() || this.workspace.videoAssets().length > 0) {
      return false;
    }
    return this.pluginAvailable() || this.capturedPromptEvent() !== null || this.isWebInstallSupported() || this.isTouchDevice();
  });

  /** Permanent discreet header install button whenever app is not already running standalone */
  readonly showHeaderInstallButton = computed(() => !this.isStandalone());

  init(): void {
    if (this.initialized || typeof window === 'undefined') {
      return;
    }
    this.initialized = true;

    const standaloneMq = window.matchMedia?.('(display-mode: standalone)');
    const navStandalone = (navigator as unknown as { standalone?: boolean }).standalone === true;
    this.isStandalone.set(Boolean(standaloneMq?.matches || navStandalone));
    this.isWebInstallSupported.set('install' in navigator && typeof (navigator as unknown as { install?: unknown }).install === 'function');

    this.logEvent('init', `standalone=${this.isStandalone()}, webInstall=${this.isWebInstallSupported()}`);

    standaloneMq?.addEventListener?.('change', (e) => {
      this.isStandalone.set(e.matches);
      if (e.matches) {
        this.capturedPromptEvent.set(null);
      }
    });

    // Single early global listener so beforeinstallprompt is never missed or duplicated
    window.addEventListener('beforeinstallprompt', (event: Event) => {
      event.preventDefault();
      this.capturedPromptEvent.set(event);
      this.pluginAvailable.set(true);
      this.logEvent('beforeinstallprompt', 'captured');
    });

    window.addEventListener('appinstalled', () => {
      this.capturedPromptEvent.set(null);
      this.pluginAvailable.set(false);
      this.isStandalone.set(true);
      this.lastError.set(null);
      this.logEvent('appinstalled', 'installed');
    });

    // Slight non-intrusive delay before showing contextual popover on first visit
    setTimeout(() => {
      this.popoverReady.set(true);
    }, 2500);

    if (this.swUpdate?.isEnabled) {
      this.swUpdate.versionUpdates.subscribe((evt) => {
        if (evt.type === 'VERSION_READY') {
          const isBusy =
            this.workspace.isProcessing() || this.workspace.videoAssets().length > 0;
          if (isBusy) {
            this.updateAvailable.set(true);
          } else {
            void this.applyUpdate();
          }
        }
      });
    }
  }

  registerDialogHandler(handler: (forced?: boolean) => void): void {
    this.openDialogCallback = handler;
  }

  unregisterDialogHandler(): void {
    this.openDialogCallback = null;
  }

  /** Triggered strictly from direct user interaction (popover CTA or topbar button) */
  openInstallDialog(): void {
    this.lastError.set(null);
    this.popoverDismissed.set(true);
    this.logEvent('user-open-dialog', 'invoked');
    this.openDialogCallback?.(true);
  }

  dismissPopover(): void {
    this.popoverDismissed.set(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage restrictions
    }
    this.logEvent('popover-dismissed', 'cooldown-7d');
  }

  recordPluginEvent(eventName: string, detail?: string): void {
    this.logEvent(eventName, detail);
    if (eventName === 'pwa-install-available-event') {
      this.pluginAvailable.set(true);
    } else if (eventName === 'pwa-install-success-event') {
      this.lastError.set(null);
      this.capturedPromptEvent.set(null);
    } else if (eventName === 'pwa-install-fail-event') {
      this.lastError.set(
        'No se pudo completar la instalación automática. Puedes instalar Ritvena desde el menú de tu navegador («Instalar aplicación» o «Agregar a pantalla de inicio»).',
      );
    }
  }

  async applyUpdate(): Promise<void> {
    if (!this.swUpdate?.isEnabled || this.workspace.isProcessing()) {
      return;
    }
    try {
      await this.swUpdate.activateUpdate();
      window.location.reload();
    } catch {
      // Preserve session safely
    }
  }

  async getDiagnosticReportJson(): Promise<string> {
    let swInfo: Record<string, unknown> = { supported: false };
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        swInfo = {
          supported: true,
          registrations: regs.map((r) => ({
            scope: r.scope,
            state: r.active?.state ?? r.installing?.state ?? r.waiting?.state ?? 'none',
          })),
          controlled: Boolean(navigator.serviceWorker.controller),
        };
      } catch {
        swInfo = { supported: true, error: 'query-failed' };
      }
    }

    return JSON.stringify(
      {
        app: 'Ritvena',
        url: typeof location !== 'undefined' ? location.origin + location.pathname : '',
        standalone: this.isStandalone(),
        webInstallApi: this.isWebInstallSupported(),
        hasCapturedPrompt: this.capturedPromptEvent() !== null,
        pluginAvailable: this.pluginAvailable(),
        serviceWorker: swInfo,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        events: this.diagnosticLog(),
      },
      null,
      2,
    );
  }

  private logEvent(event: string, detail?: string): void {
    this.diagnosticLog.update((list) =>
      [{ timestamp: new Date().toISOString(), event, detail }, ...list].slice(0, 25),
    );
  }

  private isDismissedInStorage(): boolean {
    try {
      const raw = localStorage.getItem(DISMISS_KEY);
      if (!raw) {
        return false;
      }
      const ts = Number(raw);
      return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS;
    } catch {
      return false;
    }
  }

  private isTouchDevice(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches
    );
  }
}
