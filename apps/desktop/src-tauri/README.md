# Tauri

This directory contains the Rust sources for the Windows desktop shell.

The desktop application is a thin wrapper: it loads the same React bundle that
the browser and the installed PWA use, and talks to the Express API running on
the same machine (`http://127.0.0.1:3000` by default).

## Prerequisites (Windows)

1. Rust toolchain - `https://rustup.rs`
2. Microsoft C++ Build Tools (Desktop development with C++)
3. WebView2 runtime (already present on Windows 10 21H2 and Windows 11)
4. Node.js 20+ and Bun (for building the web bundle)

## Build

```bash
# From the repository root
bun install
bun run build:shared
bun run --cwd apps/web build

# Then build the desktop binary
bun run --cwd apps/desktop build
```

The installers (`NSIS` and `MSI`) are written to
`apps/desktop/src-tauri/target/release/bundle/`.

## Development

```bash
bun run --cwd apps/desktop dev
```

This starts the Vite dev server and opens the desktop window pointed at it.

## Configuration

| Variable              | Purpose                                       | Default                 |
| --------------------- | --------------------------------------------- | ----------------------- |
| `WHOLESALE_API_URL`  | API base URL used by the desktop shell         | `http://127.0.0.1:3000` |
| `WHOLESALE_SERVER_HOST` | Host advertised to other devices on the LAN  | `127.0.0.1`             |

See `docs/installation.md` for the full production setup on the shop computer.
