# Project Schedule

**English** | [简体中文](./README.zh-CN.md)

> A crisp, restrained, AI-ready project schedule & priority-queue To-Do app (Web UI + REST API + OpenAPI 3.1 + Standalone CLI)

[![CI](https://github.com/desonglll/project-schedule/actions/workflows/ci.yml/badge.svg)](https://github.com/desonglll/project-schedule/actions/workflows/ci.yml)
[![Release](https://github.com/desonglll/project-schedule/actions/workflows/release.yml/badge.svg)](https://github.com/desonglll/project-schedule/actions/workflows/release.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-18181b.svg)](./LICENSE)

**Project Schedule** combines automatic deadline sorting with an explicit priority queue for urgent queue-jumping. The React web app, local REST API, and multi-language CLI (`sch`) share a single data contract (`~/.project-schedule/schedule.json`), working both as a standalone web workspace and as a clean tool surface for AI agents.

---

## Features

- **Flexible Deadlines (Date-Only or Exact Timestamp)**: Supports both all-day dates (`YYYY-MM-DD`) and timezone-aware RFC 3339 datetimes. The custom picker suggests context-aware upcoming clock boundaries (quarter-hour / half-hour / whole-hour), relative presets (`+1h`, `+2h`, `+4h`, `EOD`), and all-day shortcuts.
- **Priority Queue (Queue Jumping)**: Unified schedule card with one-click jumping to `#1`, drag-and-drop reordering with live drop-intent indicators, interactive `#rank` controls, and instant restoration to automatic deadline sorting.
- **Status Tracking & Undo**: Single-source-of-truth states (`todo` / `in_progress` / `done`), completion checkbox syncing with previous active status recovery, and undoable destructive actions (`⌘Z` / `Ctrl+Z`).
- **Type-Safe i18n (English Default)**: Ships in **English (`en`)** by default with built-in **Simplified Chinese (`zh-CN`)** and **Japanese (`ja`)**, powered by compile-time typed message catalogs and native `Intl` formatting.
- **4 Minimal Skins × Light / Dark / Auto**: Built-in **Notion**, **Apple**, **GitHub**, and **Google** themes with zero-FOUC hydration and full mobile responsiveness (native-style bottom sheets, safe-area insets, touch drag-and-drop).
- **AI-Ready Interfaces**: Local REST API, OpenAPI 3.1.0 specification (`/openapi.json` & [`openapi.json`](./openapi.json)), and the `sch` CLI (`--json` everywhere, short ID prefixes, relative deadlines `+2h` / `+3d`, and `sch update` self-updater).

---

## Installation

### Option 1: One-Line Installer (macOS / Linux, Recommended)

Downloads the matching binary from GitHub Releases with SHA256 verification (automatically prefers the ~480 KB native Jai binary where available, falling back to the full Bun build):

```bash
curl -fsSL https://raw.githubusercontent.com/desonglll/project-schedule/main/scripts/install.sh | bash

# Or choose a specific flavor explicitly:
# Native ~480 KB Jai CLI:
curl -fsSL https://raw.githubusercontent.com/desonglll/project-schedule/main/scripts/install.sh | bash -s -- --jai
# Full Bun CLI (includes `sch serve` & `sch openapi`):
curl -fsSL https://raw.githubusercontent.com/desonglll/project-schedule/main/scripts/install.sh | bash -s -- --bun
```

Custom install directory or release tag:

```bash
PROJECT_SCHEDULE_INSTALL_DIR=/usr/local/bin \
PROJECT_SCHEDULE_VERSION=v1.0.0 \
  curl -fsSL https://raw.githubusercontent.com/desonglll/project-schedule/main/scripts/install.sh | bash
```

Windows users can download `sch-windows-x64.exe` directly from [GitHub Releases](https://github.com/desonglll/project-schedule/releases/latest).

### Option 2: npm / Bun Global Install

```bash
npm install -g project-schedule
sch list --json
```

### Option 3: Build from Source

Requires Node.js >= 22 (24 recommended) and Bun >= 1.2 (plus Jai compiler if building `cli/jai/`).

```bash
git clone https://github.com/desonglll/project-schedule.git
cd project-schedule
bun install

# Build TypeScript/Bun CLI (dist-cli/sch & dist-cli/sch.mjs)
bun run build:cli

# Or compile the ~480 KB native Jai CLI (requires local Jai compiler)
bun run build:cli:jai

# Symlink into PATH
ln -sf "$(pwd)/dist-cli/sch-jai" /usr/local/bin/sch
```

---

## Running

### 1. Local Development (Web + API)

```bash
# Terminal 1: Start REST API & OpenAPI server (default http://127.0.0.1:3456)
bun run server

# Terminal 2: Start React dev server (default http://localhost:5173, proxies /api & /openapi.json)
bun run dev
```

> Running `bun run dev` alone also works cleanly with `localStorage` persistence.

### 2. Single-Port Production Server & Background Daemon

```bash
bun run build
# Run in foreground:
sch serve --port 3456

# Or run as a background daemon & open Web UI immediately:
sch serve --daemon --open
sch serve status
sch serve logs
sch serve restart
sch serve stop

# Web UI:      http://127.0.0.1:3456/
# API Docs:    http://127.0.0.1:3456/docs
# OpenAPI 3.1: http://127.0.0.1:3456/openapi.json
```

### 3. CLI Usage & AI Agent Workflows

Every command supports `--json`, unique short ID prefixes, and relative deadlines (`+30m`, `+2h`, `+3d`, `+1w`):

```bash
# Version & self-update
sch --version
sch update --check
sch update

# List active schedule (JSON recommended for AI agents)
sch list --filter active --json

# Add tasks (exact relative hours or all-day date)
sch add "Verify payment webhook" --deadline +2h --jump --json
sch add "Prepare sprint review" --deadline 2026-12-12 --json

# Update status, complete, or edit
sch status starter-2 in_progress --json
sch edit starter-2 --deadline +4h --json
sch done starter-2 --json

# Priority queue operations
sch jump starter-3 --json
sch move starter-3 down --json
sch release starter-3 --json

# Summary stats & OpenAPI export
sch stats --json
sch openapi --out openapi.json

# Point CLI at a running HTTP server
sch list --api http://127.0.0.1:3456 --json
```

---

## REST API Overview

Full machine-readable specification: [`openapi.json`](./openapi.json) or `GET /openapi.json`.

| Method   | Path                            | Description                                                       |
| -------- | ------------------------------- | ----------------------------------------------------------------- |
| `GET`    | `/health`                       | Health check                                                      |
| `GET`    | `/openapi.json`                 | OpenAPI 3.1.0 specification                                       |
| `GET`    | `/docs`                         | Built-in API reference page                                       |
| `GET`    | `/api/v1/stats`                 | Schedule summary counts                                           |
| `GET`    | `/api/v1/tasks`                 | Sorted task list (`filter`, `status`, `queued`, `q`)              |
| `POST`   | `/api/v1/tasks`                 | Create task (`deadline` accepts ISO date/datetime or `+2h`/`+3d`) |
| `GET`    | `/api/v1/tasks/:id`             | Get task by ID or unique prefix                                   |
| `PATCH`  | `/api/v1/tasks/:id`             | Update `title`, `deadline`, or `status`                           |
| `DELETE` | `/api/v1/tasks/:id`             | Delete task                                                       |
| `POST`   | `/api/v1/tasks/:id/status`      | Set status (`todo` \| `in_progress` \| `done`)                    |
| `POST`   | `/api/v1/tasks/:id/toggle`      | Toggle completion checkbox                                        |
| `POST`   | `/api/v1/tasks/:id/jump`        | Jump task into priority queue (`position` defaults to `0`)        |
| `POST`   | `/api/v1/tasks/:id/release`     | Release back to automatic deadline sorting                        |
| `POST`   | `/api/v1/tasks/:id/move`        | Move queued task (`delta: -1 \| 1`)                               |
| `POST`   | `/api/v1/tasks/clear-completed` | Remove all completed tasks                                        |

---

## Data Storage & Sync Standard

Project Schedule uses a single canonical file as the source of truth across the Web UI, REST API, and all `sch` CLI implementations:

| Surface                     | Storage Location                                                                                 | Scope / Notes                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| **Standard File (CLI/API)** | `~/.project-schedule/schedule.json` (`%USERPROFILE%\.project-schedule\schedule.json` on Windows) | Atomic JSON writes (`version: 1`). Shared across `sch`, `bun run server`, and `sch serve`.                        |
| **Web UI (with server)**    | Syncs automatically with the standard file via `/api/v1/tasks`                                   | Click the storage pill in the header to inspect/copy the exact file path.                                         |
| **Web UI (frontend-only)**  | Browser `localStorage` (`project-schedule:state:v1`)                                             | Isolated per origin (`http://localhost:5173` vs `http://127.0.0.1:3456`). Automatically migrated when API starts. |

**Path precedence** (identical across TypeScript & Jai CLIs):

1. `--data <path>` CLI flag
2. `SCHEDULE_DATA_FILE` environment variable
3. User-configured path in `~/.project-schedule/config.json` (via `sch path set <path>` or the Web UI storage popover)
4. Default standard path: `~/.project-schedule/schedule.json`

**Inspect, configure & safeguard**:

- Run `sch path` (or `sch path --json`) anytime to inspect the active path, resolution source, and task count without modifying disk.
- Run `sch path set ~/Documents/schedule.json` (or `sch path reset`) — or click the storage pill in the Web UI to pick a local JSON file or configure a custom path directly.
- Connecting a browser with local tasks to a freshly initialized server **migrates your local tasks to the file** instead of overwriting them with sample tasks.
- Existing files with invalid JSON are never silently overwritten with sample tasks.

---

## Environment Variables

| Variable             | Default                             | Purpose                                 |
| -------------------- | ----------------------------------- | --------------------------------------- |
| `PORT`               | `3456`                              | Local API server port                   |
| `HOST`               | `127.0.0.1`                         | Local API server bind host              |
| `SCHEDULE_DATA_FILE` | `~/.project-schedule/schedule.json` | Shared JSON data file for CLI & API     |
| `SCHEDULE_API_URL`   | `http://127.0.0.1:3456`             | Remote API URL for CLI & Vite dev proxy |

---

## Architecture & Multi-Language CLI Extensibility

- **Frontend Stack**: React 19, TypeScript 5.9 (strict), Vite 7, Tailwind CSS v4, Zustand 5, Zod 4, `@dnd-kit`, Biome 2, Vitest 4.
- **Layered Layout**:

```text
spec/                # Cross-language CLI contract (JSON Schema, spec & conformance.mjs)
cli/
├── jai/             # Standalone native Jai CLI (~480 KB, zero runtime dependency)
└── README.md        # Guide for adding future native CLIs (e.g. cli/rust)
src/
├── domain/          # Pure TypeScript domain rules (zero framework dependencies)
├── i18n/            # Compile-time typed message catalogs (en / zh-CN / ja) + Intl helpers
├── storage/         # Versioned localStorage persistence & JSON import/export
├── api/             # Frontend API sync adapter
├── store/           # Zustand stores (tasks, appearance, locale)
├── styles/          # Tailwind v4 @theme tokens & 4 light/dark theme palettes
├── components/      # Modular responsive React components
├── server/          # Zero-framework HTTP REST API, atomic file store & OpenAPI 3.1
└── cli/             # TypeScript CLI (includes `serve` & `openapi`)
```

---

## Development & Releases

```bash
npm run verify              # Typecheck + Biome lint + Vitest + Vite build
npm run format              # Auto-format with Biome
bun run build:cli           # Build Bun/Node CLI bundles
bun run build:cli:jai       # Build ~480 KB native Jai CLI
bun run test:conformance    # Run cross-language CLI conformance suite
```

Tagging a release triggers [`.github/workflows/release.yml`](./.github/workflows/release.yml) to publish cross-platform binaries, `openapi.json`, web assets, and `checksums.txt`:

```bash
git tag v1.1.0
git push origin main --tags

# Optional: compile & attach the native ~480 KB Jai binary from macOS/Linux
bun run release:jai -- v1.1.0
```

---

## License

[MIT](./LICENSE) © 2026 desonglll
