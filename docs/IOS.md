# MeetSpan for iPhone and iPad

The app is the same React app as the website, built into `dist/` and wrapped with [Capacitor](https://capacitorjs.com) (version 9, Swift Package Manager, no CocoaPods). The Xcode project lives in `ios/App/`. It runs on iPhone and iPad, iOS 16 and later.

## What is native

- `src/lib/native.ts` is the only place web code talks to the phone. Every function falls back to browser behavior on the website.
- Share sheet (`@capacitor/share`), haptics (`@capacitor/haptics`), status bar, keyboard and splash screen plugins.
- “Add to Calendar”: MeetSpan's own small plugin in `ios/App/App/CapacitorView.swift`. It opens the system new-event sheet (EventKitUI). On iOS 17 and later that needs no calendar permission.
- Time zones: iOS has no public time zone picker, so `ios/App/App/ZonePicker.swift` shows MeetSpan’s zones in a system list with the system search field. `src/ios/ZoneField.tsx` supplies the rows. Cities it doesn’t know are looked up with MapKit, which needs no location permission but sends the typed text to Apple (see the privacy policy).
- Links: the app registers the `meetspan://` scheme (`meetspan://p/<pollId>`). Invite links people share always point at `https://meetspan.app/`, so guests never need the app. People who have it land in the app: the entitlement `applinks:meetspan.app` and `public/.well-known/apple-app-site-association` cover polls, organizer links, invite-only polls and friend invitations. Apple caches that file, so a change can take a day to reach phones.
- “Tap phones” (`/tap`, app only): two phones swap free times and polls. `TapCore.swift` finds the other phone with Bonjour over peer-to-peer Wi-Fi and encrypts every message (X25519, ChaCha20-Poly1305); `Tap.swift` adds distance (Nearby Interaction), knocks (Core Motion) and the bridge. Only a measured distance swaps at once. A knock can be chance, or another device’s claim, so it just brings up the question on both phones. What is said is in `src/lib/tapSession.ts`, what is handed over in `src/lib/tapCard.ts`. `bash scripts/test-tap.sh` tests the Swift part on the Mac. Simulators find each other, but have no Ultra Wideband or motion: in a debug build, `xcrun simctl spawn <device> notifyutil -p app.meetspan.tap.near` (or `.knock`, `.far`) stands in for them.
- AirDrop by holding two iPhones together (iOS 17 and later): each page tells iOS which public link it can send (`useAirDrop` in `src/ios/tapPhone.ts`). Never offer an organizer link there.
- Sign-in: `MeetSpanAuthPlugin` in the same Swift file. Sign in with Apple uses AuthenticationServices; Google uses the system sign-in sheet (`ASWebAuthenticationSession`, authorization code with PKCE). Each returns an ID token, and the web code signs in to Firebase with it (`signInWithCredential`). No Google or Firebase SDK is bundled. Apple requires `VITE_APP_SIGNIN=1`. Google additionally requires the iOS client ID.
- Account deletion (App Review guideline 5.1.1(v)): Settings → Account → Delete account calls the mailer Worker's `/delete-account`, which removes the user's polls, replies, schedule, settings and the Firebase Auth user. For Apple accounts the app first asks Apple to revoke its sign-in (`revokeAccessToken`).
- Web-only: Google Calendar import and “Create in Google Calendar” need Google's browser popup. `canUseGooglePopups` in `native.ts` hides them in the app.

## One-time setup

1. The app needs its own Firebase API key. The website's key only accepts requests from the website's addresses, and the app's pages are served from `capacitor://localhost`. Create a second key in Google Cloud console (APIs & Services → Credentials → Create credentials → API key) with no application restriction and with API restrictions limited to what Firebase Auth and Firestore use. Copy `.env.ios.example` to `.env.ios` and paste the key there.
2. The mailer Worker must accept the app's origin: `capacitor://localhost` is already added to `ALLOWED_ORIGINS` in `mailer/wrangler.toml`; deploy the Worker once for it to take effect. Until then, deleting a poll and error reports don't work inside the app.
3. In Xcode, pick your team under App → Signing & Capabilities.

## Sign-in for private polls

App Review requires Sign in with Apple wherever Google sign-in is offered, and in-app account deletion wherever accounts exist; both are built. To switch sign-in on:

1. Select the existing `app.meetspan.ios` app in the Firebase project settings. Check its Team ID against the signed build. Use its App ID as `VITE_FIREBASE_APP_ID` in `.env.ios`. The Google Auth Platform iOS client for this bundle supplies `CLIENT_ID` and the reversed URL scheme registered in `App/Info.plist`. Keep these in sync if the client changes. No plist is bundled.
2. Firebase console → Authentication → Sign-in method → Apple → Enable. For revoking tokens on account deletion and for Apple sign-in on the website, also fill in the Services ID, Apple team ID, key ID and private key.
3. Firestore → Indexes → Single field → add an exemption for collection group `participants`, field `ownerUid`, scope “Collection group”, ascending. Account deletion uses it to find replies across devices. If the index is unavailable, the account stays active so the user can retry.
4. Xcode → App → Signing & Capabilities: the “Sign in with Apple” capability is already declared in `App/App.entitlements`; pick your team so Xcode adds it to the App ID.
5. In `.env.ios` set `VITE_APP_SIGNIN=1` and `VITE_GOOGLE_IOS_CLIENT_ID=<CLIENT_ID>`, then `npm run ios:sync`.

## Push and private invitations

The app declares the Sign in with Apple, Push Notifications and Associated Domains entitlements. The first archive after Associated Domains was added needs a new provisioning profile: open the target’s Signing & Capabilities once in Xcode, or pass `-allowProvisioningUpdates`. Check both on the signed build. Debug and simulator builds use the APNs sandbox. TestFlight and App Store builds use production. Configure separate topic-specific keys for `app.meetspan.ios` in the [Worker settings](ios-first-release.md). The client checks availability for its own environment before offering push. Use real devices and test accounts to check sign-in, revocation, account deletion, and actual notification delivery before release. A local `simctl push` only checks how the app handles a notification.

## Everyday commands

```bash
npm run ios:sync    # build the web app with .env.ios and copy it into the Xcode project
npm run ios:open    # open the project in Xcode
npm run ios:dev     # point the simulator at the local dev server (run `npm run dev` too); undo with ios:sync
npm run ios:assets  # rebuild web and app icons, then sync the launch layers and icon into Xcode
```

Edit the SVG sources in `design/assets/logo/`. The app uses `app-icon.svg`. The header uses `meetspan-mark.svg` and `meetspan-mark-dark.svg`, with the light version also used for email. The small tab icon uses `favicon.svg`. Run `npm run ios:assets` after changing them. Keep the layer IDs in the app SVG so the generator can render the calendar, sky and glow separately.
The iOS launch storyboard centers the transparent foreground over a small, stretchable gradient. Keep the full-size splash sources in `resources/` only.

After any change to the web code, run `npm run ios:sync` before archiving, or the app ships the old pages.

## Releasing

The first public App Store release of MeetSpan is **1.0**. Keep `MARKETING_VERSION` at `1.0` throughout development, simulator testing and TestFlight for this release. Web deployments do not advance the iOS version. Increment `CURRENT_PROJECT_VERSION` for each new upload, keeping the build number of the candidate selected for release. After 1.0 ships, use 1.0.1 for a patch or 1.1 for a feature release.

Before archiving, run `npm run ios:sync`, then Product → Archive → Distribute App → App Store Connect. See the [first release and update design](ios-first-release.md) for the release checklist and required service configuration.
