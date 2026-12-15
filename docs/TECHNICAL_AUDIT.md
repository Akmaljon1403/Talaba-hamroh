# Talaba Hamroh — Technical Audit

**Repository:** `Akmaljon1403/Talaba-hamroh`  
**Audit branch:** `chore/professional-audit`  
**Base branch:** `main`  
**Scope:** Static review of the repository source and deployment configuration. No production database, Render dashboard, Telegram bot token, or live service was accessed.

## Executive summary

The project already has several sound foundations: Node.js ES modules, grammY, PostgreSQL parameterized queries, a webhook mode for Render, a health endpoint, graceful shutdown handling, and focused tests for webhook behavior and admin-edit validation.

The most important improvement areas are durable user workflows, reliable outbound message delivery, migration discipline, configuration validation, and automated quality gates. These should be addressed incrementally, with backwards-compatible database changes and tests before deployment.

## Findings and recommendations

### P0 — Protect production data and deployment continuity

1. **No verified backup/restore evidence in repository.** The source uses Neon PostgreSQL, but code cannot prove that provider backups, point-in-time recovery, retention, or a tested restore procedure are enabled. Before destructive schema work, verify provider settings and create a recoverable backup/snapshot. Record a restore runbook without storing credentials.
2. **No production environment inspection.** Render environment variables, service events/logs, Neon connection settings, webhook state, and actual deployed commit were not available in this static audit. Verify these before changing deployment configuration.
3. **Database migration evolution needs a disciplined versioned model.** `schema_migrations` exists and the initial schema is transactional, but support tables/indexes are also created directly in every migration run without their own version records. Move each schema change into ordered, immutable migration files, protect concurrent startup migration execution with a PostgreSQL advisory lock, and keep migrations additive/backwards-compatible where possible.

### P1 — Reliability and correctness

4. **Ephemeral conversation states.** Support, feedback, administrator input (broadcast, add-book, add-teacher), and administrator data-edit field state are now stored in PostgreSQL with a 24-hour expiry. Workflow scopes are independently addressable per user, and input prompts clear conflicting modes. The reviewed text-entry workflows no longer depend on process-local `Map`/`Set` state.
5. **Support delivery.** Student messages and administrator replies are now inserted into the conversation history together with durable outbox deliveries in one PostgreSQL transaction. A worker retries transient Telegram failures and resumes after restarts. The narrow crash window after Telegram accepts a message but before the outbox marks it sent can still produce a duplicate; exactly-once delivery is not claimed. Conversation-close notifications also use the durable outbox.
6. **Admin notification delivery.** Support notifications and conversation-close notifications now use the durable outbox with bounded retries, per-recipient status, and fallback administrator recipients when an assigned administrator cannot receive a notification.
7. **Search failures can look like empty results.** The search handler catches each database search failure and substitutes an empty array. A database outage can therefore be presented as “no results” rather than a service error. Track failed search branches, distinguish “no match” from “search unavailable”, and log a correlation identifier.
8. **Fire-and-forget persistence calls.** Search analytics and some section analytics are started without awaiting completion. This may be acceptable for best-effort telemetry, but it should be explicit, monitored, and isolated from user-visible success claims.
9. **Announcement audience field was not enforced by the active-announcement query.** This has since been remediated on the audit branch: active announcements are filtered to `target_audience = 'all'` plus the explicitly requested audience, and both audience values and result limits are validated.
10. **Broadcast reliability.** The synchronous request-flow sender has been replaced by a PostgreSQL-backed queue with per-recipient status, retry/backoff, restart recovery, rate limiting, and a single-worker advisory lock. Job cancellation has since been implemented on the audit branch; progress alerts and long-term operational metrics remain future enhancements.
11. **Seed initialization can skip partially populated reference data.** The seed routine marks the initial seed complete if any selected reference table contains data. A partially populated database can therefore be treated as fully initialized. Replace the global existence heuristic with explicit seed versions and idempotent per-record/per-table insertion that does not overwrite administrator edits.
12. **Admin configuration silently drops malformed IDs.** `ADMIN_TELEGRAM_IDS` is parsed with `Number` and invalid values are filtered out. Validate the entire value at startup and fail clearly on malformed or duplicate IDs. Keep the environment-configured bootstrap administrator until a role migration is designed and tested.

