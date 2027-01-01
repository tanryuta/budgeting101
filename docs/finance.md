# The finance behind each tab

This page explains every number Budgeting 101 shows, in plain words first and then as the exact rule the code follows. The maths for the Cash flow, Trips and 12-month forecast tabs lives in [`js/finance.js`](../js/finance.js) as pure functions with tests in [`tests/finance.test.js`](../tests/finance.test.js). The month-to-month comparison is drawn in [`js/app.js`](../js/app.js), section 7.

All amounts are in one currency and are entered as monthly figures. Results are rounded to the cent; percentages on screen are rounded for display only. Totals are added up in whole cents (`toCents`, `sumAmts`), not as dollar fractions, so a month whose spending equals its income nets to exactly $0; adding dollars in binary floating point got that comparison wrong in about 18% of random cases ([decision 1](decisions.md#1-money-is-added-in-whole-cents)).

## The month you pick

Every tab works from one month at a time, chosen in the month bar under the tabs. A month holds its own list of income sources and expenses. **Add month** creates the month after the latest one and copies its items, so you only change what is different.

## Budget tab

### Budget wheel

- **Outer ring:** income sources, each sized by its share of the larger of total income and total expenses.
- **Inner ring:** expenses, on the same scale.
- **Centre:** "Left over" (income minus expenses) or "Over by" (expenses minus income).
- When spending is higher than income, the gap shows as a dashed red arc on the outer ring, so the two rings stay comparable.

### Month-to-month comparison

Compares the picked month with the month before it.

| Number | Rule |
| --- | --- |
| Change badge on an expense | Percent change against the expense with the same name (ignoring case) in the previous month. "New" if it wasn't there. Hidden when the change is under 0.05%. |
| Category row | Total per category in each month, the change in dollars and percent, and this month's total as a share of this month's income. |
| Highlighted row | A category that is new, or that rose by 10% or more. |
| Change chart | Click a category to chart its percent change from each month to the next, across every month you have. |

Categories come from the expense's own category, or a suggestion from the keyword rules when none was set. See [CSV import](csv-import.md#6-categorize) for how suggestions are made.

## Cash flow tab

The Cash flow tab treats each month as a small cash-flow statement, the same way a business reports cash in and cash out over a period.

### Cash-flow statement (`cashFlow`)

| Line | Rule |
| --- | --- |
| Opening balance | For the first month, the opening balance you type in. Every later month opens at the previous month's closing balance. |
| Money in | Sum of the month's income sources. |
| Fixed costs | Sum of expenses in categories marked fixed. Rent & fees, Utilities, Subscriptions and Credit card start as fixed; you can switch any category in the Budget vs actual table. |
| Variable spending | Money out minus fixed costs. |
| Net cash flow | Money in minus money out. Labelled "shortfall" when negative. |
| Closing balance | Opening balance plus net cash flow. |

Months are ordered by calendar month, not by the order they were added, so the running balance is consistent.

**Why fixed vs variable matters:** fixed costs are owed whatever you do in a month; variable spending is where a budget can actually move. Splitting them tells you how much room you really have.

### Ratios

| Ratio | Rule | Reads as |
| --- | --- | --- |
| Savings rate | Net cash flow ÷ money in | The share of income you kept. |
| Fixed costs, share of income | Fixed costs ÷ money in | How much of your income is committed before you choose anything. |
| Emergency fund lasts (`runway`) | Emergency fund ÷ this month's money out | Months your savings would cover all current spending if income stopped. |
| On fixed costs only | Emergency fund ÷ fixed costs | Months they would cover if you cut back to fixed costs. |

A ratio shows "n/a" when what it divides by is zero.

### Budget vs actual (`budgetVsActual`)

You set a monthly budget per category. For each category with spending or a budget:

- **Variance = actual − budget.** A positive variance means over budget, a negative one under.
- **Variance %** = variance ÷ budget.
- **Status** is written out ("Over by …", "Under by …", "On budget", "No budget set"), so the meaning never depends on colour.
- **Use this month's actuals as budgets** copies each category's actual, rounded to the dollar, as a starting point.

### Where the money goes (`flowNodes`)

A flow diagram from income sources, through total money in, to spending categories (largest first). Both sides must add up to the same total, so one balancing item is added:

- **Saved** on the spending side when money in is larger.
- **From savings** on the income side when money out is larger.

The same flows are listed with exact amounts in a table under the diagram.

## Trips tab

A trip has a departure and return date, the number of travellers, the amount already saved, and a planned and actual amount for five lines: flights, housing, food, entertainment and shopping.

### Trip budget (`tripCalc`)

| Number | Rule |
| --- | --- |
| Planned, actual | Sum of the five lines. |
| Variance per line | Actual − planned, shown once something has been spent ("Not spent yet" before then). |
| Days | Return date − departure date + 1, so both days count. |
| Per day | Planned total ÷ days. |
| Per person | Planned total ÷ travellers, when there is more than one. |
| Still to save | Planned total − already saved, never below zero. |
| Months left | Calendar months from today's month to the departure month. |
| Save each month | Still to save ÷ months left. If departure is this month or earlier, the whole amount. |
| Fits? | Compares "save each month" with the picked month's net cash flow from the Cash flow tab, and says by how much it falls short when it doesn't fit. |

### Trips in the forecast (`tripOutflows`)

Each trip is subtracted from the forecast once, in its departure month, at the larger of its planned and actual cost. Money you have already set aside is still counted in your balance until then, so the full cost leaves the balance when you travel.

### Flight price check

Compares a quoted fare with what passengers typically paid on that route and gives buy-now-or-wait guidance. The data source, method and limits are on their own page: [Flight price check](flight-prices.md).

## 12-month forecast tab

Projects your balance at the end of each of the next 12 months, starting with the month after the one you picked (`series`).

For month *k* (1 to 12):

```
balance(k) = balance(k − 1)
           + income  × (1 + income growth)^(k / 12)
           − expenses × (1 + expense growth)^(k / 12)
           − trips departing in month k
```

- **Starting balance** is what you type in. Once an opening balance is set on the Cash flow tab, the forecast offers to start from the picked month's closing balance, so the two tabs agree.
- **Growth rates** are yearly rates applied a twelfth at a time, which compounds to exactly the yearly rate after 12 months.
- **Red dot:** the first month the projected balance goes below zero.
- **Table:** the same projection month by month, with money in, money out, trips, the likely range and the what-if balance, under the chart.
- **Summary figures:** monthly net now, savings rate, balance after 12 months, the likely range for that balance, planned trips in the next 12 months, and the largest expense as a share of income.

The forecast is a straight-line projection of one month. It does not know about one-off bills, irregular income, interest or tax, so read it as "if this month repeats", not as a prediction. The backtest and likely range below show how much that assumption has cost on your own months.

### Backtest (`netHistory`, `backtest`)

The forecast's core assumption is "next month looks like this month". The backtest replays that assumption on your own history, using only months up to the one you picked, so it never sees the future:

```
predicted net(t) = income(t − 1) × (1 + income growth)^(1/12) − expenses(t − 1) × (1 + expense growth)^(1/12)
miss(t)          = actual net(t) − predicted net(t)        positive = the month went better than forecast
MAE              = average of |miss|                        "typical miss", in dollars
RMSE             = √(average of miss²)                      weighs big misses more; sizes the range
```

Net is income minus spending for the month. With *N* months you get *N* − 1 misses. The tab shows the MAE, the largest miss and its month, and every month's forecast, actual and miss in a table.

### Likely range (`forecastBand`)

The shaded band is an **80% range**: where the balance would land 8 times in 10 if future months vary as much as past ones did. Each month ahead adds one more month's miss, so if misses are independent from month to month the spread grows with the square root of the months ahead:

```
range(k) = balance(k) ± 1.2816 × RMSE × √k
```

1.2816 is the z-score that leaves 10% of a normal distribution above and 10% below.

The band needs at least 3 misses (4 months up to the one you picked); with fewer, the tab says so and shows no band.

**How the range itself is checked.** Sizing a range from the same misses it is then judged on would flatter it. So each past month is tested against a range built from the *other* months' misses only (leave-one-out), and the tab reports how many fell inside: ideally about 8 in 10.

**Assumptions to keep in mind.** The range assumes misses are independent, centred on zero and roughly normal. A steady trend (spending creeping up every month) breaks the first two, and a single unusual month can widen the band a lot when history is short. With few months the leave-one-out count is a rough check, not a guarantee.

### What-if (`whatIf`)

Three sliders change the picked month by a percentage, from −50% to +50%. For an exact figure, or one outside that range, type either a percentage (−100% to +1000%) or the monthly dollar amount (no upper limit) in the boxes under each slider (`pctForAmount` turns an amount into its percentage). The dollar box is off when the month has nothing in that group to scale:

- **Income:** every income item.
- **Rent & fees:** expenses in the Rent & fees category.
- **Other spending:** every other expense.

The panel compares now and what-if side by side: monthly net, savings rate (net ÷ income), how many months the emergency fund on the Cash flow tab would last on all spending (fund ÷ monthly spending), the balance after 12 months, and the first month below $0. The dashed green line on the chart is the what-if projection, with the same growth rates and trips. Nothing on the panel changes your budget; **Reset sliders** puts them back to 0%.

Older saved budgets had a single "cut expenses by %" what-if. It carries over as the Other spending slider (a 10% cut becomes −10%).

### If your spending trends continue

The section under the backtest carries each category's recent trend on as a straight line, instead of repeating one month, and draws the balance that leads to as a dotted line on the chart. Its method, its backtest and the suggestions built on it are on their own page: [Spending trends and money advice](trends-and-advice.md).
