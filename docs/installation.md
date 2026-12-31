# Installation

This guide installs Wholesale Manager on the shop's main Windows computer and
makes it reachable from every phone on the shop Wi-Fi.

The target machine is the one that holds the database and runs the server.

---

## 1. Prerequisites

| Requirement       | Version                    | Notes                                  |
| ----------------- | -------------------------- | -------------------------------------- |
| Windows           | 10 (21H2+) or 11           | 64-bit                                 |
| Node.js           | 20 LTS or newer            | `https://nodejs.org`                   |
| Bun               | 1.1 or newer               | `https://bun.sh` (package manager)     |
| PostgreSQL        | 15 or 16                   | `https://www.postgresql.org/download/windows/` |
| Rust (Tauri only) | 1.77+                      | Only needed to build the desktop app   |
| Visual C++ tools  | 2022 build tools           | Only needed to build the desktop app   |

---

## 2. Get the code

```powershell
git clone <repository-url> C:\WholesaleManager
cd C:\WholesaleManager
bun install
```

---

## 3. Configure the environment

```powershell
copy .env.example .env
```

Then edit `.env` and set at least these values:

```dotenv
NODE_ENV=production
PORT=3000
HOST=0.0.0.0

DATABASE_URL="postgresql://wholesale:YOUR-PASSWORD@127.0.0.1:5432/wholesale_manager?schema=public"

# Generate with:  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
JWT_SECRET="<48 random characters>"

COOKIE_SECURE=true
CORS_ORIGINS=*
```

Notes:

- `HOST=0.0.0.0` makes the server listen on every network interface so phones
  can reach it. The database stays on `127.0.0.1`.
- `COOKIE_SECURE=true` is required once HTTPS is enabled (step 7).
- Never commit `.env`. It is already in `.gitignore`.

---

## 4. Create the database

Install PostgreSQL first. During the installer:

- keep the default superuser name `postgres`,
- set a strong superuser password,
- keep the default port `5432`,
- **unselect "OpenSSL SSL connection method" is fine**, but set the server to
  listen only on localhost (see `docs/database.md`).

Then run:

```powershell
cd installer\windows
.\setup-database.ps1 -DbPassword "YOUR-DB-PASSWORD"
```

The script is idempotent. It creates the `wholesale` role and the
`wholesale_manager` database, applies the Prisma migrations and seeds the shop
profile plus the owner account.

> The script asks for the PostgreSQL **superuser** password interactively, so it
> never ends up in the shell history.

---

## 5. Build the application

```powershell
cd C:\WholesaleManager
bun run build
```

This builds the shared packages, compiles the API to `apps/server/dist` and
builds the web bundle to `apps/web/dist`.

---

## 6. Start the server

### Option A - run it as a Windows service (recommended)

The service starts automatically with Windows, so the shop computer recovers
from a power cut without anyone touching it.

1. Install NSSM: <https://nssm.cc/download>
2. Run an **elevated** PowerShell prompt:

```powershell
cd C:\WholesaleManager\installer\windows
.\install-service.ps1 -AppDirectory "C:\WholesaleManager" -Port 3000
```

3. Verify:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/v1/health
```

### Option B - run it manually (for testing)

```powershell
cd C:\WholesaleManager\apps\server
bun run start
```

---

## 7. Serve the app over local HTTPS

Phones need a trusted HTTPS origin to install the PWA and to work offline.

```powershell
cd C:\WholesaleManager\installer\certificates
.\generate-certificate.ps1 -Hosts localhost,127.0.0.1,192.168.1.10
```

Replace `192.168.1.10` with the shop computer's static LAN address.

Then start the server with HTTPS. Add a small HTTPS entry point or set the
environment variables used by the process:

```powershell
$env:SSL_KEY_PATH  = "C:\WholesaleManager\installer\certificates\wholesale-manager.key"
$env:SSL_CERT_PATH = "C:\WholesaleManager\installer\certificates\wholesale-manager.crt"
```

Install the `.crt` file on each phone (Android: *Install a certificate -> CA
certificate*; iOS: install the profile, then enable it in *Certificate Trust
Settings*). See `docs/network-setup.md`.

---

## 8. Configure the network

1. Reserve a static IP for the shop computer in the Wi-Fi router
   (DHCP reservation).
2. Mark the Windows network profile as **Private**:

```powershell
Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
```

3. Apply the firewall rules:

```powershell
cd C:\WholesaleManager\installer\network
.\configure-firewall.ps1 -Port 3000
```

4. Print the address to share with staff:

```powershell
.\get-lan-address.ps1
```

---

## 9. First sign-in

1. Open `https://192.168.1.10:3000` on the shop computer.
2. Sign in with the seeded account:

```
Email:    admin@muzamilwholesale.local
Password: ChangeMe123!
```

3. **Change the password immediately** (Settings -> account).
4. Create staff accounts with the correct roles.

---

## 10. Install the app on a phone

1. Open the shop URL in the phone's browser.
2. Android Chrome: menu -> *Add to Home screen*.
   iOS Safari: *Share* -> *Add to Home Screen*.
3. Launch from the home screen icon - it opens in standalone mode and works
   offline.

---

## 11. Verify the installation

Run the connectivity check from a phone or another laptop on the same Wi-Fi:

```powershell
cd C:\WholesaleManager\installer\network
.\test-connection.ps1 -ServerAddress 192.168.1.10
```

It confirms:

- the API health endpoint answers,
- the shop configuration is readable,
- **PostgreSQL is NOT reachable from the LAN** (this must fail).

---

## 12. Development commands

| Command                      | Description                                    |
| ---------------------------- | ---------------------------------------------- |
| `bun install`                | Install all workspace dependencies             |
| `bun run dev`                | Run API + web app together with hot reload     |
| `bun run dev:server`         | Run only the API (`apps/server`)               |
| `bun run dev:web`            | Run only the web app (`apps/web`)              |
| `bun run build`              | Build everything for production                |
| `bun run build:shared`       | Build the shared packages only                 |
| `bun run typecheck`          | Type-check every workspace                     |
| `bun run db:generate`        | Regenerate the Prisma client                   |
| `bun run db:migrate`         | Create and apply a new migration (dev)         |
| `bun run db:deploy`          | Apply pending migrations (production)          |
| `bun run db:seed`            | Seed the shop profile and owner account        |
| `bun run db:reset`           | Reset the database and re-apply migrations     |

The web dev server runs on `http://localhost:5173` and proxies `/api` and
`/socket.io` to the API, so no CORS configuration is needed in development.
The proxy target is set with `VITE_API_PROXY_TARGET` in `.env`
(`http://localhost:4000` in this repository, port 3000 in a default
installation) and is only used by the dev server - a production build always
calls the API on its own origin.

---

## 13. Backups

Back up the database nightly:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" `
    -h 127.0.0.1 -U wholesale -d wholesale_manager `
    -Fc -f "D:\Backups\wholesale_manager_$(Get-Date -Format yyyyMMdd).dump"
```

Schedule it with Windows Task Scheduler. Restoring is documented in
`docs/database.md`.