### P2 — Maintainability, security hardening, and operations

13. **Authorization model is incomplete.** An `admins` table has a `role` field, but the reviewed middleware derives `ctx.isAdmin` from environment IDs. Define explicit permissions and enforce them inside every sensitive handler/service, not only in menu visibility. Bootstrap a super-admin securely and migrate existing admins without locking anyone out.
14. **URL validation should be scheme-aware.** Initial finding: HTML escaping alone does not make a URL safe. This has since been remediated on the audit branch by validating HTTP(S) URLs, rejecting embedded credentials, and escaping all dynamic Telegram HTML content in the affected book/service views.
15. **Documentation is stale.** README described a Render Background Worker/long polling deployment and Node 18+, while `render.yaml` defines a Render Web Service and `src/index.js` uses webhook mode when `PORT` is present. This has been remediated: documentation now describes the Web Service/webhook architecture and the runtime is pinned to maintained Node.js 24 LTS.
16. **CI workflows overlap.** Initial finding: two GitHub Actions workflows ran the same test command on similar events. This has been remediated on the audit branch with one Node.js 24 LTS workflow using `npm ci`, production dependency audit, repository-wide JavaScript syntax checks, and the automated test suite.
17. **Test coverage is narrow relative to application scope.** Existing tests cover webhook behavior, input sanitization, normalization/formatting, and admin edit validation. Add tests for authorization boundaries, search database failures, migration idempotency/concurrency, support message persistence/delivery, broadcast retry/resume, and seed behavior.
18. **Runtime observability can improve.** Use structured logs with request/update correlation IDs, safe error classification, and metrics for webhook failures, database latency, Telegram 429 responses, queue depth, and failed deliveries. Never log bot tokens, full user message contents, or unnecessary personal data.
19. **Dependency hygiene.** Verify the lockfile is committed and used by CI/Render. Review the installed `@grammyjs/conversations` dependency for actual usage before deciding whether it is unnecessary; do not remove it solely based on a partial source scan.

## Positive controls already observed

- Render uses a Web Service with `/health` health checks.
- Webhook requests validate Telegram's secret-token header and malformed JSON.
- Production startup initializes grammY before processing webhook updates.
- Shutdown closes the HTTP server and PostgreSQL pool.
- Most inspected SQL uses parameterized values.
- Admin-edit dynamic table/field selection is based on an explicit allowlist and has dedicated validation tests.
- Support messages are length-limited and HTML-escaped before Telegram HTML output.

## Recommended implementation sequence

1. **Baseline and safeguards:** confirm branch/base state, lockfile/CI, current test baseline, production backup/restore readiness, and runtime/deployment facts.
2. **Configuration and docs:** strict environment validation, deployment documentation, deterministic CI.
3. **Database foundation:** migration registry/locking, additive migration conventions, seed repair strategy, constraints/index review.
4. **Durable workflows:** persist support/feedback/admin input states; add transactional outbox for support messages and admin notifications.
5. **Search correctness and URL validation:** distinguish database failures from no results; validate outbound links.
6. **Broadcast and announcements:** persistent queue, audience filtering, rate limiting, retry/resume, audit history.
7. **Admin permissions and audit trail:** role/permission model with safe bootstrap and comprehensive authorization tests.
8. **Observability and performance:** structured logs, operational metrics, query/index tuning.
9. **Release validation:** full regression tests, staging/deploy rehearsal, production rollout, post-deploy monitoring, rollback plan.

## Deployment and data safety gates

