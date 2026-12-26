import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ru.volna.player',
  appName: 'Волна',
  webDir: 'dist-mobile',
  server: {
    androidScheme: 'https'
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0a0a0c'
  }
};

export default config;
