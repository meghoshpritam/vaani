.PHONY: setup dev down deploy precheck test shell-check docker-check security-check lint format format-check typecheck check build

# Run frontend tooling in the Compose development image so deployment hosts do
# not need Node.js or npm installed locally.
FRONTEND_RUN = docker compose run --rm --no-deps --build frontend
BACKEND_RUN = docker compose run --rm --no-deps --build backend-tools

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
	$(MAKE) precheck
	docker compose -f compose.prod.yaml up -d --build --remove-orphans

# Run these checks after pulling, so they cover the exact revision being deployed.
precheck: check test shell-check security-check docker-check

test:
	$(FRONTEND_RUN) node -e 'const { scripts = {} } = require("./package.json"); if (!scripts.test) { console.log("No frontend test script configured; skipping frontend tests"); process.exit(0); } const { spawnSync } = require("node:child_process"); const result = spawnSync("npm", ["test"], { stdio: "inherit" }); process.exit(result.status ?? 1);'
	@if find backend -type f -not -path '*/.venv/*' \( -name 'test_*.py' -o -name '*_test.py' \) -print -quit | grep -q .; then \
		$(BACKEND_RUN) uv run --locked --with 'pytest>=8,<9' pytest; \
	else echo "No backend test files found; skipping backend tests"; fi

shell-check:
	@scripts="$$(find . -type f -name '*.sh' -not -path './.git/*' -not -path '*/node_modules/*' -not -path '*/.venv/*' -not -path '*/.next/*')"; \
	if [ -z "$$scripts" ]; then echo "No shell scripts found; skipping shell checks"; \
	else \
		docker run --rm -v "$$PWD:/work" -w /work koalaman/shellcheck:stable $$scripts && \
		docker run --rm -v "$$PWD:/work" -w /work mvdan/sh:latest shfmt -d $$scripts; fi

docker-check:
	docker run --rm -i hadolint/hadolint:latest hadolint - < backend/Dockerfile
	docker run --rm -i hadolint/hadolint:latest hadolint - < frontend/Dockerfile
	docker compose -f compose.yaml config --quiet
	docker compose -f compose.prod.yaml config --quiet
	docker compose -f compose.prod.yaml build

security-check:
	$(FRONTEND_RUN) npm audit --audit-level=high
	$(BACKEND_RUN) uv run --locked ruff check --select S .
	$(BACKEND_RUN) sh -lc 'uv export --locked --no-dev --format requirements-txt | uvx --from pip-audit pip-audit --requirement /dev/stdin --disable-pip'

lint:
	$(FRONTEND_RUN) npm run lint
	$(BACKEND_RUN) uv run --locked ruff check .

format:
	$(FRONTEND_RUN) npm run format
	$(BACKEND_RUN) uv run --locked ruff format .

format-check:
	$(FRONTEND_RUN) npm run format:check
	$(BACKEND_RUN) uv run --locked ruff format --check .

typecheck:
	$(FRONTEND_RUN) npm run typecheck
	$(BACKEND_RUN) uv run --locked pyright

check:
	$(FRONTEND_RUN) npm run check
	$(FRONTEND_RUN) npm run typecheck
	$(BACKEND_RUN) uv run --locked ruff check .
	$(BACKEND_RUN) uv run --locked ruff format --check .
	$(BACKEND_RUN) uv run --locked pyright

build:
	$(FRONTEND_RUN) npm run build
	docker compose build backend
	docker compose build frontend
