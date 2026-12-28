import type { CapacitorConfig } from '@capacitor/cli';
import { createPublicKey } from 'node:crypto';

const basePlugins = [
  '@capacitor/app', '@capacitor/filesystem', '@capacitor/share',
];
const enabled = process.env.PHOTOLAYRA_OTA_ENABLED === 'true';
const fixture = process.env.PHOTOLAYRA_OTA_FIXTURE === 'true';
if (fixture && (!enabled || process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_EVENT_NAME !== 'pull_request')) {
  throw new Error('OTA fixture is restricted to CI pull_request instrumentation');
}

let otaPublicKey = '';
if (enabled) {
  if (process.env.PHOTOLAYRA_OTA_CHANNEL !== 'sideload') {
    throw new Error('Ritvena OTA requires the sideload channel');
  }
  // The immutable anchors are PUBLIC keys, provisioned outside the bundle.
  // Accept canonical PEM or a one-line escaped PEM for CI environment variables.
  otaPublicKey = (process.env.PHOTOLAYRA_OTA_RSA_PUBLIC_KEY ?? '').replace(/\\n/g, '\n').trim();
  const ec = process.env.PHOTOLAYRA_OTA_MANIFEST_PUBLIC_KEY ?? '';
  if (!/^-----BEGIN RSA PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END RSA PUBLIC KEY-----$/.test(otaPublicKey)) {
    throw new Error('OTA requires an RSA-2048 PKCS#1 public PEM anchor');
  }
  try {
    const rsa = createPublicKey(otaPublicKey);
    if (rsa.asymmetricKeyType !== 'rsa' || rsa.asymmetricKeyDetails?.modulusLength !== 2048) throw new Error();
    const der = Buffer.from(ec, 'base64url');
    if (!/^[A-Za-z0-9_-]+$/.test(ec) || der.toString('base64url') !== ec) throw new Error();
    const manifest = createPublicKey({ key: der, type: 'spki', format: 'der' });
    if (manifest.asymmetricKeyType !== 'ec' || manifest.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error();
  } catch {
    throw new Error('OTA anchors are malformed or unsupported');
  }
}

const config: CapacitorConfig = {
  appId: 'dev.osmanjimenez.ritvena',
  appName: 'Ritvena',
  webDir: 'dist/ritvena/browser',
  loggingBehavior: 'none',
  server: { hostname: 'localhost', androidScheme: 'https', cleartext: false },
  // Capgo is never registered in the ordinary app. A stale native sync is
  // separately rejected by Gradle before assembling anything.
  android: {
    allowMixedContent: false,
    includePlugins: enabled ? [...basePlugins, '@capgo/capacitor-updater'] : basePlugins,
  },
  ios: { includePlugins: basePlugins },
  plugins: {
    SystemBars: { insetsHandling: 'native' },
    ...(enabled ? {
      CapacitorUpdater: {
        publicKey: otaPublicKey,
        photoLayraLocalOnly: true,
        autoUpdate: 'off',
        appReadyTimeout: fixture ? 10000 : 30000,
        autoDeletePrevious: false,
        autoDeleteFailed: false,
        resetWhenUpdate: true,
        updateUrl: '',
        channelUrl: '',
        statsUrl: '',
        httpsOnly: true,
        allowHttpsToHttpRedirect: false,
        http3: false,
        allowModifyUrl: false,
        persistModifyUrl: false,
        allowModifyAppId: false,
        allowSetDefaultChannel: false,
        persistDefaultChannelOnReinstall: false,
        allowPreview: false,
        allowManualBundleError: false,
        builtinMinimum: true,
        allowShakeChannelSelector: false,
        shakeMenu: false,
        persistCustomId: false,
        nativeUpdatePrompt: false,
        nativeUpdatePromptOnStoreCheck: false,
        autoSplashscreen: false,
        autoSplashscreenLoader: false,
        disableJSLogging: true,
        osLogging: false,
        keepUrlPathAfterReload: false,
      },
    } : {}),
  }
};

export default config;
