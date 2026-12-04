import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceStateService } from '../../infrastructure/storage/workspace-state.service';
import { PwaInstallService } from './pwa-install.service';

function createService(): PwaInstallService {
  const injector = Injector.create({
    providers: [
      { provide: WorkspaceStateService, useClass: WorkspaceStateService },
      { provide: PwaInstallService, useClass: PwaInstallService },
    ],
  });
  return runInInjectionContext(injector, () => injector.get(PwaInstallService));
}

describe('PwaInstallService (pre-bootstrap capture, lifecycle & diagnostics)', () => {
  beforeEach(() => {
    delete window.__ritvenaPwaCapture;
    localStorage.clear();
  });

  it('adopts beforeinstallprompt captured before Angular bootstrap', async () => {
    const fakeEvent = new Event('beforeinstallprompt');
    window.__ritvenaPwaCapture = {
      promptEvent: fakeEvent,
      capturedAtMs: 42,
      appInstalled: false,
      installedAtMs: null,
      listenerAttachedAtMs: 5,
      onPrompt: null,
      onInstalled: null,
    };

    const service = createService();
    service.init();

    expect(service.capturedPromptEvent()).toBe(fakeEvent);
    expect(service.hasNativeInstallCapability()).toBe(true);
    expect(service.lifecycleState()).toBe('available');

    const report = JSON.parse(await service.getDiagnosticReportJson());
    expect(report.capturedBeforeAngular).toBe(true);
    expect(report.hasCapturedPrompt).toBe(true);
    expect(report.timingsMs.preBootstrapListener).toBe(5);
    expect(report.timingsMs.promptCaptured).toBe(42);
  });

  it('opens manual browser instructions instead of failing plugin when prompt was not captured', () => {
    const service = createService();
    const dialogSpy = vi.fn();
    service.init();
    service.registerDialogHandler(dialogSpy);

    expect(service.hasNativeInstallCapability()).toBe(false);
    service.openInstallDialog();

    expect(dialogSpy).not.toHaveBeenCalled();
    expect(service.manualGuideOpen()).toBe(true);
    expect(service.lifecycleState()).toBe('prompt-not-captured');
  });

  it('invokes plugin dialog when native prompt is available and consumes event on user choice', () => {
    const fakeEvent = new Event('beforeinstallprompt');
    window.__ritvenaPwaCapture = {
      promptEvent: fakeEvent,
      capturedAtMs: 25,
      appInstalled: false,
      installedAtMs: null,
      listenerAttachedAtMs: 2,
      onPrompt: null,
      onInstalled: null,
    };

    const service = createService();
    const dialogSpy = vi.fn();
    service.init();
    service.registerDialogHandler(dialogSpy);

    service.openInstallDialog();
    expect(dialogSpy).toHaveBeenCalledWith(true);
    expect(service.lifecycleState()).toBe('requested');

    service.recordPluginEvent('pwa-user-choice-result-event', { message: 'dismissed' });
    expect(service.capturedPromptEvent()).toBeNull();
    expect(service.lifecycleState()).toBe('dismissed-by-user');
  });

  it('serializes complete plugin failure details into local diagnostics', async () => {
    const service = createService();
    service.init();

    service.recordPluginEvent(
      'pwa-install-fail-event',
      {
        message: 'App install failed (Chromium/Android only)',
        backend: 'beforeinstallprompt',
        errorName: 'NotSupportedError',
        errorMessage: 'No compatible install prompt is available for this app.',
        fallbackAvailable: false,
      },
      false,
    );

    expect(service.lifecycleState()).toBe('plugin-failed');
    expect(service.lastError()).toBeTruthy();

    const report = JSON.parse(await service.getDiagnosticReportJson());
    expect(report.lastFailure.backend).toBe('beforeinstallprompt');
    expect(report.lastFailure.errorName).toBe('NotSupportedError');
    expect(report.lastFailure.fallbackAvailable).toBe(false);
  });

  it('transitions to installed-reported on appinstalled event', () => {
    const service = createService();
    service.init();

    window.dispatchEvent(new Event('appinstalled'));
    expect(service.lifecycleState()).toBe('installed-reported');
    expect(service.capturedPromptEvent()).toBeNull();
  });
});
