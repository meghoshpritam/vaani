.PHONY: setup dev down deploy lint format format-check typecheck check build

setup:
	@test -f .env || cp .env.example .env
	cd frontend && npm ci
	cd backend && uv sync --locked

dev:
	@echo "App: http://localhost:3000"
	docker compose up --build

down:
	docker compose down

# Run from the deployment checkout, with its production .env and Traefik network configured.
deploy:
	git pull --ff-only
	docker compose -f compose.prod.yaml up -d --build --remove-orphans

lint:
	cd frontend && npm run lint
	cd backend && uv run --locked ruff check .

format:
	cd frontend && npm run format
	cd backend && uv run --locked ruff format .

format-check:
	cd frontend && npm run format:check
	cd backend && uv run --locked ruff format --check .

typecheck:
	cd frontend && npm run typecheck
	cd backend && uv run --locked pyright

check:
	cd frontend && npm run check
	cd frontend && npm run typecheck
	cd backend && uv run --locked ruff check .
	cd backend && uv run --locked ruff format --check .
	cd backend && uv run --locked pyright

build:
	cd frontend && npm run build
	docker compose build backend
	docker compose build frontend
