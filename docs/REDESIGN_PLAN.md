# J2J (bloom tracker) — UI/UX + Agentic Redesign Plan

Status: draft for review · 2026-11-22 · based on `main` @ 77da054

---

## 1. What exists today

**Stack:** Next.js 14 App Router (but used as a single client page), TypeScript, Tailwind 3 + shadcn/ui (8 primitives), Drizzle + Postgres, JWT auth, MinIO/S3, Postgres LISTEN/NOTIFY → SSE for live refresh, two Node crons (daily email, LeetCode sync). It's self-hosted with Docker and deployed to `j2j.pxndey.com` by a self-hosted GitHub runner.

**Product surface:** 8 top-level tabs: Applications, Insights, LeetCode, Jobs (it also holds Discover), Interview Prep, Resumes, Notes, Community (it also holds the Shame Wall). Profile and Feedback open as dialogs. A marketing landing page is shown to logged-out visitors.

**AI today:** one feature. [`lib/gemini.ts`](../lib/gemini.ts) (misnamed, since it calls OpenRouter → DeepSeek) generates "roasts" for the shame wall and the daily email. Nothing is agent-accessible.

### 1a. UI/UX findings

| # | Finding | Evidence | Impact |
|---|---|---|---|
| U1 | **No routing.** Tab state lives in `useState` in [`app/page.tsx`](../app/page.tsx). There are no URLs per view, back/forward doesn't work, a refresh resets the view, and nothing can be deep-linked (emails can't link to an application). | `const [tab, setTab] = useState("tracker")` | High |
| U2 | **Flat, crowded IA.** 8 emoji-labelled tabs plus 6 topbar buttons. Key features are buried: Discover sits inside Jobs, Forest inside the Profile dialog, Shame Wall inside Community. | `NAV` array, topbar | High |
| U3 | **Three styling systems at once.** 651 lines of "ported verbatim" `globals.css`, **344 inline `style={{}}`** blocks, plus Tailwind/shadcn. There are hard-coded colours (`#5B4B6B`, `#e63946`) next to the tokens. | grep counts | High (blocks every redesign) |
| U4 | **Two icon systems.** The Tabler webfont loads from a CDN (75 uses) while `components.json` declares lucide. | `app/layout.tsx` | Med |
| U5 | **Accessibility gaps.** Only 9 `aria-*` attributes in the whole app. Filter chips are `<span onClick>` (no keyboard). Sortable `<th onClick>` has no button or `aria-sort`. Rows open for editing **only on double-click**. Destructive actions use native `confirm()`. Icon-only buttons on mobile have no accessible name. | `tracker-tab.tsx`, `application-dialog.tsx:223` | High |
| U6 | **The core table doesn't fit mobile.** It has 11 columns, with no card or list fallback. The nav scrolls sideways with the scrollbar hidden. | `tracker-tab.tsx` | High (job seekers live on phones) |
| U7 | **⌘K opens "Add application".** Users expect ⌘K to open a command palette, and the app has no global search. | `page.tsx` keydown | Med |
| U8 | **Monolithic data layer.** [`hooks/use-bloom.ts`](../hooks/use-bloom.ts) is 883 lines and loads everything up front, which blocks the UI behind one spinner. No caching or Suspense. | | Med (perf, maintainability) |
| U9 | **Brand inconsistency.** The repo is "J2J / Jobless To Jobfull", the UI says "bloom tracker 🌿", and the deploy name is "jobless". The landing page uses Fraunces + Instrument Sans, but the app doesn't. | `layout.tsx`, `landing-page.tsx` | Med |
| U10 | **Tone risk.** The roast system prompt asks the model to *"emotionally demolish lazy job seekers and make them feel genuine, burning shame"*. Job seekers are often vulnerable, and there's no opt-out. | `lib/gemini.ts` | High (product/safety) |
| U12 | **Discover is the most-used part of Jobs, but it's hidden.** `/jobs` opens on the Job Board, and Discover sits behind a toggle that resets on every visit. Within Discover: how far people got (OA, Interview…) only shows in a hover tooltip; companies you've applied to vanish entirely, hiding their *other* roles; Dismiss is saved per browser in `localStorage`; shared Job Board posts never appear in Discover. | `jobs-tab.tsx`, `discover-tab.tsx` | High (most-used feature) |
| U11 | **Weak feedback loops.** The app has no "what should I do today" view. Follow-up dates exist in the schema, but nothing surfaces them in the app. Ghosted status is set by hand. | schema `follow_up` | High (core value) |

