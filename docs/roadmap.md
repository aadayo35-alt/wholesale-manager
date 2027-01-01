# Roadmap

This file keeps the plan of the work and the ideas that were collected along
the way. It is a note, not a promise - every step still needs the approval of
the shop owner before any code is written.

## Where the work stands

| Phase | What it is | State |
| ----- | ---------- | ----- |
| Phase 1 | Piece/pack units, weighted average cost, transactional stock, cancellation without deleting | done |
| Phase 2 | Customer/supplier ledger (khata), payments, invoice allocations, returns, adjustments, financial reports | done |
| Phase 3A | Automatic daily backup with retention | 3A.1 done, 3A.2 and 3A.3 waiting |
| Phase 3B | Double-entry accounting: the general ledger, the chart of accounts, the opening balances, the backfill of the old records and the proof | the core is done, the live posting of the new records is next |
| Later | Schemes, quotation, sales order, tiered pricing | not started |

The list of modules and the order of the work now come from
[REQUIREMENTS.md](./REQUIREMENTS.md), the document of the shop. The steps of
that document (0 to 9) are the plan. The steps below are the notes that belong
to them.

### 3A - backup

The engine that makes a backup, checks that it can be restored, keeps the
last fourteen days, copies the backup to a mirror folder and never removes a
backup it cannot restore is in place (`apps/server/src/scripts/backup-engine.ts`).

| Step | What it is | State |
| ---- | ---------- | ----- |
| 3A.1 | The backup engine: validity by a real restore, retention of the last 14 valid backups, quarantine of unusable ones, mirror copy checked by checksum | done |
| 3A.2 | The same rules for the installer of the shop computer (`installer/payload/Backup.ps1`) and the mirror to the synced folder | waiting |
| 3A.3 | The schedule on the shop computer: 14:00 and 21:00, and a run as soon as possible after a missed start | waiting |

### 3B - the accounting of the shop

The design is in [accounting-design.md](./accounting-design.md) and the owner
has approved it. The core is in place:

- the tables `Account`, `JournalEntry` and `JournalLine`,
- the chart of accounts,
- the opening balances (the cash and the bank of the day the accounting
  starts are still to be told by the owner),
- the backfill of the records that are already in the book, with the proof
  (the khata of the customer, the khata of the supplier, the value of the
  stock and the trial balance),
- the command line: `bun run --cwd apps/server db:accounting -- backfill`.

What comes next:

- the posting of the new sales, purchases, payments, returns and adjustments
  as they happen, and the advance that applies itself to the oldest bill,
- the expenses and the salaries,
- the cash, the bank and the closing of the day,
- the reports: Profit & Loss, Trial Balance, Balance Sheet and Cash Flow.

### 3D - credit limit and audit log

- A credit limit per customer, checked on the server when a sale is made.
- A warning in the app when the limit is reached.
- The owner may pass the limit, and the pass is written to the audit log.
- An audit log of who changed what.

### 3E - tiered pricing

Price steps per product (for example a carton is cheaper than a piece). The
schemes, the quotation and the sales order come after this one.

This step is **pushed to later**: the document of the shop
([REQUIREMENTS.md](./REQUIREMENTS.md)) comes first, and the accounting of the
shop is what is needed for the profit to be right. The credit limit and the
audit log moved to the step about users and the audit log.

## Ideas for later phases

### Google Drive through rclone (a later idea only)

The mirror of 3A.2 is the **synced folder** (OneDrive or Google Drive on the
machine of the shop). That is the decision for 3A.2.

`rclone` with a Google Drive remote stays a **later idea**, for a shop that
wants the backups somewhere other than a folder of the machine. It would be
worth having because:

- it works when the folder of OneDrive is not on the machine,
- it works when the shop computer has no internet at the moment of the backup,
  as long as the upload is queued and retried later,
- the shop owner can point it at another remote later (a USB disk, a NAS).

How it would work when the shop asks for it:

1. The backup is written and checked locally, exactly as it is now.
2. The copy to the remote is tried. When it fails (no internet, no drive), the
   backup stays local and the file is written to a small queue file.
3. The next run first tries to empty the queue, then makes the new backup.
4. The queue is never empty silently: a backup that is still waiting for the
   internet is shown as "waiting", never as "backed up".

A local prototype of the shop (the old Flask one) used the same idea: the
backup was written locally first, uploaded with `rclone copy`, and a pending
upload was remembered in a small text file and retried on the next cycle. The
idea is worth keeping for later; the code of that prototype is not used.

### A read-only role for the phone of the owner

The owner wants to look at the numbers from the phone without touching the
data. A `VIEWER` role would see the dashboard, the lists, the sales, the
purchases and the reports, while every write is refused by the server - not
only hidden in the app. The roles are already in the app (`OWNER`, and the
role checks of the cancellation and the payment reversal), so this is mostly
a question of adding the role and refusing the writes everywhere.

### Expenses

A list of expenses with a title, an amount, the date and a note, with its own
page and its own report. The daily profit needs it: the dashboard should
show the sales, the purchases and the expenses of the day side by side.

### Urdu and English labels

The screens should be able to show their labels in Urdu as well, because the
people at the counter read Urdu. The page titles of the old prototype were
written as two languages in one line (for example "Products / مصنوعات"). The
plan for this one:

1. every label of the app goes into one file per language,
2. the language is a setting of the shop, with Urdu and English,
3. the numbers and the money stay in the western digits, because they are
   written that way in the books of the shop,
4. the language is remembered per user, so the phone can be in Urdu and the
   computer in English.

## The old Flask prototype

The prototype of the shop (the one with the Flask application and the SQLite
database) was read once as a reference. It is not part of this application
and none of its code is used here.

What was taken as an idea only:

| From the prototype | What it gave us |
| ------------------ | --------------- |
| `rclone` copy to Google Drive with a pending file | The later idea of a second mirror with an offline retry (not part of 3A.2) |
| A `Viewer` role that is refused on the server | The read-only role of the phone of the owner |
| An `expenses` table and a page | The expense list of the later phases |
| Two languages in the page titles | The Urdu and English labels |
| An `audit` table with the user and the action | The audit log of 3B |

What was **not** taken, on purpose:

- the database is SQLite there, this application uses PostgreSQL,
- the templates are server rendered, this application is a single page app,
- the backup there is a copy of the SQLite file, this application writes a
  dump that is restored into a temporary database to prove it works,
- the stock there is changed without a transaction, here every change of the
  stock and of the money happens inside one transaction.

## Notes that are not built yet

- The app should show the date of the last backup that worked. The data is
  already there (the manifest of the backup folder), only the screen is
  missing.
- The `wm-backup-manifest.json` of the backup folder is what the app will
  read later for that screen.