Do not run destructive migrations, delete or rewrite production data, rotate credentials, change Telegram webhook ownership, or modify the live Render service until the relevant production state and rollback path have been verified. Prefer additive schema migrations and staged rollouts.

## Audit limitations

This report is based on repository files retrieved during the audit. It does not certify the live deployment, Neon backup configuration, Render service state, actual environment-variable values, production data quality, or Telegram delivery behavior. Those require authorized runtime/provider inspection.


## Remediation progress

The following hardening changes have been implemented on the audit branch:

- Strict parsing and startup validation for administrator Telegram IDs, including malformed, duplicate, non-positive, and unsafe integer values.
- Strict validation of the configured HTTP port range.
- Search now distinguishes a complete database/search outage from a genuine empty result and reports partial search degradation honestly.
- Search result URLs are restricted to valid HTTP(S) links without embedded credentials.
- Dynamic search-result text fields are escaped before inclusion in Telegram HTML output.
- PostgreSQL advisory transaction locking serializes concurrent startup migrations across overlapping Render instances.
- Duplicate GitHub Actions workflows were consolidated into one lockfile-based Node.js CI workflow.
- Render installs dependencies with `npm ci`.
- Added focused tests for configuration parsing, search result aggregation, and URL validation.

**Verification:** GitHub Actions run for commit `b1e11238e5e3b2c3bd07daecda39e7d15d11c105` completed successfully. This verifies the repository's automated test suite on that commit; it does not replace production database or Render verification.

Broadcast cancellation, expanded audit coverage, and URL/HTML hardening have since been implemented on the audit branch. Remaining release blockers are production backup/restore verification, legacy data inventory, staging rehearsal, and operational monitoring.


### Additional database hardening completed

- Startup migrations now use a transaction-scoped PostgreSQL advisory lock, apply ordered migration versions, and include a versioned support-conversation migration.
- Migration execution is injectable for isolated tests; tests cover ordering, skip behavior, advisory-lock use, rollback, and connection release.
- Seed initialization uses its own advisory lock to prevent overlapping Render instances from inserting duplicate reference data.
- Seed conflicts no longer overwrite existing faculty, department, or student-service values.
- **Legacy seed safety:** older installations may have a global seed marker that was also set for partially populated databases. Automatically rerunning seed data could recreate records intentionally renamed or deleted by administrators. For that reason, the new seed flow does not automatically backfill legacy databases with existing data or legacy markers; it marks them for manual review instead. A production data inventory is required before any legacy backfill.

The migration and seed changes are additive and do not run against the production database during this repository audit.


### Durable support input state

- Added migration `003_durable_workflow_states` and a PostgreSQL-backed `user_workflow_states` table. Each Telegram user has one active JSONB workflow state with an expiry; the default lifetime is 24 hours and the maximum accepted lifetime is seven days.
- Support student-input and administrator-reply modes now use the persistent state repository instead of a process-local Map. These modes can be restored after a Render restart while the state remains valid.
- Support reply handling rechecks administrator authorization when the message is processed, not only when the reply button is first selected.
- Closing a support conversation clears its related persisted support workflow states.
- Migration tests now cover the third migration and its ordering. CI is being checked against the final support-state changes.

This improves workflow continuity but does **not** yet make Telegram delivery exactly-once. Support outbound delivery ordering/outbox and durable broadcast jobs remain separate follow-up work.


### Durable broadcast queue

