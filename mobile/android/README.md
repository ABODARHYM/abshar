# Android app builds

This directory builds four independent Android WebView shells for the live ABSHER BI production web apps.

| App | Android application ID | Production URL |
|---|---|---|
| Customer | `com.absherbi.customer` | `https://absher-bi-customer-production.onrender.com` |
| Store | `com.absherbi.store` | `https://absher-bi-store-production.onrender.com` |
| Driver | `com.absherbi.driver` | `https://absher-bi-driver-production.onrender.com` |
| Admin | `com.absherbi.admin` | `https://absher-bi-admin-production.onrender.com` |

## Existing sideload builds

The workflow `.github/workflows/android-apk.yml` builds debug-signed APKs for installation/testing outside Google Play. They are not Play Store release packages.

## Google Play release preparation

The manual workflow `.github/workflows/android-play-release-aab.yml` is designed to build four signed Android App Bundles (AABs), one per application. It targets Android API 36, uses a protected upload keystore supplied through GitHub Actions secrets, verifies the resulting AAB signature, and uploads each AAB as a separate workflow artifact.

It does **not** publish to Google Play or change the live web applications. It only builds and stores release artifacts.

Before running it, create a dedicated Android upload keystore and configure these repository Actions secrets:

- `ANDROID_KEYSTORE_BASE64`: base64-encoded JKS/PKCS12 keystore file.
- `ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ANDROID_KEY_ALIAS`: upload key alias.
- `ANDROID_KEY_PASSWORD`: upload key password.

Never commit the keystore or passwords, print them in logs, or send them in chat. Keep an encrypted offline backup of the keystore. The same upload key must be retained for future updates to these apps. If Google Play App Signing is enabled, this is the upload key, not the Google-managed app-signing key.

The workflow requires the secrets above and is intentionally manual. It cannot produce signed release AABs until the owner creates and securely configures the upload key.

## Google Play Console setup

1. Create a Google Play developer account using the real legal identity and country of residence. Yemen is listed by Google as supporting developer registration and merchant registration; payment methods and identity verification still apply.
2. The registration fee is a one-time US$25, paid using an accepted payment method.
3. Complete identity, contact, and developer profile verification.
4. Create four separate app records using the package IDs listed above. Package IDs become permanent after the app is first published; review them carefully before creating records.
5. Complete each app's store listing, privacy policy, Data safety form, app access instructions, content rating, target audience, ads declaration, and permissions declarations truthfully.
6. Upload the corresponding signed AAB to internal testing first. Test each role with real accounts and devices before closed testing or production.
7. For new personal developer accounts created after 13 November 2023, Google requires a closed test with at least 12 opted-in testers continuously for 14 days before applying for production access.

## App behavior and test limitations

The apps load their corresponding HTTPS production web app in an Android WebView. An internet connection is required. This wrapper does not convert the web apps into offline-native applications.

The Android build injects a native UnifiedPush connector, embedded FCM fallback, and Capacitor bridge; the browser Web Push implementation remains available in Chrome and other supported browsers.

Native Android notifications, foreground/background delivery, process-closed delivery, endpoint rotation, notification permission denial, tap routing, and driver location behavior still require physical-device testing. CI compilation alone does not prove these runtime behaviors.

## Existing APK artifacts

After the APK workflow completes successfully, download the four individual artifacts:
- `absher-bi-customer-apk`
- `absher-bi-store-apk`
- `absher-bi-driver-apk`
- `absher-bi-admin-apk`

## Native Android notifications

- Android uses the UnifiedPush connector with the embedded FCM distributor as an automatic fallback when Google Play Services are available. A separately installed UnifiedPush distributor remains supported and preferred when selected.
- Each generated APK receives the native `AbsherPushPlugin` and `AbsherPushService`, plus the UnifiedPush service declaration and Android 13+ notification permission.
- The signed-in WebView obtains the public VAPID key and registers the returned endpoint/key pair through the existing authenticated push subscription API. Native code does not receive or store user access/refresh tokens.
- Incoming decrypted messages are displayed as Android local notifications. Tapping a notification opens the app and routes to its relative `actionUrl`.
- Devices without Google Play Services still need a compatible external UnifiedPush distributor.
- The app disables Android backup for the generated package because connector endpoint and subscription key material are stored in app-private preferences.