### 1b. Agent-readiness findings

| # | Finding | Impact |
|---|---|---|
| A1 | **No machine credentials.** The only credential is a 30-day user JWT stored in `localStorage`, and it can't be scoped or revoked. An agent would have to hold the user's full session. | Blocker |
| A2 | **No tool or API contract.** About 35 REST routes with hand-rolled validation. There's no schema (zod/OpenAPI), so nothing can generate tool definitions. | Blocker |
| A3 | **Business logic lives inside route handlers**, so a second entry point (MCP, in-app agent) would duplicate it. | High |
| A4 | **No actor attribution.** `activity_log` and `application_user_status` record *who*, but not *via what* (UI / agent / import). Agent edits would be indistinguishable from the user's own. | High |
| A5 | **No idempotency or dry-run convention.** (Bulk-status has a dry run, which is a good precedent to generalize.) Agents retry, and retries would duplicate applications. | High |
| A6 | **The SSE JWT travels in the query string**, where it leaks into proxy and access logs. | Med (security) |
| A7 | **The in-memory rate limiter** resets on restart and doesn't fit a per-token agent budget. | Med |
| A8 | **The LLM layer is single-purpose** (roasts), with no tool use, no streaming, and no evals. | Med |

---

## 2. Target experience (north star)

> **J2J is your job-search co-pilot. You tell it what happened, it keeps the tracker true, and it tells you what to do next. It works the same from the web app, your phone, Claude, ChatGPT, or any MCP client.**

Three pillars:
1. **Today-first UI.** Open the app and see the next actions: follow-ups due, stale applications, interviews coming up, and new matching jobs on the community board.
2. **Agent-native data.** Every action a user can take is a typed tool with scoped auth, an audit trail, and dry-run support.
3. **Supportive accountability.** Keep the social and streak mechanics, but make the tone a user setting (Hype / Coach / Roast, opt-in), never cruelty by default.

---

## 3. UI/UX redesign

### 3.1 Information architecture (routes, not tabs)

```
/                       Landing (logged out)  → /today (logged in)
/today                  NEW · action queue + streak + "log something" input
/applications           Table ⇄ Board (kanban by status) ⇄ list (mobile)
/applications/[id]      Slide-over detail: timeline, notes, contacts, links, agent suggestions
/discover               PRIMARY · Discover-first feed ("what my community is applying to");
                        shared job-board posts appear inside it as a source, not a separate view.
                        /jobs redirects here
/prep                   Interview prep + LeetCode (one "Practice" area, two sub-tabs)
/resumes                Resumes + reviews
/community              Feed, leaderboard, shame/hype wall, members
/insights               Funnel, Sankey, heatmap, timeline
/settings               Profile, tone, notifications, **Connected agents & API tokens**
```

- Navigation: a **left sidebar on desktop** (5 primary items + settings) and a **bottom tab bar on mobile** (Today, Applications, Discover, Community, More). The topbar drops to logo, community switcher, search/⌘K, and avatar menu (theme, export, feedback, sign out all move into it).
- **⌘K command palette:** jump to any application/page, quick-add, run agent commands ("mark Stripe rejected").
- **Quick add moves to `N`** and a floating "+" on mobile. Paste a job URL to prefill the form (see A-features).