- Added migration `004_durable_broadcast_jobs` with `broadcast_jobs` and `broadcast_recipients`. A broadcast and its recipient snapshot are created in one PostgreSQL transaction together with the corresponding announcement record.
- Administrator input modes (broadcast composition, adding a book, and adding a teacher) are persisted in the workflow-state table, so a bot restart no longer discards these prompts.
- Broadcast delivery runs through a PostgreSQL-backed worker. Each recipient has an independent state, attempt count, retry timestamp, lease timestamp, and last error. The queue resumes pending and expired in-progress work after process restarts.
- Recipient claiming uses row-level locking with `FOR UPDATE SKIP LOCKED`; a PostgreSQL advisory session lock elects one worker leader across overlapping Render instances. A waiting instance retries leadership acquisition, so a zero-downtime deploy does not permanently disable the worker.
- Delivery is rate-limited to approximately 20 messages per second. Telegram 429 responses honor `retry_after`; network and 5xx failures use bounded exponential backoff; permanent recipient errors are recorded without stopping the entire broadcast.
- Added an administrator view for the latest five broadcast jobs, including delivered and failed counts. Empty-recipient jobs complete immediately.
- Added unit tests for Telegram error classification and retry-delay behavior, plus migration-order coverage for migration 004.

**Delivery semantics:** this is a durable *at-least-once* queue, not exactly-once delivery. If Telegram accepts a message but the process stops before PostgreSQL records the success, that recipient may receive a duplicate when the lease expires and the item is retried. The Telegram send API does not provide a general idempotency key to eliminate this narrow failure window.

**Operational limitation:** the queue is processed by the existing web service to avoid adding a paid Render worker. Its throughput is intentionally conservative. A very large broadcast can take time, and the status screen should be used to monitor completion. No production migration or live broadcast was executed during this work.


Workflow states now use a composite `(user_id, scope)` key. This prevents a student support conversation and an administrator broadcast draft from overwriting each other when the same Telegram account participates in both roles. Migration `005_scoped_workflow_states` upgrades existing rows by deriving the scope from their stored JSON state.


### Latest automated verification

- GitHub Actions run `48632004857` on commit `9b2010b6958ce0a3e089cdd61f39480271169c46` completed successfully.
- Repository-wide `node --check` passed for JavaScript files under `src/` and `tests/`.
- `npm test`: **54 passed, 0 failed**.
- Dependency installation via `npm ci` completed and the audit reported zero vulnerabilities for the installed dependency tree in this CI run.

This verification covers syntax and automated tests only. PostgreSQL migration execution against a real Neon database, Telegram delivery under production conditions, and Render deployment have not been performed.


### Transactional support message outbox

- Added migration `006_support_outbox` for durable per-recipient support deliveries, retry metadata, worker leases, and optional fallback administrator IDs.
- Student messages and administrator replies are now written to `support_messages` and queued in `support_outbox` within the same PostgreSQL transaction. Telegram delivery occurs only after the transaction commits.
- The support outbox worker uses its own PostgreSQL advisory session lock, row-level `SKIP LOCKED` claiming, a two-minute lease, five bounded attempts, rate-limit-aware exponential backoff, and graceful shutdown.
- If a conversation is assigned to one administrator and that administrator permanently cannot receive the message, the worker atomically queues fallback notifications for the other configured administrators.
- Message delivery uses plain text for variable content to avoid HTML-escaping expansion exceeding Telegram's message-size limit. The interactive support keyboard is stored as JSONB and restored by the worker.
- Added tests for transactional message/outbox insertion, rollback on delivery-queue failure, and input validation.

The outbox is at-least-once: a crash after Telegram accepts a message but before the database records success can result in a duplicate after lease recovery. The worker does not claim exactly-once delivery. Conversation-close notifications are also queued durably; they do not create a separate support-message transcript row.


Feedback composition now uses the durable `feedback` workflow scope rather than a process-local `Set`. Starting a support or administrator input flow replaces the conflicting active input mode, while the database keeps each scope independently addressable. The feedback state also expires after 24 hours.


Administrator data-edit field selection now uses the durable `admin_edit` workflow scope. The edit target (entity, record ID, and field key) survives a restart; successful save, cancellation, or navigation clears the state. Entering another text-entry mode clears the conflicting workflow state.


### Broadcast cancellation and latest CI verification

