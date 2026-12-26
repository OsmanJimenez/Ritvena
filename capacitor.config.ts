import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'dev.osmanjimenez.ritvena',
  appName: 'Ritvena',
  webDir: 'dist/ritvena/browser',
  server: { androidScheme: 'https', cleartext: false },
  android: { allowMixedContent: false }
};
export default config;
