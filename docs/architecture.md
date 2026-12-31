# Architecture

Wholesale Manager is an offline-first business management system for wholesale
shops. It runs entirely on the shop's own hardware and network - no cloud
services, no internet connection, no third-party APIs.

## 1. Product vs. installation

Wholesale Manager is the **product**. A **shop installation** is one running
copy of the product for one customer.

| Concern                | Where it lives                                      |
| ---------------------- | --------------------------------------------------- |
| Product name           | `shared/constants` (`APP_NAME`)                     |
| Shop name and contacts | `Shop` table, editable in Settings                 |
| Business categories    | `Shop.categories` (seeded per installation)        |
| Currency, invoice prefix | `Shop` table                                      |
| Financial data         | The installation's own PostgreSQL database          |
| Branding               | `apps/web/src/components/navigation/Brand.tsx`      |

No customer name is hardcoded in a reusable component. The only place
"Muzamil Wholesale Shop" appears is the **seed script**
(`apps/server/prisma/seed.ts`), which is the installation-time configuration
script, not application code.

To install for a new shop:

1. Create a new PostgreSQL database.
2. Run `prisma migrate deploy`.
3. Run the seed with that shop's details.
4. The application picks up the new branding automatically.

## 2. Runtime topology

```
        ┌─────────────────────────────────────────────┐
        │            Shop Wi-Fi router (LAN)           │
        └───────┬──────────────────────┬───────────────┘
                │                      │
     ┌──────────▼─────────┐   ┌────────▼──────────────────┐
     │  Main Windows PC   │   │  Phone / tablet / laptop  │
     │                    │   │  (PWA or browser)         │
     │  ┌──────────────┐  │   │                           │
     │  │ Express API  │  │   └───────────┬───────────────┘
     │  │  + Socket.IO │◄─┼───────────────┘  HTTP / HTTPS
     │  └──────┬───────┘  │                   (port 3000)
     │         │          │
     │  ┌──────▼───────┐  │
     │  │  PostgreSQL  │  │  ← bound to 127.0.0.1 only
     │  │  (5432)      │  │     never exposed to the LAN
     │  └──────────────┘  │
     └────────────────────┘
```

- The **API is the only component that touches the database.**
- Devices are ordinary browsers (or the installed PWA) - no client-side
  database, no direct SQL from a phone.
- The API serves the built web bundle in production, so a phone needs only one
  URL.

## 3. Monorepo layout

```
wholesale-manager/
├─ apps/
│  ├─ web/          React + TypeScript + Vite + Tailwind (SPA + PWA)
│  ├─ server/       Node.js + Express + TypeScript + Prisma (REST + Socket.IO)
│  └─ desktop/      Tauri shell that opens the same web application
├─ shared/
│  ├─ types/        API contract types (request/response shapes)
│  ├─ validation/   Zod schemas shared by client and server
│  └─ constants/    Roles, navigation model, units, currency defaults
├─ installer/
│  ├─ payload/      The offline installer (install, update, backup, restore,
│  │                uninstall, check) and its shared helpers
│  └─ build/        The builder that assembles the offline bundle
└─ docs/            Architecture, installation, database, network setup
```

### Layering inside `apps/server`

```
routes/       URL -> middleware -> controller
controllers/  HTTP in/out, no business rules
services/     Business logic and Prisma queries
middleware/   Auth, validation, error handling
lib/          Prisma client, JWT, hashing, logger, Socket.IO
config/       Validated environment configuration
```

Business logic never lives in controllers, and controllers never touch Prisma
directly. This keeps each layer testable in isolation.

### Layering inside `apps/web`

```
pages/          Route-level screens
layouts/        App shell (sidebar + top bar + mobile nav)
components/     ui/ (buttons, cards, states), navigation/, dashboard/, data/
contexts/       Auth state
hooks/          Real-time subscription
lib/            API client, formatting, class-name helper
```

## 4. Key technical decisions

### bcryptjs instead of Argon2 or native bcrypt

The requirement allows Argon2 or bcrypt. The native `argon2` and `bcrypt`
npm packages compile C++ code, which means the customer needs Visual Studio
Build Tools on the shop computer, and the native module must match the Node
version. `bcryptjs` is a pure JavaScript implementation of the same bcrypt
algorithm (cost factor 12), installs with zero toolchain requirements, and
runs identically on every machine. On a low-end shop PC the hashing cost is
irrelevant because login happens a handful of times per day.

**Decision: `bcryptjs`, cost factor 12.**

### PostgreSQL on the shop computer, bound to localhost

PostgreSQL is a proven, well-supported engine with exact decimal arithmetic
(`DECIMAL(14,2)`) - important because money must never be stored in a float.
Binding it to `127.0.0.1` guarantees the database is unreachable from the LAN,
so phones can only ever talk to the API.

**Decision: local PostgreSQL, `listen_addresses = 'localhost'`.**

### REST + Socket.IO for real-time updates

Financial operations must be strongly consistent, so writes always go through
REST. Socket.IO only carries a lightweight "data changed" signal; the client
then re-fetches the affected endpoint. This keeps a single source of truth for
business rules and avoids implementing the same logic twice.

Polling is enabled as a fallback transport because some shop routers handle
WebSocket upgrades poorly.

### JWT + server-side sessions

