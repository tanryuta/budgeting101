/**
 * Paying a credit card is not new spending when the card's own purchases are also imported.
 * A payment is left out of totals only when a card statement shows it arriving: same amount, within
 * five days. Without that statement it stays counted, because it is the only record of the spending.
 */
import type { Queryable } from './db.ts';

// Wording of a card payment on a bank statement. "VISA DEBIT PURCHASE" is an ordinary purchase.
const PAYMENT =
  '(payment|pmt|pymt).{0,30}(visa|master ?card|amex|american express|credit ?card)|(visa|master ?card|amex|american express|credit ?card).{0,30}(payment|pmt|pymt|autopay)|kreditkart';
const PURCHASE = 'debit (card )?purchase|visa debit';

export async function matchCards(db: Queryable, userId: number) {
  const open = await db.query(
    'SELECT key, posted_on AS date, cents FROM card_receipts WHERE user_id = $1 AND matched_id IS NULL ORDER BY posted_on',
    [userId],
  );
  let matched = 0;
  for (const r of open.rows) {
    const done = await db.query(
      `WITH pick AS (
         SELECT t.id FROM transactions t
         WHERE t.user_id = $1 AND t.kind = 'expense' AND t.amount_cents = $3
           AND t.posted_on BETWEEN $4::date - 5 AND $4::date + 5
           AND NOT t.transfer AND NOT t.transfer_by_user
           AND t.description ~* $5 AND t.description !~* $6
         ORDER BY abs(t.posted_on - $4::date), t.posted_on LIMIT 1
       ), link AS (
         UPDATE card_receipts c SET matched_id = pick.id FROM pick
         WHERE c.user_id = $1 AND c.key = $2 RETURNING c.matched_id
       )
       UPDATE transactions t SET transfer = true FROM link WHERE t.user_id = $1 AND t.id = link.matched_id`,
      [userId, r.key, r.cents, r.date, PAYMENT, PURCHASE],
    );
    matched += done.rowCount ?? 0;
  }
  return matched;
}

/** Payments that look like card payments but have no card statement to match, so they still count. */
export async function unmatchedPayments(db: Queryable, userId: number) {
  const found = await db.query(
    `SELECT count(*) AS n FROM transactions
     WHERE user_id = $1 AND kind = 'expense' AND NOT transfer AND NOT transfer_by_user
       AND description ~* $2 AND description !~* $3`,
    [userId, PAYMENT, PURCHASE],
  );
  return found.rows[0].n as number;
}

/** Forget an automatic match, so it can be worked out again after an edit. */
export async function unlink(db: Queryable, userId: number, id: string) {
  await db.query('UPDATE card_receipts SET matched_id = NULL WHERE user_id = $1 AND matched_id = $2', [userId, id]);
  await db.query(
    'UPDATE transactions SET transfer = false WHERE user_id = $1 AND id = $2 AND transfer AND NOT transfer_by_user',
    [userId, id],
  );
}