- Administrator broadcast status now exposes a cancellation action for queued and running jobs.
- Cancellation runs in a PostgreSQL transaction: the job is marked cancelled and all recipients that are still pending are marked cancelled. A delivery already in progress cannot be recalled from Telegram; it is allowed to finish or fail, and its final delivery count is recorded without reopening the cancelled job.
- New recipient claims only select queued/running jobs, so a cancelled job cannot continue dispatching its remaining pending recipients.
- The status screen reports the cancelled-recipient count. Completed jobs cannot be cancelled again.
- Added isolated transaction tests for successful cancellation, missing/completed jobs, identifier validation, and rollback behavior.

**Latest verification:** GitHub Actions run [49327751776](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49327751776) on commit `52a7b1699af623bd33ad0848c79d0682ff942427` completed successfully. JavaScript syntax checks passed and the automated suite reported **57 passed, 0 failed**.

The earlier statements that broadcast cancellation remains outstanding are superseded by this section. No Render deployment, production Neon migration, or live Telegram broadcast was performed.


### Administrator audit trail (branch implementation)

- Added versioned migration `007_admin_audit_logs` for an append-only event table with actor, action, target, allowlisted metadata, and time indexes.
- Broadcast creation and cancellation write their audit event in the same PostgreSQL transaction as the business operation. If the audit insert fails, the broadcast operation rolls back instead of silently proceeding without a record.
- The event writer validates actor IDs, action names, target identifiers, and metadata. It deliberately rejects message bodies and arbitrary metadata keys to avoid storing student content or unnecessary personal data.
- Audit coverage has since expanded to administrator role changes, content edits and additions, feedback review, unanswered-query resolution, support replies, and conversation closure. A super-admin-only audit history screen is available on this branch; see the later audit coverage and UI sections.
- The migration is registered as version `007_admin_audit_logs`; it has not been run against production Neon.


### Role-based administrator authorization (first increment)

- Added a closed permission matrix for `super_admin`, `admin`, `moderator`, and `viewer`.
- Environment-configured `ADMIN_TELEGRAM_IDS` remain immutable bootstrap super-admins, preserving current access.
- Other administrators are resolved from the existing `admins` table. Unknown roles fail closed. Role lookups are cached for 30 seconds to avoid a database round trip on every Telegram update; revocation therefore takes effect within the cache window.
- Admin menus are filtered by permission, and sensitive handler paths recheck permissions server-side. Support replies and content editing also recheck permission when the text is submitted.
- Added migration `008_admin_roles` to constrain newly written role values to `admin`, `moderator`, or `viewer`; super-admin status can only come from the environment bootstrap list.
- A super-admin-only Telegram workflow now grants, updates, lists, and revokes database-managed roles. Grant/revoke and audit records are transactional; bootstrap super-admins remain protected. No current bootstrap admin loses access.


### Super-admin role management workflow

- Added a super-admin-only Telegram panel to list database-managed administrators, grant/update `admin`, `moderator`, or `viewer` roles, and revoke database-managed access.
- Grant/revoke operations and their audit events are committed in one transaction. A failed audit insert rolls back the permission change.
- Environment bootstrap super-admin IDs cannot be downgraded or revoked through this panel.
- Database-managed administrators are included in support notification routing. Role cache is invalidated immediately after grant/revoke and otherwise refreshes every 30 seconds.
- The role-management panel does not expose credentials or store message contents in audit metadata.


### Administrator audit log viewer

- Added a super-admin-only audit history screen showing recent broadcast and administrator-role changes.
- The viewer displays actor ID, action, target ID, role, recipient count, and timestamp only; it does not expose message bodies or support conversation content.
- Query limits are clamped to 1–50 records and the view is restricted to the `admin.manage` permission.


### Latest administrator security verification