A signed JWT identifies the user, and a row in the `Session` table records the
session so it can be revoked immediately. Revocation matters in a shared shop:
if a staff member leaves, the owner can end their session without waiting for
the token to expire.

### Serving the web app from the API in production

The API serves `apps/web/dist` as static files. A phone therefore only needs
one URL and one port, which removes a whole class of misconfiguration on the
shop network.

### PWA over local HTTPS

Service workers only run in a secure context. `http://192.168.x.x` is *not*
secure, so the installation generates a self-signed certificate for the shop
computer's LAN address and installs it on each phone once. The certificate is
created by `installer/payload/lib/Certificate.ps1` and is trusted in the
certificate store of the shop computer.

### Tauri for the desktop build

Tauri produces a small, fast Windows executable that is a native window around
the local server. The window loads the address of the local API
(`http://127.0.0.1:3000` by default, overridable with `WHOLESALE_APP_URL`),
so the session cookie is a first-party cookie of the API origin and the
sign-in behaves exactly like it does in a browser. The desktop app is a client
of the same local API, so there is exactly one place where business logic
runs.

### One-click offline installer

The shop computer installs the application from a folder that contains
everything: Node.js, PostgreSQL, NSSM, the compiled application and the
Windows migration engine of Prisma. `installer/payload/Install.ps1` unpacks
the runtime, creates a private database cluster, registers the two Windows
services, applies the migrations, seeds the owner account, issues the
certificate and configures the firewall - all without touching the network.

The database, the configuration and the backups live in
`C:\ProgramData\WholesaleManager`, outside the application folder, so an
update can replace the application files without ever touching the data.

### One balance rule for every invoice

A sale and a purchase both carry three independent amounts:

- `total` - the value of the goods that were invoiced
- `creditedAmount` - the value of the goods that were taken back (returns)
- `paidAmount` - the money that was actually received or paid

The outstanding amount is always derived from them by the same helper
(`apps/server/src/services/invoice-balance.ts`):

```
balance = total - creditedAmount - paidAmount
```

This matters because a return and a payment both lower the balance. Storing a
single mutable `balance` column and adjusting it ad hoc is what produced
invoices that appeared to be owed more after a return than before it. The
helper is also what derives the payment status, so the badge and the balance
can never disagree.

The amount handed over at the counter is stored as a `Payment` row linked to
the invoice, not only as a number on the invoice. Without that, the customer
ledger had no record of the money that actually arrived.

### Returns are always tied to a document

A sale return must reference the invoice it belongs to, and a purchase return
must reference the purchase bill. The customer or supplier is derived from
that document, and the returned quantity is checked against the quantity that
was invoiced minus what was already returned against the same document. A
return without a document is rejected with `400`, and a return of more goods
than were invoiced is rejected with `409`.

### The web app calls the API on its own origin

`VITE_API_BASE_URL` is empty in the shipped configuration, so every request
goes to the address the browser already loaded the page from. A phone on the
shop Wi-Fi therefore reaches the API without any host configuration. A
hardcoded `localhost` would have pointed every phone at itself.

## 5. Offline behaviour

| Layer                | Behaviour when the server is unreachable                      |
| -------------------- | ------------------------------------------------------------- |
| App shell            | Cached by the service worker, so the PWA opens                |
| Financial data       | **Never cached** - the API is the only source of truth         |
| Connectivity badge   | The top bar shows "Connected" / "Offline"                      |
| Banner               | An orange banner explains that the last loaded data is shown   |
| Mutations            | Blocked with a clear error message until the server returns    |

The service worker explicitly excludes `/api/` from caching
(`NetworkOnly` in `apps/web/vite.config.ts`). Caching financial data in a
phone's browser would risk showing stale balances to staff.

## 6. Security model

- Passwords: bcrypt (cost 12), never logged, never returned by the API.
- Transport: HTTP on the trusted LAN in development; local HTTPS with a
  trusted self-signed certificate in production.
- Authorisation: role based (`OWNER`, `MANAGER`, `CASHIER`, `STOCK_MANAGER`),
  enforced on the server, never only in the UI.
- Input: every request body and query string is parsed with a Zod schema.
- Rate limiting: 300 requests/minute generally, 20 login attempts per 15
  minutes per IP.
- Secrets: environment variables only; `.env` is git-ignored.
- Errors: a single JSON shape (`{ error: { code, message, details } }`).
  Stack traces are only included in development.

## 7. Multi-customer readiness

The core application is customer agnostic. Adding a second shop requires:

1. A second PostgreSQL database.
2. Running the seed with the second shop's details.
3. A second `.env` pointing at that database.

No code changes are needed. If shops ever need to run from one host, the
`Shop` table is already the tenant boundary and every business table can be
scoped by `shopId` in a later migration.

## 8. Deliberately not built

These are the parts of a server deployment that this product does not need,
because every installation is a single shop computer with one Node.js
process beside its own PostgreSQL:

- **Horizontal scaling** - the application runs as one Windows service. There
  is no second instance to keep in step, so no session sharing is needed.
- **Load balancers** - the API listens on one port of one machine, reachable
  over the shop Wi-Fi.
- **Circuit breakers** - there is only one downstream dependency (the local
  PostgreSQL). The queries fail fast and the API answers with a clear error.
- **Redis** - the cache of the shop profile is an in-process cache with a
  time to live, which is enough for a single process and saves the shop an
  extra service to install and to back up.
