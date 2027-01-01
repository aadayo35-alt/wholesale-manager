# Wholesale Manager

Offline-first wholesale business management software.

Wholesale Manager is the product. **Muzamil Wholesale Shop** is the first
customer installation, configured with its own branding, contacts and
database. The core application contains no hardcoded customer details, so a
second shop can be installed without changing any code.

Everything runs on the shop's own hardware and Wi-Fi. No internet connection,
no cloud services, no external APIs.

---

## What it does

- **Dashboard** - total products, today's sales, today's purchases, customer
  receivables, supplier payables, total stock value, recent transactions, low
  stock alerts and a seven-day sales trend. All figures are computed live from
  the database.
- **Products** - catalogue with SKU, category, unit, purchase price, sale price,
  tax rate, stock level and reorder level. A product can also have a pack
  (for example 24 pieces per carton), so the shop can sell in pieces or in
  whole cartons.
- **Sales** - invoices with line items, discounts, tax and payment status
  (paid / partial / unpaid). Stock is decremented transactionally, and the
  quantity can be entered in pieces or in packs.
- **Purchases** - stock received from suppliers with outstanding payables. A
  purchase moves the weighted average cost of the product.
- **Inventory** - stock on hand, reorder status and stock valuation at the
  average cost of one piece.
- **Cancellation** - a sale or a purchase can be cancelled without deleting
  it: the stock is put back, the payments are marked as reversed and the
  document stays in the book. Only the owner and a manager may do this.
- **Customers / Suppliers** - ledgers with derived outstanding balances, and
  full statement-of-account pages with a running balance.
- **Payments** - money received from customers and paid to suppliers, either
  against an invoice or on account. The amount received at the counter is
  stored as a payment, so every rupee is traceable.
- **Returns** - goods taken back by a customer or sent back to a supplier.
  A return is always linked to an invoice or purchase bill, and it lowers the
  outstanding amount instead of raising it.
- **Stock adjustments** - recount, damage, theft and opening stock corrections,
  each written to the stock movement history.
- **Invoices** - printable invoice layout for the counter, with the shop
  profile, the balance due and the payment status.
- **Reports** - sales, purchases and inventory reports, printable and
  exportable to Excel and PDF.
- **Settings** - shop profile (name, contacts, address, categories, currency,
  invoice prefix) editable by the owner.
- **Accounts** - role-based access: `OWNER`, `MANAGER`, `CASHIER`,
  `STOCK_MANAGER`.

---

## Technology

| Layer     | Stack                                                       |
| --------- | ----------------------------------------------------------- |
| Frontend  | React 18, TypeScript, Vite, Tailwind CSS, TanStack Query     |
| Desktop   | Tauri 2 (Windows)                                           |
| Backend   | Node.js 20+, Express 4, TypeScript, Socket.IO                |
| Database  | PostgreSQL (local), Prisma 6 ORM with migrations             |
| Mobile    | Installable PWA (service worker + web app manifest)         |
| Shared    | Shared TypeScript types and Zod validation schemas           |

---

## Repository layout

```
wholesale-manager/
├─ apps/
│  ├─ web/          React + Vite + Tailwind SPA and PWA
│  ├─ server/       Express API, Prisma schema, migrations, seed
│  └─ desktop/      Tauri desktop shell
├─ shared/
│  ├─ types/        API contract types
│  ├─ validation/   Zod schemas shared by client and server
│  └─ constants/    Roles, navigation model, units, defaults
├─ installer/
│  ├─ payload/      The offline installer (install, update, backup, restore,
│  │                uninstall, check) and its shared helpers
│  └─ build/        The builder that assembles the offline bundle
└─ docs/            architecture, installation, database, network setup
```

---

## Quick start (development)

```bash
# 1. Install dependencies
bun install

# 2. Configure the environment
cp .env.example .env
#    Then edit DATABASE_URL and JWT_SECRET in .env

# 3. Create the database (PostgreSQL must be running locally)
#    db:migrate creates and applies a migration (development)
bun run db:migrate
#    db:deploy only applies the migrations that already exist (production)
#    bun run db:deploy
bun run db:seed

# 4. Run the application
bun run dev
```

- Web app: <http://localhost:5173>
- API: <http://localhost:4000/api/v1> (the port comes from `PORT` in `.env`)
- Health check: <http://localhost:4000/api/v1/health>

Default seeded account:

```
Email:    admin@muzamilwholesale.local
Password: ChangeMe123!
```

Change the password immediately after the first sign-in.

---

## Commands

