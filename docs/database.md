# Database

Wholesale Manager stores all business data in a PostgreSQL database that runs
on the shop computer. The database is **never** exposed to the local network -
only the API can reach it.

## 1. Engine choice

PostgreSQL was chosen because:

- **Exact decimal arithmetic.** All money columns use `DECIMAL(14,2)`.
  Floating point (`REAL`/`DOUBLE`) cannot represent 0.10 reliably, and a
  wholesale shop balances must be exact to the paisa.
- **Transactional integrity.** A sale decrements stock and writes an invoice
  inside one transaction (`apps/server/src/services/sales.service.ts`). If
  anything fails, nothing is half-written.
- **Mature and offline.** No cloud account, no licence server, no telemetry.
- **Enum-like columns.** The schema uses `String` columns with a documented set
  of values rather than PostgreSQL enums, so adding a value later is a code
  change and not a `ALTER TYPE` migration.

## 2. Installation on Windows

**With the offline installer (the normal case):** nothing has to be downloaded
and nothing has to be installed by hand. PostgreSQL is bundled with the
installer, unpacked into `C:\Program Files\WholesaleManager\runtime\postgresql`
and registered as the service `WholesaleManagerDB`.

**When installing from the source code:** install PostgreSQL 15 or 16 from
<https://www.postgresql.org/download/windows/> and run the installer with:

- Superuser: `postgres`
- Password: a strong password (the setup script asks for it interactively)
- Port: `5432`
- Locale: `English, United States`

Do not install pgAdmin unless you want it - the API does not need it.

## 3. Security hardening (important)

By default PostgreSQL listens on all interfaces. On the shop computer it must
listen on **localhost only**.

Edit `C:\Program Files\PostgreSQL\16\data\postgresql.conf`:

```conf
# Only accept connections from this machine.
listen_addresses = 'localhost'

# Reject any non-local TCP connection.
host all  all  127.0.0.1/32  scram-sha-256
host all  all  ::1/128       scram-sha-256
```

In `pg_hba.conf`, remove or comment out any `host all all 0.0.0.0/0` and
`::/0` entries.

Restart the service:

```powershell
Restart-Service postgresql-x64-16
```

Verify from another device on the Wi-Fi - it must **fail**:

```powershell
Test-NetConnection -ComputerName 192.168.1.10 -Port 5432
```

> `TcpTestSucceeded : False` is the expected and correct result.

The offline installer adds a Windows Firewall block rule for port 5432 as a
second layer of protection.

## 4. Creating the application database

**With the offline installer** the database, the role, the schema and the
owner account are created by `Install.cmd`. Nothing has to be done by hand.

**When installing from the source code**, use the helper of the installer - it
is idempotent:

```powershell
cd installer\payload
.\Install.ps1
```

It creates:

- the role `wholesale` (no superuser rights, no createdb),
- the database `wholesale_manager` owned by that role,
- the Prisma schema via `prisma migrate deploy`,
- the shop profile and owner account via the seed.

The application connects with:

```dotenv
DATABASE_URL="postgresql://wholesale:YOUR-APP-PASSWORD@127.0.0.1:5432/wholesale_manager?schema=public"
```

The password in `DATABASE_URL` must be URL-encoded if it contains `@`, `:`, `/`
or `#`.

## 5. Schema

Defined in `apps/server/prisma/schema.prisma`. The initial migration lives in
`apps/server/prisma/migrations/<timestamp>_init/`.

| Table            | Purpose                                                |
| ---------------- | ------------------------------------------------------ |
| `Shop`           | Installation configuration: branding, contacts, settings |
| `User`           | Staff accounts (password stored as a bcrypt hash)       |
| `Session`        | Revocable server-side sessions                          |
| `Category`       | Product categories (self-referencing tree)              |
| `Product`        | Catalogue items with price, tax and stock               |
| `Customer`       | Customers with a derived outstanding balance            |
| `Supplier`       | Suppliers with a derived outstanding balance            |
| `Sale` / `SaleItem` | Sales invoices and their lines                       |
| `Purchase` / `PurchaseItem` | Purchase records and their lines                |
| `Payment`          | Money received from customers and paid to suppliers    |
| `StockAdjustment`  | Manual stock corrections (count, damage, opening)      |
| `SaleReturn` / `SaleReturnItem` | Goods taken back by a customer, against an invoice |
| `PurchaseReturn` / `PurchaseReturnItem` | Goods sent back to a supplier, against a purchase |
| `StockMovement`  | Append-only ledger of every stock change                |

