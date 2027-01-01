# Installation

This guide installs Wholesale Manager on the shop's main Windows computer and
makes it reachable from every phone on the shop Wi-Fi.

The target machine is the one that holds the database and runs the server.

There are two ways to install:

| Method                              | Internet needed | Best for                                   |
| ----------------------------------- | ---------------- | ------------------------------------------ |
| **One-click offline installer**     | No               | A shop computer with no internet connection |
| Installation from the source code   | Yes              | Developers and custom setups               |

The offline installer is the normal way to install the application. It ships
Node.js, PostgreSQL, NSSM and the application itself, so the shop computer
needs nothing but Windows.

---

## 1. What the installer creates

| Location                                     | Contents                                     |
| -------------------------------------------- | -------------------------------------------- |
| `C:\Program Files\WholesaleManager\app`       | The compiled API and the web application     |
| `C:\Program Files\WholesaleManager\runtime`   | Node.js, PostgreSQL and NSSM                 |
| `C:\ProgramData\WholesaleManager\postgres`    | The database cluster (loopback only)         |
| `C:\ProgramData\WholesaleManager\certificates`| The HTTPS certificate and its key            |
| `C:\ProgramData\WholesaleManager\backups`     | The database backups                         |
| `C:\ProgramData\WholesaleManager\logs`        | The service and installer logs               |

Two Windows services are registered:

| Service                    | Runs                                    |
| -------------------------- | --------------------------------------- |
| `WholesaleManagerDB`       | The private PostgreSQL database          |
| `WholesaleManagerServer`   | The API and the web application         |

The database listens on `127.0.0.1` only. It is never reachable from a phone
or from another computer, and a firewall rule blocks the port from the
network as a second line of defence.

---

## 2. Installing from the offline bundle

### 2.1 Build the bundle (on a machine with internet)

```bash
bun install
bun run build
bun run installer:build
```

The result is the folder `dist/installer`. It contains everything the shop
computer needs and it is built once, on any machine with internet access:

```text
dist/installer/
  Install.cmd  Update.cmd  Backup.cmd  Restore.cmd  Uninstall.cmd  Check.cmd
  payload/
    Install.ps1 Update.ps1 Backup.ps1 Restore.ps1 Uninstall.ps1 Check.ps1
    Elevate.ps1
    lib/Common.ps1 lib/Certificate.ps1 lib/Firewall.ps1
    manifest.json
    data/
      node.zip postgresql.zip nssm.zip schema-engine.exe
      app/  (the compiled application and its dependencies)
```

Copy this folder to the shop computer, for example on a USB stick.

### 2.2 Install (on the shop computer)

1. Open the folder and double click **`Install.cmd`**.
2. Windows asks for administrator rights. Accept.
3. The installer unpacks the runtime and the application, creates the local
   database, applies the migrations, creates the owner account, issues the
   HTTPS certificate, configures the firewall and starts the application.
4. At the end the installer prints the address of the application and the
   e-mail address of the owner account.

The installer is **idempotent**. Running it again over an existing
installation keeps the database, the backups, the certificate and every
secret. The password of the owner account is only set on the first run.

### 2.3 Options

`Install.cmd` forwards its arguments to `Install.ps1`:

| Option                | Meaning                                              |
| --------------------- | ---------------------------------------------------- |
| `-Port 3000`          | The port of the API (kept from the old installation) |
| `-AdminEmail ...`     | The e-mail address of the owner account              |
| `-AdminPassword ...`  | The password of the owner account                    |
| `-AdminName ...`      | The name of the owner                                |
| `-ShopName ...`       | The name of the shop                                 |
| `-SkipHttps`          | Plain HTTP instead of HTTPS                          |
| `-SkipFirewall`       | Do not change the firewall rules                     |

Example:

```powershell
.\payload\Install.ps1 -AdminEmail owner@shop.local -AdminPassword 'a-good-password' -ShopName 'Al Madina Traders'
```

---

## 3. Using the application

- **On the shop computer**: double click the *Wholesale Manager* shortcut on
  the desktop. It opens the local address of the application in the default
  browser, where it can be installed as an app.
- **On the phones**: open the address of the shop computer on the shop Wi-Fi
  (see [network-setup.md](network-setup.md)) and add it to the home screen.

---

## 4. Daily operations

All the command files sit next to each other in the folder of the bundle.

| Command            | What it does                                                     |
| ------------------ | ---------------------------------------------------------------- |
| `Backup.cmd`       | Creates a backup of the database and the configuration file      |
| `Restore.cmd`      | Restores a backup (a safety backup is created first)             |
| `Update.cmd`       | Installs a new version of the application, keeping all data      |
| `Uninstall.cmd`    | Removes the application, keeps the data by default               |
| `Check.cmd`        | Checks the health of the installation, changes nothing            |

