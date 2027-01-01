# Regular payments

The Summary screen in the iPhone app lists subscriptions and bills that repeat on a schedule, with what each
usually costs, when the next one should arrive, and the total per month. The server finds them
(`server/src/recurring.ts`, served at [`GET /v1/recurring`](api.md#get-v1recurringtodayyyyy-mm-dd)) from the last 13
months of spending. Nothing has to be marked by hand.

## How a payment is recognised

It is a heuristic with three rules, each small enough to check by hand.

1. **Same merchant.** Charges are grouped by the merchant part of the bank description: lower case, with
   numbers, punctuation and payment words (POS, purchase, debit, Visa, PAD, www, com, inc and similar)
   removed, first two words kept. `NETFLIX.COM 866-579-7172` and `Netflix.com #4410` are both `netflix`.
2. **A steady schedule.** The typical gap between charges (the median, so one odd gap does not move it) must
   be close to one of four schedules, and at least three quarters of the gaps must fit it. A gap of two
   periods counts, so one missed or merged charge does not hide a subscription.

   | Schedule | Typical gap | Allowed difference |
   |---|---|---|
   | Weekly | 7 days | 1 day |
   | Every 2 weeks | 14 days | 2 days |
   | Monthly | 30.4 days | 4 days (billing dates move for weekends and short months) |
   | Yearly | 365 days | 15 days |

3. **Enough charges.** Three or more, or two for a yearly payment, which has had fewer chances to repeat.

The amount is allowed to change, because a hydro bill is regular but not fixed. When any charge is more than
10% away from the usual amount, the app shows "about $84" instead of "$84".

## What the numbers mean

- **Usual amount:** the median charge.
- **Per month:** the usual amount spread over an average month (30.44 days), so a $120 yearly fee counts as
  $10 a month and a $30 charge every two weeks as about $65.22. The total at the bottom of the card adds these.
- **Next charge:** the last charge plus one period. Monthly and yearly ones keep the same day of the month,
  moved back to the last day in a shorter month (a charge on January 31 is next expected on February 28).

## What is left out

- **Cancelled subscriptions:** when the next charge is overdue by more than half a period (two weeks for a
  monthly one), the subscription is assumed to have ended. The phone sends its own date for this, so the
  answer does not depend on the server's time zone.
- **Refunds and transfers:** refunds (negative amounts) and card payments marked as transfers are not charges.
- **Income:** only spending is checked. A regular paycheque is not listed.

## Known limitations

- Two merchants whose first two words match are treated as one ("Apple Music" and "Apple Music Family" would
  be one group). A merchant whose name is mostly numbers may end up with no name and be skipped.
- A new subscription appears after its third charge (its second, for a yearly one).
- Several charges from one merchant on different schedules (a monthly plan and a yearly add-on) are one
  group, and the schedule check usually rejects the mix.

The rules are tested one by one in `server/spec/recurring.spec.ts`, and end to end through the API in
`server/spec/api.spec.ts`.
