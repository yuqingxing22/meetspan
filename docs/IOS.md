# MeetSpan for iPhone and iPad

The app is the same React app as the website, built into `dist/` and wrapped with [Capacitor](https://capacitorjs.com) (version 9, Swift Package Manager, no CocoaPods). The Xcode project lives in `ios/App/`. It runs on iPhone and iPad, iOS 16 and later.

## What is native

- `src/lib/native.ts` is the only place web code talks to the phone. Every function falls back to browser behavior on the website.
- Share sheet (`@capacitor/share`), haptics (`@capacitor/haptics`), status bar, keyboard and splash screen plugins.
- “Add to Calendar”: MeetSpan's own small plugin in `ios/App/App/CapacitorView.swift`. It opens the system new-event sheet (EventKitUI). On iOS 17 and later that needs no calendar permission.
- Links: the app registers the `meetspan://` scheme (`meetspan://p/<pollId>`). Invite links people share always point at `https://meetspan.app/`, so guests never need the app.
- Not in the app yet: Google sign-in and Google Calendar import (both need a browser popup). `googleAvailable` in `native.ts` hides them. Adding sign-in later also means adding Sign in with Apple and in-app account deletion, which App Review requires.

## One-time setup

1. The app needs its own Firebase API key. The website's key only accepts requests from the website's addresses, and the app's pages are served from `capacitor://localhost`. Create a second key in Google Cloud console (APIs & Services → Credentials → Create credentials → API key) with no application restriction and with API restrictions limited to what Firebase Auth and Firestore use. Copy `.env.ios.example` to `.env.ios` and paste the key there.
2. The mailer Worker must accept the app's origin: `capacitor://localhost` is already added to `ALLOWED_ORIGINS` in `mailer/wrangler.toml`; deploy the Worker once for it to take effect. Until then, deleting a poll and error reports don't work inside the app.
3. In Xcode, pick your team under App → Signing & Capabilities.

## Everyday commands

```bash
npm run ios:sync    # build the web app with .env.ios and copy it into the Xcode project
npm run ios:open    # open the project in Xcode
npm run ios:dev     # point the simulator at the local dev server (run `npm run dev` too); undo with ios:sync
npm run ios:assets  # regenerate icon and splash sizes from resources/
```

`node scripts/generate-app-icon.mjs` rebuilds `resources/` from the logo. Run it only when the logo changes.

After any change to the web code, run `npm run ios:sync` before archiving, or the app ships the old pages.

## Releasing

Bump `MARKETING_VERSION` (and `CURRENT_PROJECT_VERSION` for each upload) in Xcode, run `npm run ios:sync`, then Product → Archive → Distribute App → App Store Connect.