### Checking the installation

`Check.cmd` asks the API for its health, asks the public shop configuration
over the network address and tests that the database port is **not** reachable
from the network. It needs no administrator rights and changes nothing, so it
can be run at any time when the phones cannot reach the application.

### Backups

A backup is a `pg_dumpall` dump plus a copy of the `.env` file, written to
`C:\ProgramData\WholesaleManager\backups`. The folder is never touched by an
update, and the fourteen newest backups are kept.

The backups are only useful if they are copied off the machine. Copy the
folder to a USB stick or to a network share regularly.

### Updates

`Update.cmd` replaces the application folder and applies the pending
database migrations. The database, the configuration and the backups are
never touched. A backup is created before anything changes, and the previous
version of the application is kept until the new one answers the health
check. If the update fails, the previous version is put back automatically.

### Uninstalling

`Uninstall.cmd` removes the services, the shortcuts, the firewall rules and
the application files. The data folder with the database, the certificate and
the backups is kept, so a reinstall finds the data again. The data is only
deleted when it is asked for explicitly:

```powershell
.\payload\Uninstall.ps1 -RemoveBackups      # only the backups
.\payload\Uninstall.ps1 -RemoveData         # everything, with the certificate
.\payload\Uninstall.ps1 -RemoveServiceAccount
```

---

## 5. Installation from the source code

Use this method when you build the application yourself.

### 5.1 Prerequisites

| Requirement       | Version                    | Notes                                  |
| ----------------- | -------------------------- | -------------------------------------- |
| Windows           | 10 (21H2+) or 11           | 64-bit                                 |
| Node.js           | 20 LTS or newer            | `https://nodejs.org`                   |
| Bun               | 1.1 or newer               | `https://bun.sh` (package manager)     |
| PostgreSQL        | 15 or 16                   | `https://www.postgresql.org/download/windows/` |
| Rust (Tauri only) | 1.77+                      | Only needed to build the desktop app   |
| Visual C++ tools  | 2022 build tools           | Only needed to build the desktop app   |

### 5.2 Get the code

```powershell
git clone <repository-url> C:\WholesaleManager
cd C:\WholesaleManager
bun install
```

### 5.3 Configure the environment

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
- `COOKIE_SECURE=true` is required once HTTPS is enabled.
- Never commit `.env`. It is already in `.gitignore`.

### 5.4 Database and migrations

```powershell
bun run db:generate
bun run db:migrate
bun run db:seed
```

### 5.4.1 Updating an existing installation

When new code comes in, the database has to be brought up to the same version.
The migration is additive, so the data of the shop stays where it is.

```powershell
# 1. Stop the server (the service, or the terminal running `bun run dev`)

# 2. Take a backup of the data first
bun run --cwd apps/server db:backup

# 3. Get the new code
git pull

# 4. Apply the migrations that come with it
bun run db:deploy

# 5. Build and start again
bun run build
bun run dev
```

Notes:

- `db:deploy` only applies migrations that already exist. Never use
  `db:reset` on a shop installation - it drops the database with all the real
  data of the shop.
- If the application is installed with the offline bundle, run the update of
  the bundle instead: it applies the pending migrations with
  `prisma migrate deploy` before it starts the new version.
- The backup of step 2 is written to `backups/` and can be restored with any
  PostgreSQL client.

### 5.5 Build and run

```powershell
bun run build
bun run dev
```

The web application is on `http://localhost:5173`, the API on
`http://localhost:4000`.

### 5.6 HTTPS and the local network

See [network-setup.md](network-setup.md) for the certificate, the firewall and
the address the phones use.

---

## 6. Troubleshooting

| Problem                              | What to do                                                        |
| ------------------------------------ | ----------------------------------------------------------------- |
| The installer stops with an error    | Read `C:\ProgramData\WholesaleManager\logs\installer.log`          |
| The application does not start       | Read `C:\ProgramData\WholesaleManager\logs\server-stderr.log`      |
| The database does not start          | Read `C:\ProgramData\WholesaleManager\logs\postgres-stderr.log`    |
| The phones cannot connect            | The network profile must be "Private", see network-setup.md        |
| The browser warns about the certificate | The certificate is only trusted on the shop computer; install it on the phones |
| `bun run db:deploy` fails            | Check that the `.env` of the repository root exists and has a `DATABASE_URL` |
| "Environment variable not found: DATABASE_URL" | The `.env` is missing or empty. Copy `.env.example` to `.env` in the repository root and set `DATABASE_URL` |
| "Can't reach database server"        | PostgreSQL is not running, or the port in `DATABASE_URL` is wrong   |

---

## 7. Related documents

- [network-setup.md](network-setup.md) - the local network, the certificate
  and the phones
- [database.md](database.md) - the database, the backups and the restore
- [architecture.md](architecture.md) - how the application is put together
