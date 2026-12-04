# Vaani — multilingual speech to text

Vaani is a browser-based Hindi and English speech transcription assignment. It streams microphone audio to a self-hosted `faster-whisper` service, shows live text, saves the recording and transcript, and provides transcript history with edit and delete actions.

## Database

The application uses **PostgreSQL** through SQLAlchemy and Alembic. Docker Compose starts the `db` service and stores its data in the persistent `postgres_data` volume. Transcript text and captured WAV audio are stored in PostgreSQL. Backend startup runs pending migrations before FastAPI serves requests.

Static login credentials are read from `.env`; they are not stored in the database. The application derives a stable per-user owner ID from each configured user ID so a user's transcript history remains associated with that account after signing out and back in.

## Prerequisites

- Node.js 24.17.0 (`nvm use`)
- Python 3.13.9 and uv 0.6.16 or newer
- Docker Compose v2
- GNU Make (use WSL2 on Windows)

## Setup and login configuration

```sh
make setup
```

This creates `.env` from `.env.example` if needed and installs locked frontend and backend dependencies. Edit `.env` and replace the `STATIC_USERS_JSON` placeholder with the user IDs and passwords you want to allow:

```dotenv
STATIC_USERS_JSON='{"reviewer-1":"your-password","reviewer-2":"another-password"}'
```

The value is a JSON object mapping user IDs to passwords. These are static assignment/demo credentials: passwords are held in the uncommitted `.env` file and are not hashed or managed in a user table. Do not commit `.env` or use this login design as production identity management. Set a long random `SESSION_SECRET`; the API uses it to sign an HTTP-only, SameSite session cookie.

## Development

```sh
make dev
```

Open `http://localhost:3000`, sign in with a configured user ID, allow microphone access, and start speaking. Select an input device from the microphone menu if the level meter reports no signal. Hindi and English can be mixed in one recording. Stop to finalize and save the transcript and audio.

Use `make down` to stop the stack while preserving PostgreSQL data. `make lint`, `make format-check`, `make typecheck`, `make check`, and `make build` run the repository's static checks and builds.

## Architecture

- `frontend/` — Next.js App Router, React, and TypeScript
- `backend/` — FastAPI, signed-cookie authentication, transcript and audio APIs, and the transcription WebSocket
- `backend/app/transcription.py` — self-hosted `faster-whisper` model; live decoding uses beam size 3 and finalization uses beam size 5
- PostgreSQL — transcript text, metadata, and captured 16 kHz mono PCM audio
- `backend/alembic/` — database migrations
- `compose.yaml` — frontend, API, and persistent PostgreSQL development stack
- `Caddyfile` — same-origin HTTPS and WebSocket reverse proxy foundation

The frontend signs in through `POST /api/auth/login`; `GET /api/auth/me` checks the current session and `POST /api/auth/logout` clears it. Transcript CRUD and `/ws/transcribe` require the signed-in session. The WebSocket accepts a `start` command with a recording UUID, binary signed 16-bit PCM frames, then a `stop` command. Live updates carry confirmed and replaceable partial text.

Configure `WHISPER_MODEL`, `WHISPER_DEVICE`, `WHISPER_COMPUTE_TYPE`, `WHISPER_LIVE_BEAM_SIZE`, and `WHISPER_FINAL_BEAM_SIZE` in `.env`. The default multilingual `small` model is chosen to keep CPU inference usable for live transcription. Larger models may improve recognition but require more memory and can increase latency. Automatic multilingual recognition can still make mistakes with code-switching, names, and noisy speech; review the transcript before relying on it.

## Deployment

The Compose stack keeps PostgreSQL data in a named volume. For a cloud VM, configure `APP_DOMAIN`, `ACME_EMAIL`, `SESSION_COOKIE_SECURE=true`, a strong `SESSION_SECRET`, and production credentials in `.env`; expose Caddy's HTTPS ports and keep the database and API private. Microphone access requires HTTPS outside localhost. Verify login, live transcription, audio playback, and transcript ownership from the deployed domain.