- Added super-admin-only role management and a bounded audit-history screen.
- Role grants and revocations are transactional with audit records; revoked administrators are removed from active support assignments.
- Active database-managed administrators are included in support notification routing. The role cache refreshes every 30 seconds and is invalidated after role changes; lookup failures fail closed with a short retry cooldown.
- GitHub Actions run `49333494630` on commit `71e55ba33be406781d382acf2f788ce7aedae6b9` completed successfully: JavaScript syntax checks passed and **68 tests passed, 0 failed**.

The role-management interface and migration `008_admin_roles` exist only on the audit branch. They are not active in production until the branch is reviewed, merged, deployed, and the additive migration is applied through the approved release process. No production database or Render service was changed during this audit.


### Expanded administrator audit coverage

The audit trail now records the following administrator operations:

- Broadcast creation and cancellation.
- Administrator role grants, role changes, and revocations.
- Content record field updates, recording the entity and field name but never the old/new field values.
- Electronic book and teacher creation, recording a short title/name only.
- Student feedback marked as reviewed.
- Unanswered search requests marked as resolved.
- Administrator replies in support conversations and support conversation closures.

For operations that change database state, the audit event is inserted in the same PostgreSQL transaction as the business write. If the audit insert fails, the operation rolls back. Support replies are audited alongside the support transcript and outbox enqueue, not after Telegram delivery; the audit therefore records the administrator action and durable queueing, not a claim that Telegram delivered the message.

The audit metadata remains allowlisted and bounded. It does not store message bodies, student feedback text, support transcripts, or edited field values. The super-admin audit screen now displays safe title/entity/field metadata where applicable.

**Latest verification:** GitHub Actions run [49337481451](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49337481451) completed successfully on commit `4b226be960cba39e03ddeee9b63f31d14d1b003d`. Repository JavaScript syntax checks passed and **76 tests passed, 0 failed**. The run also completed `npm ci` and reported zero dependency vulnerabilities.

No production migration, Render deployment, or live database change has been performed.


### Support recipient consistency fix

The student support flow now resolves its recipient list through the shared active-administrator resolver. This includes both environment bootstrap administrators and database-managed administrators; previously, a separate environment-only guard could incorrectly block support when only database-managed administrators were configured. The active list is fetched once and reused for delivery construction.

### Audit log rendering correction

- Fixed escaped newline sequences in the administrator audit screen. Previously, the Telegram message could display literal `\n` text instead of line breaks; the view now renders readable separate lines and event blocks.
- Verified on commit `66d8f4e52b024701ed75a680d71386cca42eeca5`: GitHub Actions run [49463721904](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49463721904) completed successfully. JavaScript syntax checks passed and `npm test` reported **76 passed, 0 failed**.

No production deployment or database migration was performed.

### Telegram HTML and outbound-link hardening

- Added a dedicated audit-log formatter that escapes dynamic values and adds complete entries only; long logs no longer cut through Telegram HTML tags. If older events do not fit, the screen reports how many were omitted.
- Escaped administrator-managed service titles and instructions before rendering Telegram HTML.
- Escaped book titles and author names in both book cards and course lists.
- Stored book and service URLs are now parsed and restricted to HTTP(S), with embedded URL credentials rejected, before they are rendered as Telegram links. Unsafe or malformed legacy links are omitted from clickable output.
- The admin editor validates `file_url`, `source_url`, and `map_link` values before saving. The book query layer independently validates new book URLs and restricts course values to 1–6.
- Added regression tests for HTML injection, unsafe URL schemes, embedded credentials, safe URL normalization, audit-log message boundaries, and book input validation.

**Verification:** GitHub Actions run [49464349117](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49464349117) for commit `9b808540da2dc8363aeb1c5c60ba3c0f37eadeab` completed successfully. JavaScript syntax checks passed; `npm test` reported **86 passed, 0 failed**.

These changes are limited to the audit branch. No production deployment or database migration was performed.

### Fresh-install administrator seed correction

