# Browser verification

These scripts drive a real Chrome against a running instance of the app. They
check the behaviour a user actually sees, not the implementation behind it.

## Before you start

1. Start the app:

   ```bash
   bun run dev
   ```

   The web app is then served on <http://localhost:5173> and the API on
   <http://localhost:4000>. To run the checks against a production build
   instead, start the built server (`bun run build && bun run --cwd apps/server
   start`) and use `APP_URL=http://localhost:4000`.

2. Make sure Chrome is available. The scripts look for the Chrome that
   `puppeteer` downloaded into `~/.cache/puppeteer/chrome`. If it lives
   somewhere else, point `CHROME_PATH` at it:

   ```bash
   CHROME_PATH=/usr/bin/chromium bun run verify:ui
   ```

## The scripts

| Script | What it covers |
| --- | --- |
| `bun run verify:ui` | Login, dashboard, every main page, the responsive layouts and the mobile drawer. |
| `bun run verify:phase2` | Creation forms, payments, stock adjustments, returns, ledgers and the Excel / PDF exports. |
| `bun run verify:phase3` | Route level code splitting, the loading skeleton, the debounced search, the optimistic active toggle and the overflow of every layout. |
| `bun run verify:actions` | The row actions of the Overview pages: the quick actions on the dashboard, and Pay / Return / Invoice / Bill that link to the selected row. |
| `bun run verify:pagination` | The paging of the product and inventory lists, the search and the low stock filter. |

Every script prints one line per check and ends with the number of checks that
passed. A script exits with a non zero status when a check fails, so they can
be chained in a pipeline.

## Cleaning up after a run

`verify:phase2` and `verify:pagination` create products, customers, suppliers,
sales and returns while they run. They remove them again afterwards, but if a
run is interrupted the leftovers can be removed with:

```bash
bun run --cwd apps/server db:cleanup-demo
```

The script removes every record whose name starts with `Test `, `Phase2 ` or
`ZZ Pagetest`, together with the transactions that belong to them.
