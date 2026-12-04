import { Injectable, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Centralized PWA installation & safe update lifecycle manager.
 * Captures `beforeinstallprompt` early during app initialization, detects standalone mode,
 * and ensures updates never interrupt active media processing or delete user data.
 */
@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly workspace = inject(WorkspaceStateService);

  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private initialized = false;

  readonly isStandalone = signal(false);
  readonly canPromptInstall = signal(false);
  readonly updateAvailable = signal(false);

  init(): void {
    if (this.initialized || typeof window === 'undefined') {
      return;
    }
    this.initialized = true;

    const standaloneMq = window.matchMedia?.('(display-mode: standalone)');
    const navStandalone = (navigator as unknown as { standalone?: boolean }).standalone === true;
    this.isStandalone.set(Boolean(standaloneMq?.matches || navStandalone));

    standaloneMq?.addEventListener?.('change', (e) => {
      this.isStandalone.set(e.matches);
      if (e.matches) {
        this.canPromptInstall.set(false);
        this.deferredPrompt = null;
      }
    });

    window.addEventListener('beforeinstallprompt', (event: Event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      if (!this.isStandalone()) {
        this.canPromptInstall.set(true);
      }
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.canPromptInstall.set(false);
      this.isStandalone.set(true);
    });

    if (this.swUpdate?.isEnabled) {
      this.swUpdate.versionUpdates.subscribe((evt) => {
        if (evt.type === 'VERSION_READY') {
          const isBusy =
            this.workspace.isProcessing() || this.workspace.videoAssets().length > 0;
          if (isBusy) {
            // Never interrupt active editing or export; surface a discreet update button
            this.updateAvailable.set(true);
          } else {
            void this.applyUpdate();
          }
        }
      });
    }
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    const promptEvent = this.deferredPrompt;
    if (!promptEvent) {
      return 'unavailable';
    }
    // Consume once — never reuse an already-triggered BeforeInstallPromptEvent
    this.deferredPrompt = null;
    this.canPromptInstall.set(false);

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      return choice.outcome;
    } catch {
      return 'dismissed';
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
      // Preserve current session safely
    }
  }
}
