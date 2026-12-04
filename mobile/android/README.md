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

The apps load their corresponding HTTPS production web app in an Android WebView. An internet connection is required. This wrapper does not convert the web apps into offline-native applications, and browser service-worker push notifications are not guaranteed inside Android WebView. Native push support requires a separate native push integration and device testing.

## Artifacts

After the workflow completes successfully, download the four individual APK artifacts from the workflow run:
- `absher-bi-customer-apk`
- `absher-bi-store-apk`
- `absher-bi-driver-apk`
- `absher-bi-admin-apk`
