import { Capacitor } from '@capacitor/core';
import { NativeRuntimeService } from './core/native/native-runtime.service';
import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withHashLocation } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideAtralume } from '@osmanjimenez/atralume';
import {
  ATRALUME_BUILTIN_ICONS,
  provideAtralumeIcons,
} from '@osmanjimenez/atralume/icon';
import { routes } from './app.routes';
import { RITVENA_ICONS } from './core/icons/ritvena-icons';
import { PwaInstallService } from './core/pwa/pwa-install.service';

const builtinNames = new Set<string>(ATRALUME_BUILTIN_ICONS.map((icon) => icon.name));
const customIcons = RITVENA_ICONS.filter((icon) => !builtinNames.has(icon.name));

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withHashLocation()),
    provideAtralume(),
    provideAtralumeIcons([...ATRALUME_BUILTIN_ICONS, ...customIcons]),
    provideAppInitializer(() => {
      const native = inject(NativeRuntimeService);
      native.init();
      if (!native.native) inject(PwaInstallService).init();
    }),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !Capacitor.isNativePlatform(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