### The three amounts on an invoice

Both `Sale` and `Purchase` carry `total`, `creditedAmount` and `paidAmount`,
plus a derived `balance`:

```
balance = total - creditedAmount - paidAmount
```

`creditedAmount` grows when goods are returned, `paidAmount` grows when money
is received or paid. The balance is therefore never adjusted directly - it is
always recalculated, so a return can only lower what is owed, never raise it.
A negative balance means the counter is in credit with that party (for example
goods returned after the invoice was already paid in full).

The amount handed over at the counter is stored as a `Payment` row that points
at the invoice, so the customer and supplier ledgers show every rupee that
moved.

### Money columns

All money uses `Decimal @db.Decimal(14, 2)`. The API converts them to plain
numbers at the boundary (`Number(value)`) and the client formats them with
`Intl.NumberFormat`. No floating point arithmetic is performed on balances in
the database itself - totals are computed inside the database transaction and
written back as exact decimals.

### Stock quantities

`stockQuantity` is an `Int` - a shop does not trade in fractions of a packet.
Every change writes a `StockMovement` row recording the type
(`OPENING`, `SALE`, `PURCHASE`, `ADJUSTMENT`, `SALE_RETURN`, `PURCHASE_RETURN`),
the quantity delta and the resulting balance, so the current quantity can
always be explained.

### Units: pieces and packs

The stock is always kept in **pieces**. A product may additionally have a pack:

| Column     | Meaning                                              |
| ---------- | ---------------------------------------------------- |
| `packSize` | How many pieces one pack holds (24 for a carton)     |
| `packUnit` | The name of the pack ("CARTON", "DOZEN", "BOX", ...) |

The shopkeeper writes "2" and picks "CARTON", so every invoice and purchase
line keeps two numbers:

| Column         | Meaning                                                 |
| -------------- | ------------------------------------------------------- |
| `quantity`     | The number the shopkeeper entered, in the chosen unit   |
| `pieceQuantity`| The same quantity in pieces - this is what moves stock  |
| `unitLabel`    | The unit the quantity was entered in                    |

A pack of 24 pieces written as "2 CARTON" therefore moves 48 pieces and keeps
2 as the invoiced quantity, so the money on the invoice stays what the
shopkeeper wrote.

### Average cost

`Product.avgCost` is the moving weighted average cost of **one piece**. It is
the value the stock is worth, and it is what the profit of an invoice is
measured against.

- A purchase brings new pieces at their own price, so the average of the old
  stock and the new stock is worked out again.
- `SaleItem.unitCost` snapshots the average cost per piece at the moment of the
  sale, so the profit of an invoice stays known even when the cost changes
  later.
- A cancelled invoice, a sale return, a cancelled purchase or a purchase
  return puts the goods back with the value they left the stock with, so the
  average cost of what stays is worked out again.
- A stock adjustment can carry the cost of one piece (`StockAdjustment.unitCost`)
  when stock is added; a recount only says how many pieces are there and
  therefore keeps the average cost.

All of this happens inside the Prisma transaction of the document, so the
stock, the movements and the average cost can never drift apart.

### Cancellation

An invoice is never deleted. `Sale` and `Purchase` carry `cancelledAt`,
`cancelledById` and `cancelReason`, and the status becomes `CANCELLED`. The
stock is put back (or taken out again), the payments of the document are
marked as reversed (`Payment.reversedAt`, `Payment.reversalReason`) and the
paid amount and balance are reset.

Cancelled invoices and reversed payments are left out of the dashboard, the
reports and the ledgers, but they stay visible in the list so the money trail
of the shop stays complete. Only `OWNER` and `MANAGER` may cancel, and the
check is made on the server.

## 6. Migrations

```powershell
# Development - creates a new migration from schema changes
bun run db:migrate

# Production - applies migrations that already exist
bun run db:deploy

# Regenerate the Prisma client after a schema change
bun run db:generate
```

