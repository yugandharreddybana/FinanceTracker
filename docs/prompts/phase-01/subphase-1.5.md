# Sub-Phase 1.5 — Consolidated runtime and deployment parity

Read [the Phase 1 master prompt](PHASE_01_MASTER.md) and [the master build plan](../../MASTER_BUILD_PLAN.md). Start after the 1.4 gate is verified. Apply only the missing work for this sub-phase.

## 1. Objective and scope

Verify the active stack end to end, including the shared Express route tree and the root npm install/build path. This gate concerns the runtime transition and adds no business features. Preserve the Express API and retire obsolete deployment wiring only when the repository and route matrix demonstrate that it is unused.

## 2. Repository entry points

Inspect `package.json`, `appServer.ts`, `server/app.ts`, `api/[...path].ts`, `vite.config.ts`, `vercel.json`, `railway.json`, `Dockerfile`, `playwright.config.ts`, `.env.example`, `README.md`, and `CLAUDE.md`.

## 3. Database and migration

No new database schema. Verify deployment migrations run once against the intended PostgreSQL target and API health reflects connectivity. Confirm where `ensureDemoUser` and scheduled jobs run. Avoid duplicate jobs across replicas and verify `appServer.ts` owns long-lived jobs. The Vercel entry point should share API routes without duplicating bootstrap or scheduler processes.

## 4. Deterministic behavior

No new finance rules. Compare route behavior through Express and each configured deployment adapter.

## 5. API and validation

Prefer relative `/api` with same-origin cookies. `VITE_MIDDLEWARE_URL` is an optional Express origin override used by current clients. Keep compatibility unless all consumers and deployment configuration are migrated together. Verify SPA fallback does not serve HTML for a missing API route. Verify actual streaming support per host and document supported topology.

## 6. HITL and AI

No new approval or model behavior.

## 7. Frontend behavior

Test direct navigation and reload for public and protected SPA routes. Ensure client auth, finance, AI, billing and investment requests reach the expected `/api` paths. Keep login and dashboard behavior through local and production builds.

## 8. Required tests

Run local and built-server smoke against disposable PostgreSQL, and validate the Vercel adapter and standalone deployment routing. Verify health, unauthorized access, login, credentialed requests, deep links, and streaming where supported.

## 9. Verification and sign-off

Run `npm run lint`, `npm run build`, `npm test`, and `npm run test:e2e -- e2e/login.spec.ts e2e/dashboard.spec.ts`. Check `npm start` with the compiled SPA and record the route-parity results and remaining deploy-specific checks.

Record obsolete configuration only after checking existing callers. Verify Vercel installs with the root npm lockfile, and smoke-test security headers and SPA/API rewrites. Update inaccurate active runtime and deployment references in the setup docs within this gate. Keep the Node build, environment-key check and secret scanning jobs. Run `npm run docs:pdf` as part of sign-off.
