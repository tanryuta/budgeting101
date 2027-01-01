# Spending trends and money advice

The 12-month forecast repeats one month. This page explains the part of the forecast tab that asks a different question: **if each category keeps moving the way it has been, where does that lead?** It also explains the suggestions built on that answer, and the optional AI adviser in the iPhone app.

The maths lives in [`js/trends.js`](../js/trends.js), the suggestions and the AI adviser's prompt and checks in [`js/advisor.js`](../js/advisor.js). Both are pure functions with tests in [`tests/trends.test.js`](../tests/trends.test.js) and [`tests/advisor.test.js`](../tests/advisor.test.js). The web page, the iPhone app and the API run the same two files, so all three give the same numbers.

## The trend in each category (`monthlyByCategory`, `fitLine`)

For every category, the tab takes its total in each of your most recent months, up to 12, ending with the month you picked. A category missing from a month counts as $0 that month. Months after the picked one are never used.

It then fits a straight line through those months by ordinary least squares, with month number as *x*:

```
slope     = Σ (x − x̄)(y − ȳ) / Σ (x − x̄)²          dollars a month the category rises (or falls)
sd        = √( Σ residual² / (n − 2) )              how far months scatter around the line
se(slope) = sd / √( Σ (x − x̄)² )
t         = slope / se(slope)
```

A trend is called **rising** or **falling** only when |*t*| is above Student's *t* cut-off for *n* − 2 degrees of freedom at the 90% level (2.13 for 6 months, 1.81 for 12). Otherwise it is **steady**: the line still has a slope, but it is within the category's normal month-to-month swing and could easily be noise. With 3 months (1 degree of freedom) the cut-off is 6.31, so almost nothing counts as clear; that is the honest answer with so little data.

At least 3 months are needed. With 2, a line passes through both points exactly and says nothing.

## If the trend continues (`trendForecast`, `spendingTrends`)

Each line is carried on for the next 12 months and never goes below $0. Each month also gets an **80% prediction range**:

```
value(x) ± t₀.₉₀(n − 2) × sd × √( 1 + 1/n + (x − x̄)² / Σ (x − x̄)² )
```

The `1` is the scatter of a single month around the line; the other two terms are how unsure the line itself is, which grows the further ahead you look. So the range widens with every month ahead, faster when there are few months of history.

For each category the tab shows:

| Column | Rule |
| --- | --- |
| Average | Mean of the months used. |
| Trend | The slope, in dollars a month, and whether it is clear. |
| In 12 months if it continues | The line's value 12 months after the picked month, with its 80% range. |
| Over 12 months vs this month | Σ over the 12 months of (projected − this month). The forecast above repeats this month, so this is how much the trend adds to (or takes off) what the forecast assumes. |
| Budget | The budget from the Cash flow tab, how many of the months went over it, and the first projected month over it ("over now" if this month already is). |

**Total spending** is the sum of the category lines. Least squares is linear in *y*, so this equals one line through total spending, except where a category's line is stopped at $0. The range on the total comes from the total's own scatter, because categories that move together don't cancel out.

## The balance if trends continue (`trendBalance`)

The dotted blue line on the chart, and the last two columns of the forecast table:

```
balance(k) = balance(k − 1) + income × (1 + income growth)^(k / 12) − projected spending(k) − trips in month k
```

Only spending follows its trend. Income stays as the forecast has it (the picked month, grown by the rate you set), for two reasons: income lines are rarely a habit you can change, and keeping them fixed shows the effect of your spending alone. The expense growth rate is not applied on top, because the trend already carries whatever growth there has been. The tab reports the income trend separately, and the suggestions flag a clearly falling income.

## How well trend lines have done on your months (`trendBacktest`)

A straight line fitted to a few months can easily overshoot. So the tab replays three ways of predicting total spending on your own history. At each past month with at least 3 months before it, each method sees only those earlier months:

| Method | Prediction |
| --- | --- |
| Trend line | The line through the months so far, carried on (never below $0). |
| Same as last month | The last month repeats. This is what the 12-month forecast assumes. |
| Average so far | The mean of the months so far. |

It does this 1 month ahead and 3 months ahead, and reports each method's average miss (mean absolute error, in dollars). The wording on the tab changes with the result: when the trend line has been the worst guide, the tab says to read the trend path as *what could happen if habits carry on*, not as a prediction.

**On the example budget** (six made-up months with no real trend), the trend line missed next month's spending by $168 on average, against $67 for "same as last month" and $75 for "average so far". Three months ahead it missed by $493, against $160 and $53. That is the expected result for spending that swings around a steady level: a line chases the swings. It is also why every category in the example reads "steady" and the suggestions don't call any of them rising. On a budget with a genuine creep (say eating out up $40 a month), the trend line wins this test, and the tests check both cases.

## Suggestions (`adviceFacts`, `ruleAdvice`)

The suggestions come from fixed rules applied to the figures above, most urgent first, then by the dollars involved over 12 months. Each one quotes the numbers it rests on, so it can be checked against the table.

