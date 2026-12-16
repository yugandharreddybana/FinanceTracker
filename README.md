# 💰 FinanceTracker

A full-stack personal finance management application with AI-powered insights, budget tracking, investment monitoring, and smart transaction processing.

## Architecture

One TypeScript process serves the React SPA and the `/api` routes. PostgreSQL 16 is the only database. Money is `NUMERIC` in Postgres and decimal strings in JSON, calculated with `decimal.js`.

```
Browser ── /  and /api/* ──▶ Node 22 (Express + Vite in dev)
                                  │
                                  ▼
                            PostgreSQL 16 + Prisma
```

## Tech Stack

| Layer | Technology |
|---|---|
| App | React 19, TypeScript, Vite, Tailwind CSS |
| Server | Node.js 22, Express, Prisma |
| Database | PostgreSQL 16 with pgvector |
| Money | `decimal.js`, `NUMERIC(18,4)` |
| AI | NVIDIA NIM — `meta/llama-3.3-70b-instruct` |
| Auth | JWT access and refresh cookies, double-submit CSRF |

## Getting Started

### Prerequisites
- Node.js 22
- Docker (for local PostgreSQL 16) or an existing `DATABASE_URL`

### 1. Bootstrap

```bash
git clone https://github.com/yugandharreddybana/FinanceTracker
cd FinanceTracker
npm run setup
npm run dev
```

The app listens on http://localhost:3000.

### 2. Environment Variables

`npm run setup` copies `.env.example` to `.env` and generates the JWT and CSRF secrets when `.env` is missing. Fill in the remaining values:

```bash
cp .env.example .env
```

**Never commit `.env`, `.env.local`, or backups.** After `npm install`, a Git `pre-commit` hook is installed (`scripts/secrets-git-guard.mjs`) that blocks accidental `git add -f .env*` (excluding `.env.example`). Re-install anytime with `npm run git-hooks:install`.

**CI:** [`.github/workflows/secrets.yml`](.github/workflows/secrets.yml) runs **Gitleaks** + **TruffleHog** on every PR/push to `main` and weekly on a schedule. **[Dependabot](.github/dependabot.yml)** opens weekly update PRs for root npm and GitHub Actions.

**Locally:** Install the [Gitleaks CLI](https://github.com/gitleaks/gitleaks#installing), then run `npm run secrets:scan`.

Run `npm run env:lint` to ensure `.env.example` files do not duplicate keys (duplicate `KEY=` lines make the **last** value win and hide rotation bugs, e.g. two `NVIDIA_API_KEY` assignments).

**Org settings:** In GitHub, enable **Secret scanning** + **Push protection**, and branch protection requiring the **Security — Secret scanning** workflow to pass ([`SECURITY.md`](SECURITY.md) checklist).

Required variables:
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CSRF_SECRET` — `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- `KEY_ENCRYPTION_SECRET` — 32-byte hex, different per environment
- `DATABASE_URL` — PostgreSQL 16
- `NVIDIA_API_KEY` — optional, [build.nvidia.com](https://build.nvidia.com)

### 3. Run Locally

```bash
npm run dev
```

App and API: http://localhost:3000

## Deployment

Deploy as a **single Node 22 process** (Express + static `dist/`) with PostgreSQL 16. This repository does **not** use Vercel.

### Railway

1. Create a Railway project from this repository and add PostgreSQL 16
2. Set `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CSRF_SECRET`, and `KEY_ENCRYPTION_SECRET`
3. Start command is `npx prisma migrate deploy && npm start` (port `$PORT`, bound to `0.0.0.0`) — see `railway.json`

### Docker

```bash
docker compose up -d   # PostgreSQL 16 + pgvector
docker build -t finance-tracker .
docker run --env-file .env -p 3000:3000 finance-tracker
```

## AI Features

All AI is powered by **NVIDIA NIM** (`meta/llama-3.3-70b-instruct`):

- **Smart transaction input** — type naturally: "spent ₹500 at Swiggy"
- **Auto-categorization** — AI categorizes transactions automatically
- **Yugi Oracle chat** — conversational AI with access to your real financial data via tool calling
- **Financial insights** — 4 personalized insights from your spending patterns
- **Forecasting** — net worth projections at 5, 10, 20 years
- **Tax suggestions** — actionable tax optimization advice
- **File/statement analysis** — parse bank statements and bills

Get your free NVIDIA API key at [build.nvidia.com](https://build.nvidia.com) → API Key.

## Environment Variables Reference

See [`.env.example`](.env.example) for the full list with descriptions.
