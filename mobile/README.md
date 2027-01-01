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
| `src/screens` | Summary, Transactions, Plan (cash flow and forecast), Trips, Settings, sign-in |
| `src/data` | API client, Keychain token, offline cache and outbox |
| `src/logic` | Money and date helpers; finance maths, category rules and fare data copied from the web app (`npm run sync-logic`) |
| `src/ui` | iOS-style components and system colours, light and dark |

`npm test` and `npm run typecheck` run the checks.

## Offline

Screens show the last answer they received. Adding, editing and deleting are queued and sent in order when the
server is reachable again. A queued change does not show in the list until it has been sent. Budgets and CSV
import need a connection.

## Card payments

Paying your own card is not new spending if the card's purchases are imported too. Import both statements,
in either order: a payment is marked "Transfer, not counted" when the card statement shows the same amount
arriving within five days. A payment with no match stays counted, and the import says so. Any transaction
can also be switched by hand, and that choice is not overridden. If you imported before this was added,
import the same two files again: nothing is duplicated and the payments are matched.

## Differences from the web app

Trip dates use the system calendar. Trip and category changes need a connection. The forecast uses fixed 2% income and 3% spending growth.
Flight fares are the same sample data as the web app. A backup from the web app can't be restored here.
