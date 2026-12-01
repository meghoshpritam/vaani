# Real-time multilingual speech to text

Initial repository scaffold for the Procucev AI hiring assignment. The planned application uses a Next.js frontend, FastAPI backend, PostgreSQL persistence, and self-hosted faster-whisper transcription.

## Prerequisites

- Node.js 24.17.0 (`nvm use`)
- Python 3.13.9 and uv 0.6.16 or newer
- Docker Compose v2
- GNU Make (use WSL2 on Windows)

## Setup

```sh
make setup
```

This creates `.env` from `.env.example` when needed and installs the locked frontend and backend dependencies.

## Development

```sh
make dev
```

The development stack will be wired to the frontend and API as those application layers are implemented. PostgreSQL data is kept in a named Docker volume. Use `make down` to stop the stack while preserving that data.

## Project layout

- `frontend/` — Next.js App Router and TypeScript application
- `backend/` — FastAPI service, Python dependencies, and container definition
- `compose.yaml` — local and deployment service foundation
- `Caddyfile` — HTTPS and same-origin reverse proxy routes
- `Makefile` — setup, development, formatting, lint, type, and build commands

## Assignment notes

The implementation plan and supplied assignment are local reference documents and must not be committed. A local Git hook blocks commits that stage either file.

## Status

Scaffolding only. Application routes, transcription flow, database schema, migrations, and deployment settings will be added incrementally.
