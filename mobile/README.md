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
| `src/ui` | iOS-style components on frosted glass: colours (`palette.ts`), the glass and backdrop (`glass.tsx`), contrast maths (`contrast.ts`) and the shared components (`kit.tsx`) |

`npm test` and `npm run typecheck` run the checks. The tests cover the offline outbox, money and date helpers,
the what-if boxes, budget pace, category suggestions, and the contrast of every text colour on glass.

## Look

Cards, the tab bar, sheets and text boxes are frosted glass over a soft coloured backdrop, in light and dark
mode. Every text colour is tested to stay readable (WCAG AA) wherever it sits on the glass. With Reduce
Transparency on, surfaces become solid; with Reduce Motion on, sheets fade instead of sliding. Details:
[docs/glass-design.md](../docs/glass-design.md).

## Features

- **Summary:** the month's left-over amount, spending by category against budgets, and, for the current
  month, where variable spending is heading ("On pace for $360"). Fixed costs such as rent are not projected.
- **Regular payments:** subscriptions and bills found from repeating charges, with the usual amount, the next
  date and the monthly total ([how they are found](../docs/regular-payments.md)).
- **Transactions:** search, category filter, add and edit, offline queue.
- **Plan:** cash-flow statement and 12-month forecast with what-if boxes, spending trends if they continue (an orange dotted line on the chart), and suggestions. **Ask the AI adviser** has the server ask Claude for suggestions written from your monthly totals; without an API key on the server, the built-in rules answer. [How it works](../docs/trends-and-advice.md).
- **Trips:** trip budgets and the flight price check.
- **Settings:** CSV import with a review step; add, rename and remove categories (a renamed category keeps its
  transactions, budget and import rules); backup, restore and SQL export; change password, sign out other
  devices, delete the account (needs the password).

## Offline

Screens show the last answer they received. Adding, editing and deleting are queued and sent in order when the
server is reachable again. A queued change does not show in the list until it has been sent. Budgets and CSV
import need a connection. Renaming a category sends any queued changes first, because they still use the old name.

## Card payments

Paying your own card is not new spending if the card's purchases are imported too. Import both statements,
in either order: a payment is marked "Transfer, not counted" when the card statement shows the same amount
arriving within five days. A payment with no match stays counted, and the import says so. Any transaction
can also be switched by hand, and that choice is not overridden. If you imported before this was added,
import the same two files again: nothing is duplicated and the payments are matched.

## Differences from the web app

Trip dates use the system calendar. Trip and category changes need a connection. The forecast uses fixed 2% income and 3% spending growth.
Flight fares are the same sample data as the web app. A backup from the web app can't be restored here.
