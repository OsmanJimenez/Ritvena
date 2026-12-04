import { Injectable, computed, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { BUILD_INFO } from '../../../environments/build-info';
import { environment } from '../../../environments/environment';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';

export type PwaInstallLifecycleState =
  | 'not-available'
  | 'prompt-not-captured'
  | 'available'
  | 'requested'
  | 'dismissed-by-user'
  | 'plugin-failed'
  | 'installed-reported'
  | 'standalone';

export interface PwaDiagnosticEvent {
  timestamp: string;
  atMs: number;
  event: string;
  detail: Record<string, unknown> | string | null;
}

interface HeadLinkSnapshot {
  rel: string;
  attrHref: string | null;
  href: string;
}

interface PreBootstrapPwaCapture {
  promptEvent: Event | null;
  capturedAtMs: number | null;
  appInstalled: boolean;
  installedAtMs: number | null;
  listenerAttachedAtMs: number;
  baseURIAtHead?: string;
  linksBeforeAngular?: HeadLinkSnapshot[];
  manifestBeforeAngular?: HeadLinkSnapshot | null;
  headMutations?: Array<Record<string, unknown>>;
  onPrompt: ((event: Event) => void) | null;
  onInstalled: (() => void) | null;
}

declare global {
  interface Window {
    __ritvenaPwaCapture?: PreBootstrapPwaCapture;
  }
}

const DISMISS_KEY = 'ritvena-pwa-popover-dismissed-at';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PLUGIN_VERSION = '0.7.0';

/**
 * Single owner of PWA installation state, pre-bootstrap `beforeinstallprompt` handoff,
 * Web Component coordination (`@khmyznikov/pwa-install`), full local diagnostics,
 * and safe `SwUpdate` lifecycle.
 */
@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly workspace = inject(WorkspaceStateService);

  private initialized = false;
  private openDialogCallback: ((forced?: boolean) => void) | null = null;

  /** Raw captured `beforeinstallprompt` event forwarded to `<pwa-install>.externalPromptEvent` */
  readonly capturedPromptEvent = signal<Event | null>(null);

  readonly isStandalone = signal(false);
  readonly isWebInstallSupported = signal(false);
  readonly pluginAvailable = signal(false);
  readonly updateAvailable = signal(false);
  readonly manualGuideOpen = signal(false);
  readonly lastError = signal<string | null>(null);
  readonly lifecycleState = signal<PwaInstallLifecycleState>('not-available');
  readonly diagnosticLog = signal<PwaDiagnosticEvent[]>([]);

  // Timing & diagnostic telemetry (100% local)
  private preBootstrapListenerMs: number | null = null;
  private promptCapturedAtMs: number | null = null;
  private capturedBeforeAngular = false;
  private angularInitAtMs: number | null = null;
  private pluginMountedAtMs: number | null = null;
  private manifestAfterAngular: HeadLinkSnapshot | null = null;
  private manifestAfterPlugin: HeadLinkSnapshot | null = null;
  private lastPluginBackend: string | null = null;
  private lastUserChoice: string | null = null;
  private lastFailureDetail: Record<string, unknown> | null = null;

  private readonly popoverDismissed = signal(this.isDismissedInStorage());
  private readonly popoverReady = signal(false);

  /** True when the browser actually provides a programmatic install API (native prompt or Web Install API) */
  readonly hasNativeInstallCapability = computed(
    () => this.capturedPromptEvent() !== null || this.isWebInstallSupported(),
  );

  /**
   * Shows the contextual Atralume install popover ONLY when:
   * - Running in browser (not standalone)
   * - Not recently dismissed
   * - Not actively editing or exporting media
   * - Either native install is available or touch mobile manual guidance is helpful
   */
  readonly showPopover = computed(() => {
    if (
      this.isStandalone() ||
      this.popoverDismissed() ||
      !this.popoverReady() ||
      this.manualGuideOpen()
    ) {
      return false;
    }
    if (this.workspace.isProcessing() || this.workspace.videoAssets().length > 0) {
      return false;
    }
    return this.hasNativeInstallCapability() || this.pluginAvailable() || this.isTouchDevice();
  });

  /** Permanent discreet header install button whenever app is not running standalone */
  readonly showHeaderInstallButton = computed(() => !this.isStandalone());

  init(): void {
    if (this.initialized || typeof window === 'undefined') {
      return;
    }
    this.initialized = true;
    this.angularInitAtMs = Math.round(performance.now());

    const standaloneMq = window.matchMedia?.('(display-mode: standalone)');
    const navStandalone = (navigator as unknown as { standalone?: boolean }).standalone === true;
    const standalone = Boolean(standaloneMq?.matches || navStandalone);
    this.isStandalone.set(standalone);

    const webInstall =
      'install' in navigator &&
      typeof (navigator as unknown as { install?: unknown }).install === 'function';
    this.isWebInstallSupported.set(webInstall);

    // Adopt pre-bootstrap capture from public/pwa-capture.js (zero duplicate listeners!)
    const preCapture = window.__ritvenaPwaCapture;
    if (preCapture) {
      this.preBootstrapListenerMs = preCapture.listenerAttachedAtMs;

      if (preCapture.appInstalled) {
        this.lifecycleState.set(standalone ? 'standalone' : 'installed-reported');
      } else if (preCapture.promptEvent) {
        this.capturedPromptEvent.set(preCapture.promptEvent);
        this.promptCapturedAtMs = preCapture.capturedAtMs;
        this.capturedBeforeAngular = true;
        this.pluginAvailable.set(true);
        this.lifecycleState.set('available');
        this.logEvent('beforeinstallprompt-adopted', {
          capturedBeforeAngular: true,
          capturedAtMs: preCapture.capturedAtMs,
          angularInitAtMs: this.angularInitAtMs,
        });
      }

      preCapture.onPrompt = (event: Event) => {
        this.handleCapturedPrompt(event, false);
      };
      preCapture.onInstalled = () => {
        this.handleAppInstalled();
      };
    } else {
      // Fallback if pwa-capture.js was not loaded (e.g. unit test environment)
      window.addEventListener('beforeinstallprompt', (event: Event) => {
        event.preventDefault();
        this.handleCapturedPrompt(event, false);
      });
      window.addEventListener('appinstalled', () => {
        this.handleAppInstalled();
      });
    }

    if (standalone) {
      this.lifecycleState.set('standalone');
    } else if (this.lifecycleState() === 'not-available') {
      this.lifecycleState.set(webInstall ? 'available' : 'prompt-not-captured');
    }

    this.logEvent('angular-init', {
      standalone,
      webInstallApi: webInstall,
      capturedBeforeAngular: this.capturedBeforeAngular,
      lifecycleState: this.lifecycleState(),
    });
    this.manifestAfterAngular = this.snapshotManifestLink();

    standaloneMq?.addEventListener?.('change', (e) => {
      this.isStandalone.set(e.matches);
      if (e.matches) {
        this.capturedPromptEvent.set(null);
        this.lifecycleState.set('standalone');
        this.manualGuideOpen.set(false);
      }
    });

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
    this.pluginMountedAtMs =
      typeof performance !== 'undefined' ? Math.round(performance.now()) : null;
    this.manifestAfterPlugin = this.snapshotManifestLink();
    this.logEvent('plugin-mounted', {
      pluginMountedAtMs: this.pluginMountedAtMs,
      manifestPresentAfterPlugin: Boolean(this.manifestAfterPlugin),
    });
  }

  unregisterDialogHandler(): void {
    this.openDialogCallback = null;
  }

  /**
   * Triggered strictly from direct user interaction.
   * When native install is available, opens `@khmyznikov/pwa-install` dialog directly.
   * When Chromium/Android did NOT emit `beforeinstallprompt` and Web Install API is absent,
   * opens honest browser-specific manual install instructions instead of forcing a guaranteed NotSupportedError.
   */
  openInstallDialog(forcePluginDialog = false): void {
    this.lastError.set(null);
    this.popoverDismissed.set(true);

    if (forcePluginDialog || this.hasNativeInstallCapability() || this.isAppleMobile()) {
      this.manualGuideOpen.set(false);
      this.lifecycleState.set('requested');
      this.logEvent('user-open-plugin-dialog', {
        forced: forcePluginDialog,
        hasCapturedPrompt: this.capturedPromptEvent() !== null,
        webInstallApi: this.isWebInstallSupported(),
      });
      this.openDialogCallback?.(true);
      return;
    }

    // Native prompt was not emitted by Android/Chromium: show honest browser instructions + diagnostics
    this.lifecycleState.set('prompt-not-captured');
    this.manualGuideOpen.set(true);
    this.logEvent('manual-guide-opened', {
      reason: 'beforeinstallprompt-not-emitted',
      webInstallApi: false,
    });
  }

  closeManualGuide(): void {
    this.manualGuideOpen.set(false);
  }

  dismissPopover(): void {
    this.popoverDismissed.set(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage restrictions
    }
    this.logEvent('popover-dismissed', { cooldownDays: 7 });
  }

  recordPluginEvent(eventName: string, rawDetail: unknown, isInstallAvailable?: boolean): void {
    const serialized = this.serializeDetail(rawDetail);
    this.logEvent(eventName, {
      ...serialized,
      ...(isInstallAvailable !== undefined ? { isInstallAvailable } : {}),
    });

    if (eventName === 'pwa-install-available-event') {
      this.pluginAvailable.set(true);
      if (this.hasNativeInstallCapability()) {
        this.lifecycleState.set('available');
      }
    } else if (eventName === 'pwa-install-backend-event') {
      this.lastPluginBackend = String(serialized['backend'] ?? serialized['message'] ?? 'unknown');
    } else if (eventName === 'pwa-user-choice-result-event') {
      const choice = String(serialized['message'] ?? serialized['userChoice'] ?? '');
      this.lastUserChoice = choice;
      // Consume the native prompt event after user choice
      this.capturedPromptEvent.set(null);
      if (window.__ritvenaPwaCapture) {
        window.__ritvenaPwaCapture.promptEvent = null;
      }
      if (choice === 'dismissed') {
        this.lifecycleState.set('dismissed-by-user');
      } else if (choice === 'accepted') {
        this.lifecycleState.set('requested');
      }
    } else if (eventName === 'pwa-install-success-event') {
      this.lastError.set(null);
      this.capturedPromptEvent.set(null);
      this.lifecycleState.set('installed-reported');
    } else if (eventName === 'pwa-install-fail-event') {
      this.lastFailureDetail = serialized;
      this.lifecycleState.set('plugin-failed');
      this.lastError.set(
        'El navegador no permitió completar la instalación automática. Puedes instalar Ritvena desde el menú del navegador («Instalar aplicación» o «Agregar a pantalla de inicio»).',
      );
    }
  }

  getManualInstructions(): { browserLabel: string; steps: string[] } {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    if (/SamsungBrowser/i.test(ua)) {
      return {
        browserLabel: 'Samsung Internet',
        steps: [
          'Toca el menú (≡) en la esquina inferior derecha.',
          'Selecciona «Añadir página a» → «Pantalla de inicio».',
        ],
      };
    }
    if (/EdgA|EdgiOS|Edg/i.test(ua)) {
      return {
        browserLabel: 'Microsoft Edge',
        steps: [
          'Toca el menú (⋯) en la barra inferior.',
          'Selecciona «Agregar al teléfono» o «Instalar aplicación».',
        ],
      };
    }
    if (/Firefox/i.test(ua)) {
      return {
        browserLabel: 'Firefox',
        steps: [
          'Toca el menú (⋮) en la barra de direcciones.',
          'Selecciona «Instalar» o «Añadir a la pantalla de inicio».',
        ],
      };
    }
    if (this.isAppleMobile()) {
      return {
        browserLabel: 'Safari (iOS)',
        steps: [
          'Toca el botón Compartir en la barra inferior.',
          'Desplázate y elige «Agregar a inicio».',
        ],
      };
    }
    return {
      browserLabel: 'Chrome / Chromium',
      steps: [
        'Toca el menú (⋮) en la esquina superior derecha.',
        'Selecciona «Instalar aplicación» (o «Agregar a la pantalla principal»).',
        'Nota: si antes agregaste un acceso directo o ya instalaste otra app en osmanjimenez.github.io, elimina el acceso directo previo y recarga la página.',
      ],
    };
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
          controllerScript: navigator.serviceWorker.controller?.scriptURL ?? null,
        };
      } catch {
        swInfo = { supported: true, error: 'query-failed' };
      }
    }

    let manifestInfo: Record<string, unknown> = { linkHref: null };
    let currentLinks: HeadLinkSnapshot[] = [];
    if (typeof document !== 'undefined') {
      currentLinks = Array.from(document.querySelectorAll('link')).map((l) => ({
        rel: l.rel,
        attrHref: l.getAttribute('href'),
        href: l.href,
      }));
      const link = document.querySelector<HTMLLinkElement>('link[rel~="manifest"]');
      const href = link?.href ?? null;
      manifestInfo = {
        linkHref: href,
        attrHref: link?.getAttribute('href') ?? null,
        rel: link?.rel ?? null,
      };
      if (href) {
        try {
          const resp = await fetch(href, { cache: 'no-store' });
          if (resp.ok) {
            const parsed = (await resp.json()) as Record<string, unknown>;
            manifestInfo = {
              ...manifestInfo,
              status: resp.status,
              contentType: resp.headers.get('content-type'),
              id: parsed['id'] ?? null,
              start_url: parsed['start_url'] ?? null,
              scope: parsed['scope'] ?? null,
              display: parsed['display'] ?? null,
            };
          } else {
            manifestInfo = { ...manifestInfo, status: resp.status };
          }
        } catch {
          manifestInfo = { ...manifestInfo, fetchError: true };
        }
      }
    }

    const preCapture = typeof window !== 'undefined' ? window.__ritvenaPwaCapture : undefined;

    return JSON.stringify(
      {
        app: 'Ritvena',
        buildVersion: environment.version,
        buildCommit: BUILD_INFO.commit,
        buildTimestamp: BUILD_INFO.builtAt,
        pluginVersion: PLUGIN_VERSION,
        url: typeof location !== 'undefined' ? location.origin + location.pathname : '',
        baseURI: typeof document !== 'undefined' ? document.baseURI : null,
        lifecycleState: this.lifecycleState(),
        standalone: this.isStandalone(),
        webInstallApi: this.isWebInstallSupported(),
        hasCapturedPrompt: this.capturedPromptEvent() !== null,
        capturedBeforeAngular: this.capturedBeforeAngular,
        pluginAvailable: this.pluginAvailable(),
        updateAvailable: this.updateAvailable(),
        lastBackend: this.lastPluginBackend,
        lastUserChoice: this.lastUserChoice,
        lastFailure: this.lastFailureDetail,
        timingsMs: {
          preBootstrapListener: this.preBootstrapListenerMs,
          promptCaptured: this.promptCapturedAtMs,
          angularInit: this.angularInitAtMs,
          pluginMounted: this.pluginMountedAtMs,
        },
        headAudit: {
          baseURIAtHead: preCapture?.baseURIAtHead ?? null,
          manifestBeforeAngular: preCapture?.manifestBeforeAngular ?? null,
          manifestAfterAngular: this.manifestAfterAngular,
          manifestAfterPlugin: this.manifestAfterPlugin,
          linksBeforeAngular: preCapture?.linksBeforeAngular ?? [],
          currentLinks,
          headMutations: preCapture?.headMutations ?? [],
        },
        manifest: manifestInfo,
        serviceWorker: swInfo,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        events: this.diagnosticLog(),
      },
      null,
      2,
    );
  }

  private snapshotManifestLink(): HeadLinkSnapshot | null {
    if (typeof document === 'undefined') {
      return null;
    }
    const el = document.querySelector<HTMLLinkElement>('link[rel~="manifest"]');
    if (!el) {
      return null;
    }
    return {
      rel: el.rel,
      attrHref: el.getAttribute('href'),
      href: el.href,
    };
  }

  private handleCapturedPrompt(event: Event, beforeAngular: boolean): void {
    this.capturedPromptEvent.set(event);
    this.promptCapturedAtMs =
      typeof performance !== 'undefined' ? Math.round(performance.now()) : null;
    this.capturedBeforeAngular = beforeAngular;
    this.pluginAvailable.set(true);
    if (!this.isStandalone()) {
      this.lifecycleState.set('available');
    }
    this.logEvent('beforeinstallprompt', {
      capturedBeforeAngular: beforeAngular,
      capturedAtMs: this.promptCapturedAtMs,
    });
  }

  private handleAppInstalled(): void {
    this.capturedPromptEvent.set(null);
    this.pluginAvailable.set(false);
    this.lastError.set(null);
    this.manualGuideOpen.set(false);
    this.lifecycleState.set(this.isStandalone() ? 'standalone' : 'installed-reported');
    this.logEvent('appinstalled', { standalone: this.isStandalone() });
  }

  private serializeDetail(raw: unknown): Record<string, unknown> {
    if (raw === null || raw === undefined) {
      return {};
    }
    if (typeof raw !== 'object') {
      return { value: String(raw) };
    }
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        out[key] = value;
      } else if (value instanceof Error) {
        out[key] = { name: value.name, message: value.message };
      }
    }
    return out;
  }

  private logEvent(event: string, detail: Record<string, unknown> | string | null = null): void {
    const atMs = typeof performance !== 'undefined' ? Math.round(performance.now()) : 0;
    this.diagnosticLog.update((list) =>
      [{ timestamp: new Date().toISOString(), atMs, event, detail }, ...list].slice(0, 30),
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

  private isAppleMobile(): boolean {
    if (typeof navigator === 'undefined') {
      return false;
    }
    return /iPhone|iPad|iPod/i.test(navigator.userAgent);
  }
}
