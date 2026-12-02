# Deploying the redesign (Phases 0–4)

Pushing to `main` deploys (`.github/workflows/deploy.yml`), so merging *is* the deploy.

## What changes in the database
Migrations `0007`–`0012` are all **additive**: no drops, renames or type changes.

| Migration | Change |
|---|---|
| 0007 | new table `discover_dismissals` |
| 0008 | `applications.description` (nullable) |
| 0009 | enum `coach_tone`; `users.coach_tone` (default `SUPPORTIVE`); `daily_roasts.tone` (nullable) |
| 0010 | new tables `agent_tokens` and `agent_idempotency`; `applications.created_via` / `last_edited_via` and `application_user_status.changed_via` (all nullable) |
| 0011 | `users.digest_email` (default `false`) |
| 0012 | new tables `oauth_clients`, `oauth_codes`, `oauth_refresh_tokens`; `agent_tokens.oauth_client_id` (nullable) |

- Every `ADD COLUMN` is nullable or has a constant default. On Postgres 11+ that is a metadata-only change: instant, no table rewrite, no long lock.
- The **currently deployed code works against the migrated schema** (verified). So you can migrate first and swap the code second, and a code rollback needs no schema rollback.

## Steps (in this order)

Steps 1–5 happen **before** merging. If the new code goes live before step 5, every query that reads `users` or `applications` fails, because the new columns don't exist yet: login and the tracker would be down.

1. **Back up prod** on the server, and confirm the file is readable:
   ```bash
   docker exec jobless-db-prod pg_dump -U "$JOBLESS_DB_USER" -Fc "$JOBLESS_DB_NAME" > pre-redesign.dump
   docker exec -i jobless-db-prod pg_restore --list < pre-redesign.dump | head
   ```
   Keep it off the repo. It holds user data and password hashes (`*.dump` and `prod.sql` are git-ignored).
2. **Take a plain-SQL copy** for the rehearsal and move it to a dev machine:
   ```bash
   docker exec jobless-db-prod pg_dump -U "$JOBLESS_DB_USER" --no-owner "$JOBLESS_DB_NAME" > prod.sql
   ```
3. **Rehearse on the copy:** `scripts/rehearse-migration.sh prod.sql` (local Postgres must be at least prod's major version).
   - Expected: `before: 7`, `after: 13 (expected 13)` and ✅. If "before" isn't 7, stop: prod isn't at the schema this was tested from.
   - Then start the new app against `bloom_prodcopy` and click through Today, Applications, Discover and Settings. Leave `SMTP_*` unset so nothing can email real members.
   - Delete `prod.sql` and drop `bloom_prodcopy` afterwards.
4. **Check the deploy script** (`/storage/pxndey/scripts/deploy-jobless.sh` on the host): does it run migrations, and in what order relative to the container swap? It isn't in this repo. Also set the env vars in the app's `.env.local`:
   - `PUBLIC_APP_URL=https://j2j.pxndey.com` (OAuth metadata and links behind the proxy);
   - `CRON_SECRET` (only for the digest);
   - `OPENROUTER_API_KEY` is optional. Without it the copilot uses the rules engine.
5. **Migrate prod** from a separate checkout of this branch, with prod's `.env.local`: `scripts/migrate-db.sh`.
   - That script also migrates the dev Neon database if `.env.development.local` exists.
   - Check that `select count(*) from drizzle.__drizzle_migrations` returns 13, and that the live site still works on the old code.
6. **Merge to `main`**, which deploys.
7. **Smoke test:** log in, check Today, Applications, Discover and Settings, then `curl -s https://j2j.pxndey.com/.well-known/oauth-authorization-server`.
8. **Digest cron (optional):** add `0 8 * * * … run --rm digest` (needs `cron/digest/.env` with `APP_URL` and `CRON_SECRET`). It is separate from the existing weekly `daily-email` recap, so decide whether you want both.

## Behaviour changes users will notice
- The home page is now **/today** after login.
- The coach tone defaults to **Supportive** for everyone. Existing members stop getting roasts unless they pick "Roast me" in their profile.
- Today's wall messages regenerate once on first load after deploy, because the cached rows have no tone. That costs one LLM call per member, once.
- Sessions stay valid (same JWT format and secret), so nobody is logged out.
- Discover dismissals kept in browser storage move to the server on each person's first Discover visit.

## Rollback
Redeploy the previous image or commit. Don't restore the dump for a code-only problem: that would lose everything written since. The new tables and columns are ignored by the old code, so leave them in place.
