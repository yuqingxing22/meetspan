import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The iPhone / iPad app is this same web app, built into dist/ and wrapped by
 * Capacitor. See docs/IOS.md for how to build, run and submit it.
 */
// Development only: `CAP_DEV_URL=http://localhost:5173 npx cap sync ios` makes
// the simulator load the local dev server (live reload) instead of dist/.
const devUrl = process.env.CAP_DEV_URL;

const config: CapacitorConfig = {
  appId: "app.meetspan.ios",
  appName: "MeetSpan",
  webDir: "dist",
  ios: {
    // Native sign-in and APNs return credentials through the bridge.
    loggingBehavior: "none",
    // AppDelegate owns foreground presentation and navigation on notification taps.
    handleApplicationNotifications: false,
    // The page draws under the status bar and home indicator and pads itself
    // with safe-area insets (see styles/shell.css).
    contentInset: "never",
    backgroundColor: "#f7f7fb",
  },
  ...(devUrl ? { server: { url: devUrl, cleartext: true } } : {}),
  plugins: {
    SplashScreen: {
      launchAutoHide: false, // hidden by the app once it has drawn (lib/nativeInit.ts)
      backgroundColor: "#4f46e5",
      showSpinner: false,
    },
    Keyboard: {
      resize: "native",
    },
  },
};

export default config;