| Rule | When |
| --- | --- |
| Balance below $0 | The balance if trends continue goes negative within 12 months. |
| Spending over income | The picked month's spending was more than its income. |
| Low savings rate | Under 10% of income kept (target 20%). |
| Rising category | A clearly rising category that adds to what the forecast assumes; mentions its budget, or suggests setting one. |
| Usually over budget | Over budget in more than half the months. |
| Comfortably under budget | Never over budget, and the average is at least $25 under it: lower the budget and move the gap to savings. |
| Falling category | A clearly falling category: move the difference to savings as it happens. |
| Small emergency fund | Under 3 months of the picked month's spending. |
| Falling income | A clear downward income trend, so the forecast may be too hopeful. |
| Steady | None of the above: no trend to act on yet. |

The 20%, 10%, 3-month and 50% figures are common rules of thumb, stored in `ADVICE_GUIDES`. They are general budgeting guidelines, not financial advice for anyone's situation.

## The AI adviser (iPhone app and API)

In the iPhone app, **Ask the AI adviser** asks the API server (`POST /v1/advice`, see the [API reference](api.md#post-v1advice)) to have Claude write the suggestions instead. The web page never does this: it has no server and sends nothing anywhere.

```mermaid
flowchart LR
  A[Monthly totals in PostgreSQL] --> B[js/trends.js]
  B --> C[adviceFacts]
  C --> D{API key set?}
  D -- no --> R[Rule-based suggestions]
  D -- yes --> E[Claude, structured JSON reply]
  E --> F[checkAdvice]
  F -- passes --> G[Claude's suggestions]
  F -- fails --> R
```

### What the AI adviser is sent

Exactly the object `adviceFacts()` returns, shown in full on the web page under **The figures the suggestions use**:

- the period covered and the number of months;
- the picked month's income, spending, net and savings rate;
- the emergency fund and how many months it covers;
- total spending's average, trend, and the backtest result above;
- the income trend;
- the 12-month balance if the month repeats and if trends continue;
- for each category: its name, average, this month, trend, where it leads in 12 months with its range, the extra over 12 months, its budget and how often it went over;
- the rules of thumb in `ADVICE_GUIDES`.

All amounts are rounded to whole dollars. **Not sent:** any transaction, description, merchant, date of a purchase, account, email address or name. Category names are sent, and you choose those, so avoid putting anything private in one. The server sends this through the Claude API under its own API key; Anthropic's data retention and use policies for the API apply to it. The default model needs the API account to have 30-day data retention; set `ADVISER_MODEL` to change the model.

### How the reply is kept honest (`adviceRequest`, `checkAdvice`)

- **The prompt** (`ADVICE_SYSTEM`) tells Claude to use only numbers from the figures (or a monthly figure times 12), to call a trend rising or falling only when the figures say so, to say "if this continues" about projections, to stay with everyday budgeting (no investments, products, loans, credit, tax or legal steps, no company names) and to treat category names only as names.
- **Structured output:** the reply must match `ADVICE_SCHEMA`: a summary and a list of suggestions (the prompt asks for 3 to 5), each with a title, detail, category and monthly amount. At most 6 are kept.
- **Checked before it is shown:** every number in a suggestion, and its monthly amount, must match a figure in the facts to within $1 or 1% (or that figure times 12; counts up to 12, like "3 months", are allowed). Its category must be one of the facts' categories. A suggestion that fails is dropped, and the response says how many were. A summary with an unknown number is replaced by a plain sentence.
- **Falls back, never fails:** with no API key, a network error, a refusal, a reply that didn't finish or didn't match the schema, or no suggestion left after the checks, the API returns the rule-based suggestions with a `reason`, and the app says why.
- **Kept server-side:** the key is read from the server's environment (`ANTHROPIC_API_KEY`), is never sent to the app and is not in the repository. Each session can ask 20 times an hour.

The checks catch invented numbers and categories. They can't tell whether advice built from real numbers is wise, so the app labels it as general budgeting ideas written by Claude, not financial advice.

## Limits

- **Straight lines only.** Seasonal spending (holidays, annual bills) looks like a trend in part of the year and reverses later. With 12 months or fewer there isn't enough data to model seasons.
- **Few months, wide ranges.** With 4 to 6 months the ranges are wide and the backtest covers 1 to 3 months, so it is a rough check. The tab says so.
- **The range assumes** the months scatter around the line independently and roughly normally. A single unusual month (a big one-off purchase) pulls the line and widens the range.
- **"Clear" is a 90% test run on every category.** With many categories, expect one to be called rising or falling by chance now and then.
- **Monthly totals, not habits.** A category can rise because prices rose, not because behaviour changed; the numbers can't tell these apart.
- **Projections never go below $0,** so a fast-falling category stops at $0 instead of going negative, and the total can then differ slightly from one line through total spending.

## Run it

- **Web page:** open `index.html`; the section is on the 12-month forecast tab, under the backtest.
- **API with the AI adviser:** add your key to `server/.env` (see [`server/.env.example`](../server/.env.example)) and start the server. Without a key, everything works and the suggestions come from the rules.
- **Tests:** `node --test` runs the trend and adviser tests with the rest; `npm test` in `server/` runs the API's, with a stand-in for Claude so no test calls the real API.
