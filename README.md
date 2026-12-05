# Vaani — multilingual speech to text

Vaani is a browser-based Hindi and English speech transcription assignment. It streams microphone audio to a self-hosted `faster-whisper` service, shows live text, saves the recording and transcript, and provides transcript history with edit and delete actions.

## Database

The application uses **SQLite**, a relational database, through SQLAlchemy and Alembic. Docker Compose stores the database in `data/vaani.db` and mounts it into the backend at `/data/vaani.db`. Transcript text, metadata, and captured WAV audio are stored in this database. Backend startup runs pending migrations before FastAPI serves requests.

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

This creates `.env` from `.env.example` if needed and installs locked frontend and backend dependencies. Edit the two login settings in `.env`:

```dotenv
STATIC_USER_ID=reviewer
STATIC_USER_PASSWORD=your-password
```

This assignment login uses one static user ID and password. The password stays in the uncommitted `.env` file and is not stored in SQLite or hashed in a user table. Do not commit `.env` or use this login design as production identity management. Set a long random `SESSION_SECRET`; the API uses it to sign an HTTP-only, SameSite session cookie.

## Development

```sh
make dev
```

Open `http://localhost:3000`, sign in with a configured user ID, allow microphone access, and start speaking. Select an input device from the microphone menu if the level meter reports no signal. Hindi and English can be mixed in one recording. Stop to finalize and save the transcript and audio.

Use `make down` to stop the stack while preserving the SQLite file. `make lint`, `make format-check`, `make typecheck`, `make check`, and `make build` run the repository's static checks and builds.

For running the API directly on the host, `cd backend && uv run --locked uvicorn app.main:app --reload` uses `DATABASE_URL=sqlite:///./vaani.db` from `.env` and creates the database in `backend/`. Compose overrides that URL and persists the database at `data/vaani.db`.

## Architecture

- `frontend/` — Next.js App Router, React, and TypeScript
- `backend/` — FastAPI, signed-cookie authentication, transcript and audio APIs, and the transcription WebSocket
- `backend/app/transcription.py` — self-hosted `faster-whisper` model; live decoding uses beam size 3 and finalization uses beam size 5
- SQLite — transcript text, metadata, and captured 16 kHz mono PCM audio in `data/vaani.db`
- `backend/alembic/` — database migrations
- `compose.yaml` — frontend and API with a persistent SQLite data file
- `compose.prod.yaml` — production Docker services attached to the shared Traefik edge

The frontend signs in through `POST /api/auth/login`; `GET /api/auth/me` checks the current session and `POST /api/auth/logout` clears it. Transcript CRUD and `/ws/transcribe` require the signed-in session. The WebSocket accepts a `start` command with a recording UUID, binary signed 16-bit PCM frames, then a `stop` command. Live updates carry confirmed and replaceable partial text.

Configure `WHISPER_MODEL`, `WHISPER_DEVICE`, `WHISPER_COMPUTE_TYPE`, `WHISPER_LIVE_BEAM_SIZE`, and `WHISPER_FINAL_BEAM_SIZE` in `.env`. The default multilingual `small` model is chosen to keep CPU inference usable for live transcription. Larger models may improve recognition but require more memory and can increase latency. Automatic multilingual recognition can still make mistakes with code-switching, names, and noisy speech; review the transcript before relying on it.

## Production deployment with Traefik

The production stack joins the existing Traefik network; it does not start a second proxy or publish host ports. Before the first deploy:

1. Point the `APP_DOMAIN` DNS record (default `vaani.mepritam.dev`) to the server.
2. Set `APP_DOMAIN`, `SMS_STACK_NETWORK_BASENAME` (default `inf-prod`), `SESSION_SECRET` (at least 32 random characters), `STATIC_USER_ID`, and `STATIC_USER_PASSWORD` in the server's uncommitted `.env` file. The Traefik network must already exist.
3. Run `make deploy` from the deployment checkout. Docker Compose builds and runs the frontend and backend tooling images, and Docker runs the shell/Dockerfile linters. The deployment host needs Docker Compose, GNU Make, and Git; it does not need Node.js, Python, `uv`, `hadolint`, `shellcheck`, or `shfmt` installed.

`make deploy` fast-forward pulls the checked-out branch, runs `make precheck`, then starts the production Compose stack. The precheck covers formatting, frontend/backend lint, type checks, configured tests, shell checks when scripts exist, Dockerfile lint, Compose validation, production image builds, dependency audits, and Python security rules. There are no automated test suites configured yet. If a credential in `.env` contains `$`, write that value as a single-quoted dotenv value (for example, `STATIC_USER_PASSWORD='pa$word'`) so Compose does not try to expand `$CV` or other variable-like text. Traefik routes the site and same-origin API/WebSocket traffic over HTTPS and obtains certificates through its configured `le` resolver. SQLite and downloaded Whisper models persist in Docker volumes. Back up the `app_data` volume regularly. Microphone access requires HTTPS outside localhost.
