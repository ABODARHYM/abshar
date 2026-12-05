# Android APK builds

This directory builds four independent Android WebView shells for the live ABSHER BI production web apps.

| APK | Android application ID | Production URL |
|---|---|---|
| Customer | `com.absherbi.customer` | `https://absher-bi-customer-production.onrender.com` |
| Store | `com.absherbi.store` | `https://absher-bi-store-production.onrender.com` |
| Driver | `com.absherbi.driver` | `https://absher-bi-driver-production.onrender.com` |
| Admin | `com.absherbi.admin` | `https://absher-bi-admin-production.onrender.com` |

## Build

The GitHub Actions workflow `.github/workflows/android-apk.yml` builds all four APKs independently. It runs on matching pushes to `main` or the Android build branch, and can also be started manually from Actions.

Each APK is currently a **debug-signed sideload build** intended for installation/testing outside Google Play. It is not a Play Store release and is not signed with a persistent release key. A future release build must use a protected Android signing keystore and GitHub Actions secrets; never commit a keystore or passwords.

The apps load their corresponding HTTPS production web app in an Android WebView. An internet connection is required. This wrapper does not convert the web apps into offline-native applications. The Android build injects a native UnifiedPush connector and Capacitor bridge; the browser Web Push implementation remains available in Chrome and other supported browsers.

## Artifacts

After the workflow completes successfully, download the four individual APK artifacts from the workflow run:
- `absher-bi-customer-apk`
- `absher-bi-store-apk`
- `absher-bi-driver-apk`
- `absher-bi-admin-apk`

## Native Android notifications

- Android uses the UnifiedPush connector (no Firebase SDK, FCM, Firebase Auth, Firestore, or Analytics).
- Each generated APK receives the native `AbsherPushPlugin` and `AbsherPushService`, plus the UnifiedPush service declaration and Android 13+ notification permission.
- The signed-in WebView obtains the public VAPID key and registers the returned endpoint/key pair through the existing authenticated push subscription API. Native code does not receive or store user access/refresh tokens.
- Incoming decrypted messages are displayed as Android local notifications. Tapping a notification opens the app and routes to its relative `actionUrl`.
- Users must install and configure a compatible UnifiedPush distributor app on the device. ABSHER BI does not bundle the optional embedded FCM distributor.
- The app disables Android backup for the generated package because the connector endpoint and subscription key material are stored in app-private preferences.
- CI builds verify compilation only. Delivery in foreground, background, process-closed state, endpoint rotation, permission denial, and tap routing still require physical-device testing with a real distributor.
