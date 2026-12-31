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
  tax rate, stock level and reorder level.
- **Sales** - invoices with line items, discounts, tax and payment status
  (paid / partial / unpaid). Stock is decremented transactionally.
- **Purchases** - stock received from suppliers with outstanding payables.
- **Inventory** - stock on hand, reorder status and stock valuation.
- **Customers / Suppliers** - ledgers with derived outstanding balances.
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
│  ├─ windows/      Service and database setup scripts
│  ├─ network/      LAN discovery, firewall rules, connectivity test
│  └─ certificates/ Local TLS certificate generation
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
cd apps/server
bunx prisma migrate dev
bun run db:seed

# 4. Run the application
cd ../..
bun run dev
```

- Web app: <http://localhost:5173>
- API: <http://localhost:3000/api/v1>
- Health check: <http://localhost:3000/api/v1/health>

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
| `bun run db:reset`     | Reset the database and re-apply migrations     |

Workspace-scoped commands:

```bash
bun run --cwd apps/server dev
bun run --cwd apps/web build
bun run --cwd apps/web icons     # regenerate the PWA icon set
bun run --cwd apps/desktop build # build the Tauri installers
```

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

**Phase 2 - next:** product and party creation forms, stock adjustments,
invoice printing, customer/supplier ledgers, payments and returns.