| Command                | Description                                    |
| ---------------------- | ---------------------------------------------- |
| `bun install`          | Install all workspace dependencies             |
| `bun run dev`          | Run the API and the web app with hot reload   |
| `bun run dev:server`   | Run only the API                               |
| `bun run dev:web`      | Run only the web app                           |
| `bun run build`        | Build shared packages, API and web app         |
| `bun run build:shared` | Build the shared packages only                 |
| `bun run typecheck`    | Type-check every workspace                     |
| `bun run db:generate`  | Regenerate the Prisma client                   |
| `bun run db:migrate`   | Create and apply a migration (development)     |
| `bun run db:deploy`    | Apply pending migrations (production)          |
| `bun run db:seed`      | Seed the shop profile and owner account        |
| `bun run db:backup`    | Write a SQL backup of the database to `backups/` |
| `bun run db:reset`     | Reset the database and re-apply migrations     |

### Updating an existing installation

```bash
bun run --cwd apps/server db:backup   # 1. back up the data first
git pull                             # 2. get the new code
bun run db:deploy                    # 3. apply the migrations
bun run build                        # 4. build
bun run dev                          # 5. start
```

`db:deploy` only applies migrations that already exist. Never use `db:reset`
on a shop installation - it drops the real data of the shop. See
[docs/installation.md](docs/installation.md) for the full procedure.

Workspace-scoped commands:

```bash
bun run --cwd apps/server dev
bun run --cwd apps/web build
bun run --cwd apps/web icons     # regenerate the PWA icon set
bun run --cwd apps/desktop build # build the Tauri desktop application

# Build the offline Windows installer bundle (needs internet once)
bun run installer:build

# Check the installer scripts and their helpers
bun run installer:validate
bun run installer:test
```

The last command writes `dist/installer`, which is the folder that is copied
to the shop computer. It contains Node.js, PostgreSQL, NSSM, the compiled
application and the installer scripts, so the installation needs no internet
connection. See [docs/installation.md](docs/installation.md).

---

## Testing

```bash
bun run test
```

Runs the API test suite (health check, authentication, validation, catalogue,
sales, purchases and dashboard aggregation) against a live database.

---

## Documentation

| Document                              | Contents                                     |
| ------------------------------------- | -------------------------------------------- |
| [docs/architecture.md](docs/architecture.md)     | Design, layering, technical decisions, offline model, security |
| [docs/installation.md](docs/installation.md)     | Full installation on the shop computer      |
| [docs/database.md](docs/database.md)             | PostgreSQL setup, schema, migrations, backup |
| [docs/network-setup.md](docs/network-setup.md)   | Wi-Fi configuration, HTTPS, PWA install      |

---

## Phase status

**Phase 1 - Foundation (complete):** monorepo, frontend, backend, database,
authentication, dashboard, responsive layouts, PWA, Tauri foundation, installer
scripts and documentation.

**Phase 2 - complete:** product and party creation forms, stock adjustments,
invoice printing, customer/supplier ledgers, payments and returns, PDF and
Excel exports.

### Phase 2 API endpoints

All endpoints are prefixed with `/api/v1` and require a bearer token except
`/health` and `/config`.

| Method | Endpoint | Purpose |
| ------ | -------- | ------- |
| GET / POST | `/products`, `/categories` | Catalogue |
| PUT / DELETE | `/products/:id`, `/customers/:id`, `/suppliers/:id` | Edit and remove records |
| GET / POST | `/sales`, `/purchases` | Invoices and stock receipts |
| GET / POST | `/payments` | Money received and paid |
| GET / DELETE | `/payments/:id` | Inspect or reverse a payment |
| GET / POST | `/adjustments` | Stock counts, damage and corrections |
| GET / POST | `/sale-returns`, `/purchase-returns` | Returns against an invoice or purchase |
| GET | `/ledger/customer`, `/ledger/supplier` | Statement of account with running balance |
| GET | `/reports?type=...&format=json\|xlsx\|pdf` | Sales, purchases and inventory reports |
| GET | `/dashboard/summary` | Live dashboard figures |

### LAN / phone configuration

The web app calls the API on the same origin, so a phone on the shop Wi-Fi
reaches the API through the address the phone already loaded the page from.
`VITE_API_BASE_URL` is therefore left empty in `.env`:

```env
VITE_API_BASE_URL=
VITE_API_PROXY_TARGET=http://localhost:4000
```

`VITE_API_PROXY_TARGET` is only used by the Vite development server to proxy
`/api` and `/socket.io`. It is never used in a production build.
