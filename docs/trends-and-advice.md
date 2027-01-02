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

## How much of each trend to believe (`ridgeLine`, `trendErrors`, `pickCandidate`)

A least-squares line through a few noisy months chases the noise, so the projection doesn't carry the raw line on. It chooses one of seven candidates, from no trend to the full trend:

| Candidate | Predicts |
| --- | --- |
| same as last month | the last month repeats |
| flat at the average | a line with its slope shrunk to 0 |
| trend line, some % of its slope kept | ridge regression: slope = Σ (x − x̄)(y − ȳ) / (Σ (x − x̄)² + λ), for λ = 256, 64, 16 and 4 |
| full trend line | λ = 0, the least-squares line above |

The choice is made on your own months. From each past month with at least 3 before it, every candidate sees only the earlier months and predicts 1 and 3 months ahead; the misses are added up over all categories. With a full 12 months, each category makes this choice on its own months instead of the pooled ones. The candidate used is the most cautious one whose average miss is within one standard error of the smallest (the "one standard error rule"), because with few months the smallest miss is partly luck. With no month to test on yet, it uses "same as last month", so no trend is claimed without evidence. The tab names the choice ("Projected with flat at the average…").

The least-squares slope and its *t*-test above still decide whether a category is called rising, falling or steady. Those answer whether there is a trend at all; the chosen candidate answers what to expect next. The reasoning, the options that were rejected, and a simulation of 5,000 households that measures the choice, are in [decision 2 of the decision log](decisions.md#2-spending-trends-are-shrunk-by-as-much-as-your-own-months-justify).

## If the trend continues (`spendingTrends`)

Each category's chosen line is carried on for the next 12 months and never goes below $0. Each month also gets an **80% prediction range**. For a ridge line with penalty λ (λ = 0 is the least-squares line):

```
value(x) ± t₀.₉₀(df) × sd × √( 1 + 1/n + (x − x̄)² × Sxx / (Sxx + λ)² )          Sxx = Σ (x − x̄)²
```

The `1` is the scatter of a single month around the line; the other two terms are how unsure the line itself is, which grows the further ahead you look, more slowly for a more shrunk line. For "same as last month" the range is a random walk's: the typical month-to-month change × √(months ahead). These ranges don't allow for the bias that shrinking brings, and in the simulation they held less than 80% of the time when spending really was creeping or drifting (see [Limits](#limits)).

For each category the tab shows:

| Column | Rule |
| --- | --- |
| Average | Mean of the months used. |
| Trend | The least-squares slope, in dollars a month, and whether it is clear; and, when it differs, the slope the projection uses. |
| In 12 months, projected | The chosen line's value 12 months after the picked month, with its 80% range. |
| Over 12 months vs this month | Σ over the 12 months of (projected − this month). The forecast above repeats this month, so this is how much the trend adds to (or takes off) what the forecast assumes. |
| Budget | The budget from the Cash flow tab, how many of the months went over it, and the first projected month over it ("over now" if this month already is). |

**Total spending** is the sum of the category lines. Least squares is linear in *y*, so this equals one line through total spending, except where a category's line is stopped at $0. The range on the total comes from the total's own scatter, because categories that move together don't cancel out.

## The balance if trends continue (`trendBalance`)

The dotted blue line on the chart, and the last two columns of the forecast table:

```
balance(k) = balance(k − 1) + income × (1 + income growth)^(k / 12) − projected spending(k) − trips in month k
```

Only spending follows its trend. Income stays as the forecast has it (the picked month, grown by the rate you set), for two reasons: income lines are rarely a habit you can change, and keeping them fixed shows the effect of your spending alone. The expense growth rate is not applied on top, because the trend already carries whatever growth there has been. The tab reports the income trend separately, and the suggestions flag a clearly falling income.

## How well the projection has done on your months (`trendBacktest`)

The tab replays four ways of predicting total spending on your own history. At each past month with at least 3 months before it, each method sees only those earlier months:

| Method | Prediction |
| --- | --- |
| This page's projection | The candidate that would have been chosen at that month, from misses on earlier months only, applied to each category and added up. |
| Plain trend line | The least-squares line through the months so far, carried on (never below $0). |
| Same as last month | The last month repeats. This is what the 12-month forecast assumes. |
| Average so far | The mean of the months so far. |

Rerunning the choice at each month matters: scoring the chosen candidate on the same months it was chosen on would flatter it. It does this 1 month ahead and 3 months ahead, and reports each method's average miss (mean absolute error, in dollars).

**On the example budget** (six made-up months with no real trend), the projection missed next month's spending by $39 on average, against $168 for the plain trend line, $67 for "same as last month" and $75 for "average so far". That covers only 3 months, so it is a rough check. Before this change the tab projected with the plain trend line, the worst of the four. The simulation in `eval/trend-study.js` is the better evidence: 12 months out, the projection missed less than the plain line in all 10 simulated cases and stayed within 14% of the best simple method in each.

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
- **The range is too narrow when spending really is creeping or drifting.** In the simulation the 80% range held 53% to 63% of the time 12 months out in those cases (77% to 90% otherwise), because it leaves out the bias that shrinking a trend brings. Overall it still scores better than the old line's range in all 10 cases; a simple widening was tried and made it worse ([decision 2](decisions.md#follow-up-widening-the-range-from-its-own-misses-tried-measured-not-shipped)).
- **One choice for all categories until there is a full year.** With fewer than 12 months the shrinkage is chosen on all categories together, so one category that really is creeping among steady ones can be projected flat. With 12 months each category chooses for itself.
- **Projections never go below $0,** so a fast-falling category stops at $0 instead of going negative, and the total can then differ slightly from one line through total spending.

## Run it

- **Web page:** open `index.html`; the section is on the 12-month forecast tab, under the backtest.
- **API with the AI adviser:** add your key to `server/.env` (see [`server/.env.example`](../server/.env.example)) and start the server. Without a key, everything works and the suggestions come from the rules.
- **Tests:** `node --test` runs the trend and adviser tests with the rest; `npm test` in `server/` runs the API's, with a stand-in for Claude so no test calls the real API.
