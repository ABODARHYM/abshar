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
