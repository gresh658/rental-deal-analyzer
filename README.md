# Rental Deal Analyzer

A simple, free web page for sizing up long-term rental properties (conventional buy and hold).

1. Type an address and click **Open on Zillow** to look up the Zestimate and Rent Zestimate.
2. Copy the value, rent, taxes and insurance into the form.
3. The analysis updates as you type, graded against your own buy criteria.
4. Save deals and compare up to 4 side by side.

No server, no accounts and no API keys. Saved deals live in your browser's local storage; use **Export** / **Import** to back them up or move them between devices.

## Metrics

| Metric | Formula |
|---|---|
| Net operating income (NOI) | Rent + other income − vacancy − taxes − insurance − HOA − utilities − management − maintenance − CapEx |
| Cash flow | NOI − mortgage payment (principal + interest) |
| Cap rate | Annual NOI ÷ purchase price |
| Cash-on-cash return | Annual cash flow ÷ (down payment + closing costs + up-front repairs) |
| DSCR | NOI ÷ mortgage payment |
| Rent-to-price (1% rule) | Monthly rent ÷ price |
| Gross rent multiplier | Price ÷ annual gross rent |
| Expense ratio (50% rule) | (Operating expenses + vacancy) ÷ gross rent |
| Break-even occupancy | (Operating expenses + mortgage) ÷ gross rent (approximate) |

Management is charged on collected rent; vacancy, maintenance and CapEx are a percentage of gross rent.

Targets (cash flow, cash-on-cash, cap rate, DSCR, rent-to-price) and default assumptions are editable under **Targets & defaults**. A metric is green when it meets the target, yellow when within 75% of it, red otherwise.

## Hosting on GitHub Pages

Settings → Pages → Build and deployment → Source: *Deploy from a branch* → `main` / `(root)`. The site will be at `https://<username>.github.io/rental-deal-analyzer/`.

## Files

- `index.html`: page layout
- `styles.css`: styling
- `app.js`: calculations, saved deals, comparison, import/export

Estimates only, not financial advice.