Migrations are applied automatically by the setup script and should be applied
by the deployment process before the service starts.

### Where the environment comes from

The Prisma CLI reads its environment from the `.env` next to the schema, and
the schema lives in `apps/server/prisma`, while the environment of the project
lives in the `.env` of the repository root. The `db:` scripts therefore go
through `apps/server/scripts/prisma-cli.mjs`, which loads the root `.env`
first and then starts the CLI. A `DATABASE_URL` that is already set in the
environment always wins, so a single command can point at another database:

```powershell
# Apply the migrations to another database
$env:DATABASE_URL="postgresql://..."; bun run db:deploy
```

### Before applying a migration

Take a backup first, so the data can be brought back if the migration goes
wrong:

```powershell
bun run --cwd apps/server db:backup
```

The dump is written to `backups/`. Never run `bun run db:reset` on a shop
installation - it drops the database and all the real data of the shop.

### Adding a migration

```powershell
cd apps/server
bunx prisma migrate dev --name add_product_expiry_date
```

Commit both the schema change **and** the generated migration folder.

## 7. Backup and restore

### Backup

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" `
    -h 127.0.0.1 -U wholesale -d wholesale_manager `
    -Fc -f "D:\Backups\wholesale_manager_$(Get-Date -Format yyyyMMdd).dump"
```

Schedule it daily with Windows Task Scheduler. Keep at least 30 daily backups
and 12 monthly ones.

### Restore

```powershell
# Stop the service first
Stop-Service WholesaleManager

# Recreate an empty database
& "C:\Program Files\PostgreSQL\16\bin\dropdb.exe" -h 127.0.0.1 -U postgres wholesale_manager
& "C:\Program Files\PostgreSQL\16\bin\createdb.exe" -h 127.0.0.1 -U postgres -O wholesale wholesale_manager

& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" `
    -h 127.0.0.1 -U wholesale -d wholesale_manager `
    "D:\Backups\wholesale_manager_20260101.dump"

Start-Service WholesaleManager
```

## 8. Multi-customer installations

Each shop gets **its own installation** with its own database, its own
certificate and its own service. A second shop on the same computer is
installed into its own folders and is reached on its own port:

```powershell
.\payload\Install.ps1 -InstallDir 'C:\Program Files\WholesaleManager Shop 2' `
    -DataDir 'C:\ProgramData\WholesaleManager Shop 2' `
    -Port 3001 -ShopName 'Al Madina Traders'
```

No schema changes are needed - the schema is identical for every installation,
only the seed data differs.

## 9. The test database

The API test suite runs against a **separate** database so that installation
data is never touched:

```powershell
# Create the test database and apply the schema
cd apps/server
bun run test:setup

# Run the suite
bun run test
```

`apps/server/tests/setup.ts` rewrites the database name in `DATABASE_URL` to
`wholesale_manager_test` before any module reads the configuration, and the
suite deletes every row it created afterwards.

### The guard of the test database

The tests wipe their tables, so they must never be pointed at the database of
the shop. Two things stop that from happening:

1. The `.env` files cannot take the URL of the test database away. The value
   of `DATABASE_URL` that is already in the environment wins over the
   `.env` of the repository root and over the `.env` of the server, so an
   `apps/server/.env` with the URL of the shop is harmless.
2. The name of the database is asked from PostgreSQL before the first write.
   A database whose name does not end with `_test` stops the suite, the test
   setup and the browser checks immediately.

The same guard is used by `bun run test:setup` and by the verification
scripts under `scripts/verify/`.

## 10. Maintenance

| Task             | Command                                                            |
| ---------------- | ------------------------------------------------------------------ |
| Reclaim space    | `VACUUM FULL ANALYZE wholesale_manager;`                           |
| Analyze tables  | `ANALYZE;`                                                          |
| List sizes       | `SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) FROM pg_class WHERE relname LIKE '\_%' ORDER BY pg_total_relation_size(relid) DESC;` |
| Active queries   | `SELECT pid, state, query FROM pg_stat_activity WHERE datname = 'wholesale_manager';` |

Run `VACUUM` nightly through Task Scheduler if the shop records many
transactions per day.