- Removed the legacy seed step that copied environment bootstrap super-admin IDs into the database using the unsupported `superadmin` role value.
- Bootstrap super-admins are now resolved exclusively from `ADMIN_TELEGRAM_IDS`; they are not duplicated into the database-managed `admins` table. This preserves the trust boundary and avoids violating migration `008_admin_roles` on a fresh installation.
- Added a regression guard so the seed script cannot silently reintroduce this invalid role write.

**Verification:** GitHub Actions run [49464469243](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49464469243) for commit `e1fdc379b577b27a031fb009e8475ae88f7039a3` completed successfully. JavaScript syntax checks passed; `npm test` reported **88 passed, 0 failed**.

The correction is branch-only. It has not been run against production Neon.

### Continuous dependency security check

- Added an explicit `npm audit --omit=dev --audit-level=high` step to the single Node.js CI workflow.
- The workflow now fails if production dependencies contain a high- or critical-severity advisory.
- GitHub Actions run [49464588538](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49464588538) on commit `7b19547bbff951fd467a275796d0a9e03aca54a0` completed successfully: dependency audit found **0 vulnerabilities**, syntax checks passed, and **88 tests passed with 0 failures**.

### Library pagination and Telegram message-size protection

- Course-based electronic-library listings now use six-item pages, stable title/ID ordering, a bounded SQL `LIMIT/OFFSET` query, and previous/next navigation.
- Requested page numbers are clamped to the available range, and course IDs are validated before querying.
- Long book titles/authors and service content are safely bounded after HTML escaping, preventing large catalog rows or escaped ampersands/markup from exceeding Telegram's message limit.
- Long service content displays an explicit notice when the remaining text is omitted; unsafe or oversized catalog URLs are not rendered as clickable links.
- Added tests for pagination boundaries, stable ordering, invalid courses, escaped output length, and Telegram message-size limits.

**Verification:** GitHub Actions run [49464909129](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49464909129) for commit `692cbe3f58806b8407750dc8eb21134620db9e20` completed successfully. The CI dependency audit, JavaScript syntax checks, and all **94 tests** passed; **0 vulnerabilities** were reported by the production dependency audit.

### Support and broadcast worker failure-path hardening

- Support conversation detail views now bound escaped profile fields and message excerpts before building Telegram HTML. The handler no longer slices the completed HTML string, so it cannot cut through a tag or escaped entity.
- Added a bounded support-text escaping helper and regression coverage for entity-safe truncation.
- Fixed a broadcast worker error path that referenced an undefined error-message helper. Telegram delivery failures now use a shared, bounded error formatter.
- Added dependency injection seams for the broadcast worker's pool, queue operations, and sleep function so the actual worker retry path can be tested without a live Telegram bot or database.
- Added an integration-style worker test that simulates a Telegram 429 response and verifies the retry delay/error are persisted and the advisory-lock connection is released.

**Verification:** GitHub Actions run [49465242062](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49465242062) for commit `edbe4cebae75e0137078fd85a1917429d94ee39e` completed successfully. Production dependency audit found **0 vulnerabilities**; JavaScript syntax checks passed; **97 tests passed, 0 failed**.

### Administrator role privacy boundary

- Support-notification recipients are now selected from current database roles, not the 30-second authorization cache. Only bootstrap super-admins and managed roles with `support.manage` receive private student support notifications; `viewer` is excluded.
- Positive cached managed-admin roles are revalidated against PostgreSQL on every update from that administrator. A downgrade or revocation performed on another Render instance therefore fails closed on the next update rather than remaining authorized for the full cache TTL. Newly granted roles may still take up to the cache TTL to appear on another instance.
- Added regression tests proving viewers are excluded, administrators/moderators remain eligible, and bootstrap recipients are deduplicated.

**Verification:** GitHub Actions run [49465453344](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49465453344) for commit `41580fb6672f1d8ecd55e65cd1eb22c1a048edcb` completed successfully: production dependency audit found **0 vulnerabilities**, syntax checks passed, and **99 tests passed, 0 failed**.

