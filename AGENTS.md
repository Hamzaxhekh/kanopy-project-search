# Project conventions

- Use npm with the committed package-lock.json and Node.js 22.13+ (22 LTS or 24+).
- App Router routes live in src/app, reusable UI in src/components, shared configuration in src/config, and backend code in src/server.
- Keep business logic out of route handlers. Introduce domain-specific service/repository modules when requirements exist; do not invent example business entities.
- Use @/* imports for src/*. Keep files below 1,000 lines and reuse shared utilities.
- Theme colors and fonts live in src/app/globals.css. Store public assets centrally in public/assets; do not inline SVGs in components.
- TypeORM uses better-sqlite3 in the Node.js runtime only. App code must obtain its connection through src/server/database/connection.ts, which prevents client imports and shares initialization across requests and development reloads.
- Use EntitySchema with explicit column types for new entities to avoid relying on decorator metadata in the Next.js compiler. Register entities in src/server/database/entities/index.ts and migration classes in src/server/database/migrations/index.ts.
- synchronize and migrationsRun must stay false. Create migrations with npm run db:migration:create -- src/server/database/migrations/Name, register the exported class, review SQL, then run npm run db:migrate. npm run db:status checks for pending migrations. Never run destructive migrations without confirmation.
- DATABASE_PATH defaults to ./data/app.sqlite. Optional .env.local configuration and CLI commands use Next.js environment loading. Never commit database files or environment secrets.
- SQLite requires writable persistent local disk; do not deploy this database setup to ephemeral serverless storage. Back up live databases using SQLite-aware backup tooling, not a raw copy of only the main database while WAL is active.
- Use structured server logging with safe event names/context only. Do not log secrets, SQL parameters, request bodies, or raw database errors. API errors must not expose internal details.
- Verify with npm run format:check, npm run lint, npm run typecheck, npm test, and npm run build. Tests use isolated SQLite databases and need no external services. Runtime invitation/recovery delivery requires SMTP configuration and the worker.
- ESLint 9.39.5 is intentionally pinned for compatibility with eslint-config-next's React/import/accessibility plugins. It is upstream-deprecated; do not upgrade to ESLint 10 until those plugins declare compatible peer dependencies.
- Do not commit or push unless requested.

## Platform operation

- First setup: npm ci, npm run db:migrate, npm run db:seed, npm run sources:import, then npm run admin:bootstrap. The bootstrap command prompts for email/name and a hidden password (12+ characters), refuses an existing Super Admin, and creates no default credentials. Automation can supply BOOTSTRAP_PASSWORD through a secure process environment with --email and --name arguments. Never put passwords in command arguments. For an explicitly requested local setup, --save-credentials can save the supplied password in a uniquely named data/super-admin-credentials-*.json file with owner-only (0600) permissions; this option is rejected in production. Do not print or commit these files, and remove them after transferring credentials to a password manager.
- The default database has fictional demo notices only. Three statically imported fixtures in fixtures/government-sources have deliberately different formats; source adapters are allowlisted, not arbitrary user-provided file paths. Reserved example.invalid domains are intentional non-working mock source/document links. Country ZZ denotes demonstration data, not a supported live jurisdiction.
- Configure optional .env.local using .env.example. APP_URL must be the exact browser origin (including the development port); production requires HTTPS. DELIVERY_SECRET must be 32+ random characters and is used by iron-session to protect email-outbox payloads. Keep it stable until outstanding emails are delivered. Generate it locally using an established secure random generator; never commit it.
- SMTP_HOST, SMTP_PORT (587 or 465), SMTP_FROM, and optionally SMTP_USER/SMTP_PASSWORD configure delivery. SMTP requires TLS. Emails are not sent in request handlers. Run npm run worker:once for one scheduled-import/email/cleanup cycle, or npm run worker as a separately supervised long-running process. Without SMTP, emails remain queued; no invitation links or tokens are exposed in the UI or logs. Invitation/recovery links carry secrets in URL fragments, not query parameters.
- There is no public signup route. Roles are super_admin/admin/user. Only Super Admin can invite/manage accounts, configure source schedules, publish relevance policies, and view audit events. Admin can import, assign workflow, review classifications, and reassign source relationships. Users can browse, bookmark, and write/edit their own notes. Every mutation service reloads and authorizes its actor. Deactivation, password reset, and role changes revoke sessions as applicable; the final active Super Admin is protected transactionally.
- Use src/server/database/queries.ts write() for multi-statement writes. It serializes same-process SQLite transactions and uses BEGIN IMMEDIATE across processes. Do not nest write() calls or do network I/O/password hashing inside those transactions. TypeORM EntitySchema repositories cover core records; parameterized TypeORM query helpers handle ingestion/history and FTS joins.
- Keep government source content/version snapshots separate from opportunity display projections and internal workflow. Do not silently overwrite conflicting source values. Full, complete, error-free snapshots alone can mark listings missing, never cancelled. Missing and unrelated listings remain stored. Imports are idempotent; source leases prevent concurrent same-source imports. Manual classification decisions survive amendments and policy publication unless explicitly returned to automatic rules.
- Search uses SQLite FTS5, installed by the platform migration. Do not enable synchronize to manage FTS or history tables. Budget filtering requires a currency and uses that currency's minor-unit precision; no currency conversion is performed. Dates are normalized to UTC while original date strings/timezone are retained.
- Main routes: /login, /opportunities, /opportunities/[id], /bookmarks, /sources, /sources/runs/[id], /reviews, /administration/users, /administration/settings, /administration/audit. All company pages and actions enforce sessions. /api/health is database/schema readiness; /api/health/live is liveness only.
- Backups: npm run db:backup -- ./data/backups/unique-name.sqlite uses SQLite VACUUM INTO, includes committed WAL content, applies owner-only permissions, and refuses to overwrite an existing file. Copy backups off-host securely and define retention operationally. Restoration requires stopping writers and explicit operator approval before replacing a database. The automated backup test verifies reopening and integrity.
- Runtime verification must use an isolated database and temporary test-only accounts, never seed default credentials into the main database. Ignored data/browser-verification-*.sqlite files may be used for browser checks. No live scraper, automatic bid submission, external document download, or AI scoring is implemented.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
