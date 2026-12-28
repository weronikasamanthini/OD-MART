/**
 * Capacitor configuration for packaging the 100% Offline POS build (dist-offline/)
 * as a native Android APK installer.
 *
 * Requires (only when packaging Android APK locally or in GitHub Actions):
 *   npm install -D @capacitor/cli @capacitor/core @capacitor/android
 */
const config = {
  appId: 'com.odmart.pos.offline',
  appName: 'OD MART POS Offline',
  webDir: 'dist-offline',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0f172a',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#0f172a',
      showSpinner: false,
    },
  },
};

export default config;
