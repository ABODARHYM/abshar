# Android UnifiedPush implementation plan

## Goal

Add native Android push delivery to the four Capacitor WebView shells (customer, store, driver, admin) without Firebase services and without replacing the existing browser Web Push implementation.

## Confirmed repository contracts

- Android shells are generated in CI by `npx cap add android`; generated Android projects are not committed.
- The backend already exposes authenticated `POST /api/v1/notifications/push/subscribe`.
- `PushSubscribeDto` accepts `endpoint`, `keys.p256dh`, `keys.auth`, and optional `userAgent`.
- The existing VAPID Web Push sender and durable PostgreSQL outbox already deliver RFC 8291 encrypted Web Push payloads.
- The UnifiedPush Android connector returns an endpoint plus a Web Push public key and auth secret. These can use the existing subscription contract; no database migration is initially required.
- The native app must render a local Android notification after the connector decrypts the payload. UnifiedPush transports messages; it does not display notifications itself.

## Intended implementation

1. Add a Capacitor native bridge for UnifiedPush registration and notification permission.
2. Register with the user's selected/default UnifiedPush distributor using the existing backend VAPID public key.
3. Send the returned endpoint and key pair to the existing authenticated subscription endpoint.
4. Receive decrypted payloads in a native service and display Android notifications with a stable channel and notification tap behavior.
5. Wire the bridge into the four app push settings screens while retaining the current Web Push path for ordinary browsers.
6. Extend the Android Actions workflow to inject the native Kotlin sources, manifest declarations, dependency, and bridge registration into each generated app.
7. Add build/contract checks and document the distributor requirement and recovery behavior.

## Security and compatibility constraints

- No Firebase Auth, Firestore, Analytics, FCM SDK, or Firebase backend integration.
- Do not expose VAPID private material or access/refresh tokens in logs.
- Reuse the existing VAPID key pair and authenticated backend route.
- Keep the existing browser Service Worker/Web Push behavior unchanged.
- Do not add a database migration unless implementation evidence proves the existing subscription table cannot represent native subscriptions.
- Handle missing distributor, registration failure, endpoint rotation, logout/unregistration, and Android 13+ notification permission explicitly.
- Never claim native delivery works until a physical Android device has verified foreground, background, and process-closed delivery.

## Acceptance criteria

- All four APK variants compile with the native connector.
- A user can select/configure a UnifiedPush distributor and grant Android notification permission.
- The connector endpoint and Web Push key pair are registered against the authenticated user.
- A real backend notification is received and displayed while the app is backgrounded and after its UI process is closed (subject to Android/distributor behavior).
- Tapping a notification opens the relevant app route.
- Browser Chrome Web Push remains functional.
- CI verifies all four APK builds; physical-device verification is recorded separately.

## Important limitation

UnifiedPush requires a compatible distributor app/service on the device. This first implementation will not silently install one or promise delivery on devices without a configured distributor. The UI must explain this and provide a clear setup path.

## Authentication-safe endpoint synchronization (required)

The native UnifiedPush service must not receive, persist, or log the app's access token or refresh token. The current apps keep those session tokens in WebView local storage and refresh them through their existing `authFetch` implementation.

Use this lifecycle instead:

1. The signed-in WebView requests the public VAPID key from `GET /api/v1/notifications/push/public-key` using its existing authenticated fetcher.
2. The WebView invokes the native bridge to start UnifiedPush registration with that public key. The connector stores its own registration state using its supported storage.
3. The native `PushService` persists a newly issued endpoint and its `pubKeySet.pubKey` / `pubKeySet.auth` in app-private storage as pending synchronization data. Treat the endpoint as a capability URL; do not log it.
4. While the WebView is active, it retrieves pending endpoint data through the bridge and submits it to the existing authenticated `POST /api/v1/notifications/push/subscribe` route as `{ endpoint, keys: { p256dh, auth }, userAgent }`. The current `authFetch` handles token refresh. Clear the pending data only after a successful response.
5. If the endpoint changes while the app is not running, keep it pending until the next authenticated app launch. Do not try to make a background HTTP request with a stale token.
6. The native service handles incoming decrypted messages independently of the WebView and displays the local notification. Notification taps are held as a pending route and consumed by the WebView after launch.
7. On logout, invoke native unregister and remove the user's pending endpoint data; do not delete or modify unrelated browser subscriptions.

This avoids introducing a second copy of session credentials into Android native storage and reuses the backend's current authenticated subscription contract. The backend DTO accepts the UnifiedPush endpoint and RFC 8291 key pair without a schema change.

## Confirmed UnifiedPush API details

- The connector requires a declared, non-exported service extending `PushService` and handling `org.unifiedpush.android.connector.PUSH_EVENT`.
- `onNewEndpoint` receives `PushEndpoint.url` and nullable `PushEndpoint.pubKeySet`; the key set contains base64url `pubKey` and `auth` values.
- The app selects or reuses a distributor with `UnifiedPush.tryUseCurrentOrDefaultDistributor(...)`, then calls `UnifiedPush.register(..., vapid)`.
- A compatible distributor is a device prerequisite. Do not add the optional embedded FCM distributor because ABSHER BI explicitly excludes Firebase/FCM.


## Implementation status (2026-12-05)

### Implemented in this branch

- Added Java Capacitor plugin `AbsherPushPlugin`, UnifiedPush message service `AbsherPushService`, and the required `RAISE_TO_FOREGROUND` bind service `AbsherRaiseService`.
- Added generated-project injection script `scripts/apply-unifiedpush.mjs`; it installs connector 3.3.5, declares the non-exported push service, adds POST_NOTIFICATIONS, disables app backup, and registers the plugin in MainActivity.
- Added native subscription registration, pending endpoint/key synchronization through the existing authenticated WebView fetcher, unregister, local notification display, and notification-tap route handling.
- Routed all four web-app push settings through the native transport when running inside the Android Capacitor shell; ordinary browser Web Push remains on its existing path.
- Added Capacitor core to all four web apps and synchronized their npm lockfiles.

### Not yet verified

- GitHub Actions Android APK matrix and Web Apps CI must complete successfully on the latest PR head.
- No physical Android device/UnifiedPush distributor test has been performed yet.
- Delivery with the app process killed, Android notification permission denial, distributor removal, endpoint rotation, and tap routing remain acceptance tests.

Do not treat the feature as production-ready until both CI and physical-device acceptance tests pass.
