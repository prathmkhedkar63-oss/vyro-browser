import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.vyro.browser',
  appName: 'VYRO',
  webDir: 'dist-mobile',
  backgroundColor: '#030305',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    Keyboard: {
      resize: 'none',
    },
  },
};

export default config;
