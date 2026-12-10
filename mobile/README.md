# ShyftPay mobile (merchant app)

Expo (SDK 58) / React Native app for merchants, in the ShyftPay 2027 design (Saira + JetBrains Mono, purple→indigo gradient, dot grid, corner ticks, light & dark).

**Screens:** log in (password + mandatory 6-digit two-step code) · Home (30-day volume, protected amount, today, fees, 14-day chart, open disputes, latest payments) · Payments (search, status filters, infinite scroll) + payment detail (protection steps, fees, shipments, disputes, settlement) · Payment links (create, copy, share to WhatsApp/Instagram, sales and revenue) · Money (protected amount by order stage, settlements, disputes) · Account (profile, theme, web dashboard, sign out).

**Backend:** talks to the ShyftPay web app at `/api/mobile/v1/*` (see `src/lib/mobile.ts` there). Tokens are stored in the device keychain (expo-secure-store) and are normal ShyftPay sessions, so they can be revoked from Security > Sessions. Sandbox only — no real funds.
Settlement requests and dispute answers stay on the web dashboard, because they need a fresh two-step check.

## Run

```bash
cd mobile
npm install
npx expo start          # scan the QR code with Expo Go
```

Also runs in a browser for a quick look: `npx expo start --web` (the browser must be allowed to call the backend; the phone apps don't need that).

The app points to `https://shyftpay.vercel.app` by default. To use another server (for example the web app running on your laptop), set:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.10:3000 npx expo start
```

Accounts need two-step login turned on (web dashboard > Security) before they can sign in on mobile.

## Build for the stores

```bash
npx eas-cli@latest build --platform android   # or ios
```

Bundle ids: `com.shyftcom.shyftpay` (iOS and Android). Replace the placeholder icons in `assets/` with the ShyftPay app icon before publishing.