### 3.2 Design system reset
1. **Pick one styling system:** Tailwind + CSS variables. Migrate the 344 inline styles and the bespoke `globals.css` classes into components (`StatCard`, `StatusPill`, `Chip`, `DataTable`, `EmptyState`, `PageHeader`).
2. **Tokens:** keep the pink/sage identity, but define semantic tokens (`--surface`, `--surface-raised`, `--text-muted`, `--status-applied`, …) and a 4/8pt spacing scale. Use the Fraunces display face for headings in the app too, and Instrument Sans for body text. Use one icon set (lucide) and remove the Tabler CDN.
3. **Status colour system:** each of the 10 statuses gets one hue, with matching pill, chart, and kanban column colours that pass WCAG AA in both themes.
4. **Emoji** stay as personality in empty states and celebrations, not in navigation labels.
5. **Missing shadcn primitives to add:** `dropdown-menu`, `command`, `sheet`, `popover`, `tooltip`, `alert-dialog`, `checkbox`, `table`, `skeleton`, `toggle-group`, `badge`.

### 3.3 Key screens
- **Today:** a "Next up" queue (follow-ups due, applications with no update in 14 days → suggest Ghosted, interviews within 72h → link to prep posts for that company), streak and weekly goal, and a natural-language "What happened?" box that the agent turns into tracker updates (with a confirm diff).
- **Applications:**
  - Table: keyboard-navigable, with real `<button>` sort headers and `aria-sort`, a single click opening the slide-over, sticky bulk-action bar (status, share, delete, export), and saved views/filters in the URL.
  - Board: drag between status columns, which writes to status history.
  - Mobile: cards with swipe actions.
- **Application detail (slide-over):** status timeline (from `application_user_status`), notes, recruiter/contact, follow-up date picker, "agent suggestions" (draft follow-up email, prep links, similar roles on the board).
- **Discover (top priority after Applications; see 3.5).**
- **Settings → Connected agents:** create, scope, and revoke tokens; MCP connection instructions (copy-paste for Claude Desktop, Claude.ai custom connector, Cursor, ChatGPT); per-agent activity log.

### 3.5 Discover-first Jobs area

Discover gets used more than the Job Board, so it becomes the destination and the board becomes one of its inputs.