### Administrator screen message-size safeguards

- Added a reusable bounded Telegram-HTML escaping helper.
- Administrator statistics, unanswered search queries, feedback names/messages, and editable-record previews now cap escaped dynamic text before composing messages. This prevents a few unusually long database values from exceeding Telegram's 4,096-character message limit.
- Regression coverage continues to pass with the bounded formatter and URL checks.

**Verification:** GitHub Actions run [49465785840](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49465785840) completed successfully on commit `711cd8fb4238654e456bbf9e69e4fc31ed25a458`: **100 tests passed, 0 failed**, JavaScript syntax checks passed, and the production dependency audit found **0 vulnerabilities**.

### Announcement audience isolation

- Fixed `getActiveAnnouncements` so a request for one audience returns only global announcements plus those addressed to that audience; it no longer returns every active announcement regardless of `target_audience`.
- Audience values are constrained to a safe slug format, and result limits are clamped to 1–50.
- Added tests for audience filtering, invalid audience fallback, and limit bounds.

### Final Telegram content-size and audience checks

- Managed administrator lists are capped to a readable first page with a remainder count; names and role labels are escaped and bounded.
- Book detail cards now bound title, author, subject, source, and link output after escaping, so pathological catalog values cannot exceed Telegram's message-size limit.
- Active-announcement audience filtering and input bounds are covered by dedicated tests.

**Verification:** GitHub Actions run [49465996514](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49465996514) for commit `b47500d361e1456a2885170e288298a1aacc63f5` completed successfully. It reported **103 passed, 0 failed**, JavaScript syntax checks passed, and **0 production dependency vulnerabilities**.

### Search and directory message-size controls

- Search results now bound escaped text for every category, limit visible results per category, and cap outbound book links so a multi-category response remains comfortably below Telegram's message-size limit.
- Department, clinical-base, and teacher detail cards now bound dynamic fields and list sizes. Omitted subjects/rooms are explicitly counted instead of allowing oversized messages.
- External HTTP(S) links are normalized and capped at 1,000 characters; new book records independently enforce the same upper bound.
- Added pathological-input regression tests for department, clinical-base, and teacher cards.

**Verification:** GitHub Actions run [49466370164](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49466370164) for commit `34d790b5d026155408320b694129ee80b598220f` completed successfully: **106 passed, 0 failed**, JavaScript syntax checks passed, and the production dependency audit found **0 vulnerabilities**.

### Release-candidate checkpoint

- Current branch: `chore/professional-audit`; `main` remains unchanged.
- Latest verified code commit: `594ceaa97311f5227cfc1bcce062d666a5af9379`.
- Latest CI run: [49466481887](https://github.com/Akmaljon1403/Talaba-hamroh/actions/runs/49466481887) — **106 tests passed, 0 failed**, all JavaScript syntax checks passed, and **0 production dependency vulnerabilities**.
- No Render deployment, Telegram webhook update, or production Neon migration has been performed.

**Release is not yet authorized or production-ready.** Before merge/deploy, the owner/operator must verify Neon backup/PITR settings and a tested restore, inventory existing production reference data for the legacy seed safeguard, rehearse migrations against a staging copy, and agree on monitoring and rollback. The audit branch deliberately does not perform these provider-level or destructive steps.

### Production release runbook

- Added `docs/RELEASE_RUNBOOK.md` with mandatory Neon backup/PITR and restore verification, production data inventory, staging migration rehearsal, queue preflight, staging functional checks, production rollout, monitoring, and rollback/fix-forward guidance.
- The runbook explicitly notes that application startup runs migrations before the webhook becomes ready and that both durable workers resume eligible queued work. This makes pending broadcasts and support outbox deliveries part of the required deployment preflight.
- The runbook is a checklist only; no provider-level configuration or production data was inspected or changed.
