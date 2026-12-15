# Production Release Runbook

This runbook applies to the professional-audit branch and its versioned PostgreSQL migrations. It is a release checklist, not authorization to deploy. Do not run production migrations, change the Telegram webhook, or enable production workers until every mandatory gate is signed off.

## 1. Release prerequisites

- Confirm the exact source branch and commit intended for release.
- Confirm the Render service, its current deployed commit, and its rollback procedure.
- Confirm the production Neon project/database and the staging database are distinct.
- Confirm `BOT_TOKEN`, `DATABASE_URL`, and `ADMIN_TELEGRAM_IDS` are present in the correct Render environment. Never paste secret values into GitHub, issues, chat, or logs.
- Ensure `ADMIN_TELEGRAM_IDS` contains at least one trusted bootstrap super-admin. Bootstrap super-admins are environment-configured and are deliberately not copied into the managed `admins` table by the seed script.
- Confirm the PR checks are green on the exact PR head.

## 2. Database backup and recovery gate

**Mandatory before any production migration.**

1. Inspect Neon backup retention and point-in-time recovery (PITR) settings in the provider dashboard.
2. Create a named pre-release backup/restore point using the provider-supported method.
3. Do **not** clone or restore production data into staging. The staging database must be a separate, empty database/project with separate credentials.
4. Record the backup point metadata and PITR configuration evidence in the release record. Do not record credentials.
5. Explicitly record that a production-data restore rehearsal was intentionally skipped. This leaves restore execution and recovery-time behavior unverified; the release owner must acknowledge that residual risk before production migration.

The repository cannot prove provider backup settings, backup integrity, or successful restoration. An empty staging database is not a substitute for a restore rehearsal.

## 3. Legacy data inventory and seed gate

The seed logic intentionally avoids automatic v2 reference-data backfill when it detects existing data or legacy seed markers. It records `reference_seed_v2_review_required` instead.

Before any manual backfill:

- Export row counts for faculties, departments, teachers, subjects, rooms, clinical bases, calendars, services, books, and other reference tables.
- Compare current database values with the JSON seed source.
- Identify administrator-created, renamed, and intentionally deleted records.
- Prepare a reviewed insert/update plan. Do not bulk-upsert seed JSON over existing production data.
- Record any manual reconciliation as a separate, reviewed change.

## 4. Staging migration rehearsal

Use a separate, empty staging database, not production and not a production-data clone.

1. Create a new, empty Neon project/database manually. Do not branch, clone, restore, import, or connect any production data. Keep its connection string separate from production.
2. Create a dedicated Telegram test bot through BotFather. Never reuse the production bot token; restrict testing to designated test accounts.
3. Validate the staging Blueprint with `render blueprints validate render.staging.yaml` using the Render CLI. Fix any validation errors before creating resources.
4. Create a separate Render Blueprint/service from the repository's `render.staging.yaml` file. It is pinned to `chore/professional-audit`, has auto-deploy disabled, and prompts for its own `BOT_TOKEN`, `DATABASE_URL`, and `ADMIN_TELEGRAM_IDS`. Enter only the dedicated test bot token and the new empty staging database URL in this staging service.
5. Confirm the Render service's generated URL and health check before testing. Do not edit the production service or production environment variables.
6. Run the normal application startup path. It runs versioned migrations before seed checks and before accepting Telegram updates.
7. Verify migration versions `001_initial_schema` through `008_admin_roles` in `schema_migrations`.
8. Verify that a second application instance/startup safely skips already-applied migrations and does not duplicate seed data.
9. Exercise the legacy seed review-marker logic with synthetic test fixtures only; do not import production rows or production backups.
10. Test rollback behavior in staging. Do not assume that reverting application code automatically reverses database migrations; prefer a tested fix-forward plan unless backward compatibility has been proven.
11. Record the scope limitation: this rehearsal validates clean-schema migrations and application behavior, but does not prove compatibility with existing production rows, legacy constraints, or production data volume.

## 5. Queue and worker preflight

Both durable workers start after the Telegram bot API initializes. On startup they resume eligible queued work.

Before production deployment, inspect:

- `broadcast_jobs` and pending `broadcast_recipients`: ensure no unintended or stale mass announcement will resume.
- `support_outbox`: ensure pending student/admin support messages are expected to resume.
- Worker leases and attempts: investigate stale `sending` records and exhausted attempts.
- Administrator recipient roles: ensure only bootstrap super-admins and managed roles with `support.manage` receive support notifications.

Never use a production mass broadcast as a deployment smoke test.

## 6. Staging functional checks

Use test accounts and a dedicated Telegram bot:

- /start and menu navigation.
- Search with ordinary text, HTML-like text, partial database outages, and long result fields.
- Library course pagination, previous/next navigation, safe/oversized URLs.
- Service and directory detail cards with long text.
- Student support message → admin notification → admin reply → student delivery → conversation close.
- Viewer cannot open support inbox, reply, or receive support notifications.
- Moderator/admin/super-admin permissions match the documented permission matrix.
- Admin role grant/revoke and audit log; verify that role downgrades are respected across instances.
- Broadcast creation, retry behavior, cancellation, and worker leadership using a controlled test audience.
- Health endpoint returns 200 only after webhook readiness.
- Render logs show no repeated migration, worker, webhook, or database errors.

## 7. Production rollout

Only after all gates above pass and explicit release approval is recorded:

1. Capture a fresh production backup/restore point.
2. Verify the exact PR head SHA and successful pull-request CI.
3. Deploy the approved commit to the production Render Web Service.
4. The app startup will run migrations and seed checks before it configures the webhook; monitor startup logs closely.
5. Confirm the webhook is configured without dropping pending Telegram updates.
6. Confirm `/health` returns 200.
7. Confirm one worker leader for broadcasts and one for support outbox, with no duplicate leaders.
8. Run a limited internal smoke test with designated test accounts. Do not send a broad announcement.
9. Monitor queue counts, worker errors, database connections, Telegram API failures, and Render health.

## 8. Rollback and incident handling

- Do not blindly reverse SQL migrations. Some schema changes, especially workflow-state key changes and data transformations, may not be safely reversible by running old code.
- If the application fails after a migration, preserve logs and database state; prefer a reviewed fix-forward release.
- Restore from the verified pre-release point only under the incident plan, with explicit authorization and an assessment of writes that occurred after the backup.
- If webhook delivery fails, verify the Render URL, webhook secret derivation, and Telegram webhook status before changing production settings.
- If a worker misbehaves, stop further releases and inspect advisory-lock ownership, leases, and pending rows before manually editing queue state.

## 9. Sign-off record

Record these items before production release:

| Gate | Required evidence | Status |
|---|---|---|
| Backup/PITR | Provider settings + named backup point; restore rehearsal intentionally skipped and risk acknowledged | Pending |
| Production data inventory | Reviewed row counts and legacy seed plan | Pending |
| Staging rehearsal | Migration + functional test report | Pending |
| Queue preflight | Broadcast and support outbox reviewed | Pending |
| Monitoring/rollback | Named operator and rollback/fix-forward plan | Pending |
| Release approval | Explicit owner/operator approval | Pending |

No production release is approved while any mandatory gate remains pending.
