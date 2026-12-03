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

## What the deploy script does
`/storage/pxndey/scripts/deploy-jobless.sh` isn't in this repo. This is its behaviour as reported by the server's maintainer on PR #11, so re-check it if the script changes:

1. `git pull`
2. automatic `pg_dump -Fc` snapshot of prod
3. `npx drizzle-kit migrate` against prod
4. only if that succeeds: `docker compose down && docker compose up -d --build`
5. rebuild `jobless-cron`, send the ntfy notification, restart traefik

So the backup and the migration both happen on merge, before the new code starts. A failed migration aborts before `compose down`, and the old code keeps serving. Expect **a few minutes of downtime** while the image builds after `compose down`.

## Steps (in this order)

**Before merging**

1. **Set the env vars** in the app's `.env.local` on the server:
   - `PUBLIC_APP_URL=https://j2j.pxndey.com` (**required**; reported as not set yet). Without it, OAuth metadata and links are built from the proxy's forwarded headers, and can come out as `http://`.
   - `CRON_SECRET` is only for the digest. While it is unset, `/api/cron/digest` returns 401.
   - `OPENROUTER_API_KEY` is optional. Without it the copilot uses the rules engine.
2. **Rehearse on a copy of prod.** The maintainer considers this optional, since the migrations are additive and the script snapshots first. It is the only check against real data before the deploy.
   ```bash
   docker exec jobless-db-prod pg_dump -U "$JOBLESS_DB_USER" --no-owner "$JOBLESS_DB_NAME" > prod.sql
   ```
   Move the file to a dev machine and run `scripts/rehearse-migration.sh prod.sql` (local Postgres must be at least prod's major version).
   - Expected: `before: 7`, `after: 13 (expected 13)` and ✅. If "before" isn't 7, stop: prod isn't at the schema this was tested from.
   - Then start the new app against `bloom_prodcopy` and click through Today, Applications, Discover and Settings. Leave `SMTP_*` unset so nothing can email real members.
   - Delete `prod.sql` and drop `bloom_prodcopy` afterwards. The file holds user data and password hashes (`*.dump` and `prod.sql` are git-ignored).
3. **Get the PR approved.**

**Deploy**

4. **Merge to `main`**, which runs the script above.
5. **Check the result:**
   - The snapshot exists and is readable: `docker exec -i jobless-db-prod pg_restore --list < <snapshot> | head`.
   - `select count(*) from drizzle.__drizzle_migrations` returns 13.
   - Log in, and check Today, Applications, Discover and Settings.
   - `curl -s https://j2j.pxndey.com/.well-known/oauth-authorization-server` shows `https://j2j.pxndey.com` URLs.
6. **Digest cron (optional, not scheduled for now):** add `0 8 * * * … run --rm digest` (needs `cron/digest/.env` with `APP_URL` and `CRON_SECRET`). It is separate from the existing weekly `daily-email` recap, so decide whether you want both.

### Deploying without the script
If the new code goes live on an unmigrated database, queries on `users` and `applications` fail, and login and the tracker are down. So take a `pg_dump -Fc` backup and confirm it is readable, run `scripts/migrate-db.sh` with prod's `.env.local`, and only then swap the code. That script also migrates the dev Neon database if `.env.development.local` exists.

## Behaviour changes users will notice
- The home page is now **/today** after login.
- The coach tone defaults to **Supportive** for everyone. Existing members stop getting roasts unless they pick "Roast me" in their profile.
- Today's wall messages regenerate once on first load after deploy, because the cached rows have no tone. That costs one LLM call per member, once.
- Sessions stay valid (same JWT format and secret), so nobody is logged out.
- Discover dismissals kept in browser storage move to the server on each person's first Discover visit.

## Rollback
Code only: revert the merge on `main`, which redeploys the old code. Don't restore the dump for a code-only problem: that would lose everything written since. The new tables and columns are ignored by the old code, so leave them in place.
