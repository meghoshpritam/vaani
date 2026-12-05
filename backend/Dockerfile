# Tooling image used by Makefile checks on deployment hosts. Keep lint and type
# check dependencies in this target so the production runtime stays lean.
FROM python:3.13.9-slim AS tooling

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_PROJECT_ENVIRONMENT=/opt/venv
WORKDIR /app

RUN apt-get update \
    && apt-get install --no-install-recommends -y libatomic1=14.2.0-19 \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml uv.lock ./
COPY --from=ghcr.io/astral-sh/uv:0.6.16 /uv /uvx /bin/
RUN uv sync --locked --no-install-project

COPY . .
RUN uv sync --locked

FROM python:3.13.9-slim AS production

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
WORKDIR /app

COPY pyproject.toml uv.lock ./
COPY --from=ghcr.io/astral-sh/uv:0.6.16 /uv /uvx /bin/
RUN uv sync --locked --no-dev --no-install-project

COPY . .
RUN uv sync --locked --no-dev
EXPOSE 8000
CMD ["sh", "-c", "uv run --no-sync alembic upgrade head && uv run --no-sync uvicorn app.main:app --host 0.0.0.0 --port 8000"]
