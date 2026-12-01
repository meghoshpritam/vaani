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

`make dev` starts Next.js, FastAPI, and PostgreSQL. The backend applies Alembic migrations before serving requests and loads the configured faster-whisper model at startup. Open the printed app URL. PostgreSQL data is kept in a named Docker volume. Use `make down` to stop the stack while preserving that data.

The backend exposes `GET /health/live` and `GET /health/ready`, plus transcript CRUD at `/api/transcripts`. The list endpoint issues a signed, HTTP-only browser session cookie; transcript reads and mutations are scoped to that session. The WebSocket endpoint is `/ws/transcribe`. Fetch `/api/transcripts` first to obtain the session cookie, connect the socket, send `{"type":"start","recording_session_id":"<uuid>"}`, stream binary 16 kHz mono signed 16-bit PCM frames, then send `{"type":"stop"}`. Transcript updates contain `confirmed` and replaceable `partial` text. The `saved` message returns the persisted transcript ID and final text.

For the API only, `cd backend && uv run --locked uvicorn app.main:app --reload` runs the service locally after `make setup`; start PostgreSQL with `docker compose up -d db` first. The default `small` model downloads on first start and needs sufficient disk space and memory.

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