**Information architecture**
- The nav item is renamed **Jobs → Discover**, and it moves to second place (after Applications; after Today once that ships). The route is `/discover`, and `/jobs` redirects there.
- There is **one feed of company cards.** Each card merges two sources:
  1. roles community members applied to (today's Discover);
  2. roles someone shared to the board (today's Job Board), badged *"Shared by Maya"* with their note.
- **Share a job** becomes an action on Discover, a button that opens a small form, not a separate page. A **Shared** filter chip gives anyone who wants the old board view exactly that list.
- Filters live in the URL (`?q=&sort=&has=link&source=shared&show=tracked`), so a view can be bookmarked or linked from the daily email, and it survives refresh.

**Card redesign** (one company per card, roles as rows)
- Show the stage signal on the card instead of in a tooltip: *"2 applied · 1 OA · 1 Interview"*. Each role row gets the furthest stage reached as a `StatusPill`, plus who applied (avatars in user colours).
- **Freshness:** "applied 2d ago", and a **Hot this week** strip at the top for roles with 2+ community applicants in the last 7 days.
- **Primary action: Add to tracker.** It creates a *Want to Apply* entry in one click with an undo toast, and the posting URL comes along. A secondary "Edit first" opens today's prefilled dialog. *Apply ↗* opens the link.
- **Already in your tracker:** instead of hiding those companies, collapse them behind a `show=tracked` toggle. Their other roles stay visible, and the role you applied to is marked *"In your tracker · Interview"*.
- **Dismiss** is stored on the server (new `discover_dismissals` table), so it syncs across devices. It comes with an undo toast, and a "Dismissed (n)" filter lets you restore companies.
- **Empty and zero-result states:** "No new companies — your community hasn't applied anywhere you haven't" plus a **Share a job** CTA. Filtered-to-zero states offer **Clear filters**.
- **Mobile:** single-column cards, sticky filter bar with horizontally scrollable chips, and add/apply buttons at least 44px tall.

**Data / code**
- Move the aggregation out of the client into `lib/core/discover.ts`: company/role grouping, `isSameCompany` fuzzy matching, and stage roll-up. It's exposed as `GET /api/discover`, paginated and filterable. Today it runs over every community application on every render.
- Tables: `discover_dismissals (user_id, company_key, dismissed_at)`. Board posts keep using `jobboard`, but they are read through the same service.
- Reuse the Phase 0 primitives (`Chip`, `StatusPill`, `EmptyState`, `SectionHeader`), and add a `CompanyCard`.

**Agentic hooks**
- MCP tools: `search_discover` (filters as above) and `add_discovered_role_to_tracker`. Discover becomes the main thing agents read from the community.
- **Today** queue item: *"3 new roles from your community since yesterday"*, linking to `/discover?sort=recent`.
- **Daily email v2** leads with Discover highlights (hot roles, new companies), linking to filtered Discover URLs. Board posts are just one input.
- Copilot: *"Why might this fit me?"* on a role, using the user's résumé and application history.

**Success metrics:** share of sessions that open Discover; roles added to the tracker from Discover per week; and time from a community member applying to another member saving the same role.

### 3.4 Quality bar (applies to every PR)
- Visible focus rings, full keyboard access, and focus trapping in dialogs and sheets (Radix gives most of this).
- Skeletons for loads over 1s, no spinners under 100ms, optimistic updates with undo toasts instead of `confirm()` for reversible actions.
- `prefers-reduced-motion` respected. No layout shift on inline edits.
- Layouts from 375px to 1440px with no horizontal page scroll.
- Verb-first button labels and error copy that offers a way to recover.

---

## 4. Agentic redesign

### 4.1 Architecture

```
                ┌──────────── Web UI (React, server actions / fetch) ────────────┐
                │                                                                │
 Claude / ChatGPT / Cursor ──► /api/mcp  (Streamable HTTP MCP server) ──┐        │
 In-app Copilot (Claude) ────► /api/agent (tool-use loop, streaming) ───┤        │
 Crons / background agents ────────────────────────────────────────────┤        │
 Public REST (/api/v1, OpenAPI) ───────────────────────────────────────┤        │
                                                                         ▼        ▼
                                   lib/core/*  ← ONE domain/service layer (zod schemas)
                                   (applications, jobboard, prep, resumes, stats, notes)
                                                                         │
                                         Postgres (+ agent_tokens, audit, idempotency)
```

**Principle:** write each capability once in `lib/core` with a zod input/output schema, then expose it four ways (UI route, REST v1, MCP tool, in-app agent tool). Tool definitions and OpenAPI are generated from the same schemas.

### 4.2 Foundations (do these first)
1. **Service layer extraction:** move logic out of `app/api/**/route.ts` into `lib/core/<domain>.ts`, with zod schemas in `lib/core/schemas.ts`. Routes become thin adapters.
2. **Auth for agents:**
   - `agent_tokens` table: personal access tokens with hashed secret, `scopes` (`applications:read`, `applications:write`, `community:read`, `jobboard:write`, …), `community_id` binding, `last_used_at`, `expires_at`, revoke.
   - **OAuth 2.1 + PKCE with dynamic client registration** so Claude.ai and ChatGPT custom connectors work without users pasting tokens. Phase 2; PATs cover Phase 1.
   - Move browser sessions to an httpOnly cookie, and swap the SSE `?token=` for the cookie or a 60-second one-time ticket (fixes A6).
3. **Attribution:** add `source` (`ui|agent|mcp|import|cron`) and `agent_token_id` to `activity_log` and `application_user_status`. Show an "via Claude" badge in feed and timeline.
4. **Safety rails:**
   - `Idempotency-Key` support on writes.
   - Universal `dry_run` on bulk and destructive tools, so the tool returns a diff for the user to confirm.
   - Per-token rate limits backed by Postgres or Redis (fixes A7).
   - Community data is read-only to agents unless the user grants `community:write`.

### 4.3 MCP server (`/api/mcp`)
Use `@modelcontextprotocol/sdk`, Streamable HTTP transport, stateless, behind the same auth. Proposed tool set (verb_noun, small, composable):

| Tool | Notes |
|---|---|
| `search_applications` | filters: status, company, date range, starred, text; paginated |
| `get_application` | includes status history |
| `create_application` | idempotent; dedupes by company+role (reuse `jobKey`) |
| `update_application` | partial patch; status change writes history |
| `bulk_update_status` | `dry_run` default true |
| `log_event` | free-text "Got a call from Stripe recruiter" → structured update proposal |
| `get_today` | the same queue that powers `/today` |
| `get_stats` | funnel, weekly volume, streak |
| `search_discover` / `add_discovered_role_to_tracker` | Discover feed (community applications + shared posts) |
| `share_job` | posts into the Discover feed with a "Shared by" badge |
| `search_interview_prep` / `create_prep_post` | |
| `get_notes` / `append_notes` | |

**Resources:** `j2j://applications/{id}`, `j2j://stats/weekly`. **Prompts:** "weekly review", "prep me for {company}", "triage my inbox for recruiter replies" (pairs with the user's own Gmail MCP). Optionally ship it as an **MCP App** (interactive UI cards inside Claude) for the application list and funnel.

### 4.4 In-app Copilot
- A panel opened from ⌘K or `/today`. It's a server-side tool-use loop on the Claude API (stream to the client, same `lib/core` tools, user-session scoped).
- Write actions render as **confirmable diff cards** ("Move Stripe → Interview, set follow-up Dec 2? [Apply] [Edit]").
- Capabilities:
  - Natural-language logging.
  - Paste a job URL → fetch, extract company/role/location/salary, prefill (server-side fetch with `lib/safe-url.ts` SSRF guard).
  - Draft follow-up and thank-you emails.
  - Summarize community prep posts for a company.
  - Weekly review.
- Model choice: the latest Sonnet-class model for the copilot, and a Haiku-class model for extraction/classification and roasts. Keep OpenRouter as an optional provider behind a small `lib/llm/` interface, and rename `lib/gemini.ts`.

### 4.5 Background agents (cron → agents)
- **Follow-up nudger:** daily, creates Today items and optionally emails them.
- **Ghost detector:** suggests Ghosted after N days of silence, never auto-applies.
- **Daily email v2:** personalized next actions plus Discover highlights (hot roles, new companies) as deep links into `/discover`. Tone follows the user's setting.
- **Job-link enricher:** backfills missing role category and location on new applications.

### 4.6 Evals & observability
- A small eval set for extraction (URL → fields), NL-logging → correct tool calls, and tone compliance (no cruelty when tone ≠ Roast).
- Log every agent tool call (token, tool, args hash, result, latency) to the existing JSONL logger, plus an "Agent activity" view in Settings.

---

## 5. Roadmap

| Phase | Scope | Exit criteria |
|---|---|---|
| **0 · Foundations** (1–2 wk) | Routes per view (U1), design tokens + component primitives, lucide only, `lib/core` + zod for applications, cookie auth + SSE ticket | Every view deep-linkable; no new inline styles; applications logic has a single home |
| **1a · Discover-first** (1–2 wk) | `/discover` as the Jobs destination (`/jobs` redirects), board merged in as a source, URL filters, stage signals on cards, one-click Add to tracker with undo, server-side dismissals, `lib/core/discover.ts` + `/api/discover` | Discover opens by default; adding a role takes 1 click; dismissals sync across devices |
| **1b · Core UX** (2–3 wk) | Sidebar/bottom nav (Discover second), ⌘K palette, Applications table rebuild + board + mobile cards + slide-over detail, a11y pass, tone setting + roast prompt rewrite | Axe clean on key pages; usable at 375px; ⌘K works |
| **2 · Agent access** (2 wk) | `agent_tokens` + scopes, attribution columns, idempotency/dry-run, **MCP server** with the read tools + safe writes, Settings → Connected agents | Claude Desktop/Code can list, add, and update applications with a PAT; edits show "via agent" |
| **3 · Copilot + Today** (2–3 wk) | `/today` queue, in-app copilot with diff-confirm, URL-to-prefill, follow-up nudger + ghost detector | User can log an update in one sentence; Today shows due items |
| **4 · Reach** (ongoing) | OAuth 2.1 for Claude.ai/ChatGPT connectors, MCP App UI cards, public REST v1 + OpenAPI, browser extension "save this job", evals in CI | Connect from Claude.ai without pasting a token |

### Phase 0 status (branch `feat/phase-0-foundations`)
- ✅ Every view is a route under `app/(app)/` with one shared shell (`app/(app)/layout.tsx`); back/forward, refresh and deep links work.
- ✅ Status and semantic colour tokens in `globals.css` + Tailwind (`surface`, `ink`, `line`, `brand`, `calm`); fixed the missing dark-mode OA pill and raised OA/Waiting/Ghosted text contrast.
- ✅ Primitives: `Icon`, `Chip`, `StatusPill`, `StatCard`, `EmptyState`, `SectionHeader`, `SortHeader`; Applications page migrated (keyboard chips, `aria-sort` headers, labelled icon buttons, actionable empty states).
- ✅ lucide only; Tabler CDN removed.
- ✅ `lib/core/applications.ts` + zod contracts in `lib/core/schemas.ts`; `/api/applications` is a thin adapter. Bulk routes still to migrate.
- ✅ SSE uses a 60s SSE-only ticket (`POST /api/live/ticket`); session JWT no longer goes in URLs.
- ⏳ Deferred to Phase 1: httpOnly cookie sessions, migrating the remaining ~320 inline styles, bulk/other domains into `lib/core`.

### Phase 1a status (Discover-first Jobs)
- ✅ `/discover` is the Jobs destination (2nd in nav); `/jobs` redirects. The job board is merged in as shares on each role plus a "Shared" filter; `jobs-tab.tsx` and `discover-tab.tsx` were removed.
- ✅ Pure feed builder `lib/core/discover-feed.ts` (11 tests) + `lib/core/discover.ts` + `GET /api/discover`. Filters live in the URL (`q`, `sort`, `has=link`, `source=shared`, `show=tracked`, `view=dismissed`).
- ✅ Stage signals on cards ("2 applied · 1 OA · 1 interview"), per-role furthest-stage pill, applicant avatars, and a "Hot this week" strip.
- ✅ One-click Add (Want to Apply) with Undo; server-side dismissals (`discover_dismissals`, migration 0007), with old localStorage dismissals migrated once.
- ✅ **Apply flow:** the posting opens in a new tab and a dialog opens preset to *Applied* (today's date, description field). If the role is already tracked as Want to Apply, that entry is moved to Applied (no duplicate). Roles with no link get "Mark applied".
- ✅ New `applications.description` column (migration 0008). It is only returned to the owner, so the community payload stays small. This sets up the agent tools (`log_application` with the JD) and interview prep.
- ✅ Dev: the DB pool is reused across hot reloads (it used to exhaust Postgres' connections after schema edits).
- ⏳ Next (1b): Applications polish; show the description in the application detail and Interview Prep; MCP `search_discover` / `add_discovered_role_to_tracker`.

### Phase 1b status (Core UX) — ✅ done
- ✅ New shell:
  - Desktop (≥1024px): left sidebar with ⌘K search, a New application button (`N`) and Settings.
  - Phones: bottom tab bar (Today, Applications, Discover, Community, More) and a floating add button.
  - The avatar menu holds profile, settings, theme, import/export, feedback and sign out.
- ✅ ⌘K palette: actions (including "Log an update with the copilot"), pages, and fuzzy search over your applications. Combobox/listbox ARIA.
- ✅ Application detail slide-over (`?app=<id>`): status with Undo, facts, job description, notes, timeline with "via <agent>" chips, and community signal.
- ✅ Applications:
  - Table ⇄ Board (`?view=board`); filters and sort live in the URL.
  - Sticky bulk bar: Move to, Share, Delete, all with Undo.
  - Phone card list.
  - All inline styles replaced with classes.
- ✅ Coach tone: Supportive (default) / Playful / Roast me, chosen per member. The prompts were rewritten with guardrails, and the wall cache regenerates when the tone changes.
- ✅ A11y/contrast pass (custom DOM + contrast scan, because injecting axe was blocked): AA tokens (`--brand-solid`, `--on-brand`, `--text-light`), labelled controls, chart `role="img"`.

### Phase 2 status (Agent access) — ✅ done
- ✅ **Agent tokens** (`agent_tokens`, migration 0010):
  - Format `j2j_pat_…`; only a SHA-256 hash is stored.
  - Scoped (`applications:read|write`, `discover:read|write`, `community:read`), pinned to one community, optional expiry, revocable, at most 20 per user.
  - Accepted only by agent surfaces, never by web routes.
- ✅ **Attribution:**
  - Columns `created_via`, `last_edited_via` and `application_user_status.changed_via` (e.g. `mcp · Claude Desktop`, `copilot`).
  - Shown as "via …" chips in the detail timeline, plus Settings → Agent activity.
- ✅ **Safety:**
  - `idempotency_key` on writes (`agent_idempotency`) and `dry_run` on every write.
  - Duplicate detection on create.
  - No delete tool.
  - Per-token rate limit (120/min).
- ✅ **MCP server** `POST /api/mcp`:
  - Streamable HTTP, stateless JSON, protocol 2025-06-18 (falls back to 2025-03-26 / 2024-11-05).
  - Tools: `list_applications`, `get_application`, `get_pipeline_summary`, `create_application`, `update_application`, `bulk_update_status`, `save_job_from_url`, `search_discover`, `add_discovered_role_to_tracker`, `share_job`, `get_community_activity`.
  - Prompts: weekly review, recruiter-email triage, find roles.
  - `tools/list` is filtered by token scopes.
  - Implementation: `lib/mcp/tools.ts` is the single tool registry, also used by the copilot and REST v1.
- ✅ **Settings → Connected agents** (`/settings`):
  - Create a token (shown once) with scopes and expiry; list, revoke, last used.
  - Copy-paste setup for Claude Code, Claude Desktop, Claude.ai, Cursor and generic clients.
- Verified end to end against the running server: PAT → initialize → tools/list → reads → dry-run → real write + idempotent replay → attribution in the timeline → scope denial → revoke → 401.

### Phase 3 status (Copilot + Today) — ✅ done
- ✅ **`/today`** is the new home (first nav item; logged-in users land here):
  - "Next up" queue from `lib/core/pipeline.ts`:
    - follow-ups due;
    - interviews/OAs to prep, linking to community prep notes (`/interview-prep?q=`);
    - silent 10+ days → nudge, with a copyable follow-up note;
    - silent 21+ days → suggest Ghosted (one click, with Undo; never automatic);
    - old wishlist items.
  - Also: skip-for-today, a weekly goal bar, pipeline stats, and "Hot in your community".
- ✅ **Copilot "What happened?"** (`/api/copilot` → `/api/copilot/apply`):
  - One sentence ("Stripe rejected me and I got a recruiter call from Figma") becomes proposed changes, computed with the same tools in dry-run mode.
  - You confirm a diff card before anything is written. Undo is available.
  - Uses the LLM (OpenRouter, `completeJSON`) when `OPENROUTER_API_KEY` is set; otherwise a deterministic parser (`lib/copilot-parse.ts`).
- ✅ **URL-to-prefill:**
  - "Have the job link?" bar in the add dialog, and the `save_job_from_url` tool.
  - Greenhouse and Lever public APIs, JSON-LD `JobPosting`, OpenGraph/title fallback.
  - SSRF-guarded fetch: public IPs only (checked on every redirect), ports 80/443, 6s timeout, 2 MB cap.
- ✅ **Follow-up nudger + ghost detector by email:**
  - Opt-in daily digest (Settings toggle; `users.digest_email`, migration 0011).
  - `POST /api/cron/digest` is guarded by `CRON_SECRET`, with `?dry=1`.
  - `cron/digest/digest.js` plus a `digest` service in `docker-compose.cronjobs.yml` (08:00).

### Phase 4 status (Reach) — ✅ done
- ✅ **OAuth 2.1 for connectors** (Claude.ai / ChatGPT custom connectors, no token pasting):
  - Discovery: `/.well-known/oauth-protected-resource` (RFC 9728) and `/.well-known/oauth-authorization-server` (RFC 8414).
  - Dynamic client registration (RFC 7591, public clients).
  - `/oauth/authorize` consent screen, where the user can narrow scopes.
  - Authorization code + PKCE S256 only; single-use codes (10 min).
  - Rotating refresh tokens (90 days). Access tokens are 7-day agent tokens, so revoking in Settings kills the refresh chain.
  - `/api/mcp` returns `WWW-Authenticate: Bearer resource_metadata=…` on 401.
  - Migration 0012. Verified end to end: register → consent → code → bad verifier rejected → token → MCP → refresh rotates → old token and reused refresh rejected.
- ✅ **REST v1 + OpenAPI:**
  - `/api/v1/*` maps onto the same tools: applications CRUD (no delete), from-url, bulk-status, pipeline, discover, share, community.
  - Supports `Idempotency-Key`, `?dry_run=1`, and 409 on duplicates.
  - `/api/v1/openapi.json` is generated from the tool schemas, so REST, MCP and the copilot can't drift.
- ✅ **Browser extension** (`extension/`, MV3): "Save this job" from any posting (Alt+Shift+J), with an editable preview via `from-url?dry_run=1`. Load it unpacked; see `extension/README.md`.
- ✅ **Evals in CI** (`.github/workflows/ci.yml` runs typecheck + `npm test` on PRs):
  - Copilot eval set (27 cases, ≥90% gate, safety cases must be 100%), currently 100%.
  - Agent-surface contract tests: tool schemas, scope filtering, MCP protocol, REST↔OpenAPI parity, OAuth PKCE vector and redirect rules.
  - Extraction/SSRF, pipeline, digest and coach-tone tests.
- ✅ **MCP Apps card (experimental):** `get_pipeline_summary` advertises a `ui://j2j/pipeline-card.html` resource that hosts with MCP Apps support can render. Other hosts just show the text result.

### Ops notes
- New env:
  - `PUBLIC_APP_URL` (OAuth metadata and links behind a proxy);
  - `CRON_SECRET` (digest);
  - `OPENROUTER_API_KEY` (optional; enables the LLM copilot).
- Migrations 0008–0012 must be applied before deploy (`npm run db:migrate`).
- The coach tone now defaults to **Supportive**: existing members stop getting roasts unless they pick "Roast me".

### Decisions needed from you
1. **Brand:** ship as "J2J", keep "bloom tracker", or use "J2J" as the product with "bloom" as the visual theme?
2. **Roast tone:** OK to make it opt-in, with a supportive default?
3. **LLM provider:** move the copilot to the Claude API directly, or keep everything routed via OpenRouter?
4. **Upgrade Next 14 → 15 / React 19** during Phase 0? (It makes server actions and the newer shadcn components easier.)
5. **Agent auth:** start with PATs only and add OAuth later (recommended), or build OAuth in Phase 2?

---

## 6. Skills & tooling for this work
- Already available: VectorLab UX skills (spacing, typography, colour, forms, keyboard, surfaces, page-patterns, ux-audit), audit-suite (a11y, design-eng, frontend, UX lenses), `claude-api`, dataviz.
- Installed into this repo (`.claude/skills/`, from `skills-lock.json`): `design-taste-frontend`, `huashu-design`. Only their `SKILL.md` files were fetched; the taste-skill's browser gate script was not.
- Recommended plugins to enable: frontend-design, Design, UI/UX Behaves, mcp-server-dev, agent-sdk-dev, Axe Accessibility.
