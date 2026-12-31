# Budgeting 101 for iPhone

React Native (Expo) app for the API in `../server`.

## Run on your iPhone

1. Start the API (see `../server/README.md`).
2. Install **Expo Go** from the App Store. Put the phone and computer on the same Wi-Fi.
3. `npm install && npx expo start`, then scan the QR code with the Camera app.

The app finds the API on the computer running Expo, port 8000. For another address:
`EXPO_PUBLIC_API_URL=https://example.com npx expo start`

## Code

| Folder | Contents |
|---|---|
| `src/screens` | Summary, Transactions, Forecast, Settings, sign-in |
| `src/data` | API client, Keychain token, offline cache and outbox |
| `src/logic` | Money and date helpers; forecast maths and category rules copied from the web app (`npm run sync-logic`) |
| `src/ui` | iOS-style components and system colours, light and dark |

`npm test` and `npm run typecheck` run the checks.

## Offline

Screens show the last answer they received. Adding, editing and deleting are queued and sent in order when the
server is reachable again. A queued change does not show in the list until it has been sent. Budgets and CSV
import need a connection.

## Not ported from the web app yet

Trips and flight check, cash-flow statement, money-flow diagram, custom categories, backup and SQL export.
The forecast is simpler: it starts from $0, with fixed 2% and 3% growth.
