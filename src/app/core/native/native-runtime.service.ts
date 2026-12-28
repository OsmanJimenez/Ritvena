import { SessionSafetyService } from './session-safety.service';
import { Injectable, inject, signal, NgZone } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';

@Injectable({providedIn:'root'})
export class NativeRuntimeService {
  readonly native = Capacitor.isNativePlatform();
  readonly showBackDialog = signal(false);
  readonly message = signal('');
  private readonly zone = inject(NgZone);
  private readonly router = inject(Router);
  private readonly workspace = inject(WorkspaceStateService);
  private readonly safety=inject(SessionSafetyService);
  private initialized = false;
  private keyboard = false;

  init(): void {
    if (!this.native || this.initialized) return;
    this.initialized = true;
    document.documentElement.dataset['native'] = 'true';
    const viewport = window.visualViewport;
    const update = () => {
      this.keyboard = Boolean(viewport && window.innerHeight - viewport.height > 150);
      document.documentElement.dataset['keyboard'] = String(this.keyboard);
    };
    viewport?.addEventListener('resize', update);
    update();
    void App.addListener('backButton', () => this.zone.run(() => void this.back()));
  }

  async back(): Promise<void> {
    if(this.safety.restarting()){this.message.set('Hay un reinicio pendiente. Cierra y vuelve a abrir Ritvena sin editar.');return;}
    if (this.showBackDialog()) { this.showBackDialog.set(false); return; }
    const focused = document.activeElement;
    if (this.keyboard && focused instanceof HTMLElement) { focused.blur(); return; }
    const disclosure = document.querySelector<HTMLDetailsElement>('details[open]');
    if (disclosure) { disclosure.open = false; return; }
    if (this.workspace.isProcessing()||this.safety.busy()) {
      this.message.set('Cancela la operación antes de volver.');
      return;
    }
    this.message.set('');
    if (this.router.url !== '/') {
      if (this.workspace.videoAssets().length || this.workspace.audioAssets().length || this.safety.unsaved().length) {
        this.showBackDialog.set(true);
      } else await this.router.navigateByUrl('/');
      return;
    }
    await App.minimizeApp();
  }

  async leaveTool(): Promise<void> {
    if(this.workspace.isProcessing()||this.safety.busy())return;
    this.showBackDialog.set(false);
    await this.router.navigateByUrl('/');
  }
}
