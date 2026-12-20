import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.guaguamiao.app',
  appName: '刮刮喵',
  webDir: 'dist',
  backgroundColor: '#b92f25',
  android: { allowMixedContent: false },
  ios: { contentInset: 'never', scrollEnabled: false },
  plugins: {
    SplashScreen: { launchShowDuration: 1200, launchAutoHide: true, backgroundColor: '#b92f25', showSpinner: false },
    // edge-to-edge: the page draws under the bars and pads itself with env(safe-area-inset-*);
    // light bar icons on the red shop front
    SystemBars: { style: 'DARK', insetsHandling: 'css', initialViewportFitValueHint: 'cover' },
  },
};

export default config;
