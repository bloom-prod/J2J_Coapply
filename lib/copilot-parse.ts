/**
 * Deterministic "What happened?" parser (no I/O, no LLM). Turns sentences like
 * "Got an OA from Stripe" or "Applied to the SWE intern role at Figma" into
 * tracker actions. Used as the copilot's fallback when no LLM is configured,
 * and as the baseline the copilot evals compare against.
 */

export interface ParseApp {
  id: string;
  company: string;
  role: string;
  status: string;
  updated: string;
}

export type CopilotTool = "create_application" | "update_application";

export interface ParsedAction {
  tool: CopilotTool;
  args: Record<string, string>;
}

export interface ParseResult {
  actions: ParsedAction[];
  /** Clauses we couldn't turn into an action (shown to the user). */
  unparsed: string[];
}

const STATUS_RULES: [string, RegExp][] = [
  ["Offer", /(?<!\bno )\boffer(s|ed)?\b(?! to (chat|talk|meet|call))/i],
  ["Rejected", /\breject(ed|ion)?\b|turned (me )?down|(not|won'?t be|didn'?t) mov(e|ing) forward|\bno longer (being )?consider|\bdinged\b|\bunfortunately\b/i],
  ["Withdrawn", /\bwithdr(ew|aw|awn)\b|pulled (out|my application)/i],
  ["Ghosted", /\bghost(ed)?\b|never heard back/i],
  ["Interview", /\binterview(s|ed|ing)?\b|\bon-?site\b|\bsuper ?day\b|\bfinal round\b|\btechnical round\b/i],
  ["Phone Screen", /\bphone screen\b|\brecruiter (call|screen|chat)\b|\bscreening call\b|\bintro(ductory)? call\b|\bphone call\b|\bhr call\b/i],
  ["OA", /\boa\b|\bonline assessment\b|\bhackerrank\b|\bcodesignal\b|\bcoding (test|challenge|assessment)\b|\btake[- ]home\b|\bassessment\b/i],
  ["Applied", /\bappl(y|ied|ying)\b|\bsubmitted\b|\bsent (in )?(my|an) application\b/i],
  ["Want to Apply", /\bwant to apply\b|\bsave\b|\bbookmark\b|\bwishlist\b|\binterested in\b|\bremind me to apply\b/i],
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function detectStatus(clause: string): string | null {
  for (const [status, re] of STATUS_RULES) if (re.test(clause)) return status;
  return null;
}

/** Applied/event date mentioned in the clause (default: today). */
export function detectDate(clause: string, today: string): string {
  if (/\byesterday\b/i.test(clause)) return addDays(today, -1);
  const ago = clause.match(/\b(\d{1,2}) days? ago\b/i);
  if (ago) return addDays(today, -Number(ago[1]));
  return today;
}

/** Follow-up date if the clause asks for one ("follow up in 5 days", "next week"). */
export function detectFollowup(clause: string, today: string): string | null {
  if (!/\bfollow[- ]?up\b|\bremind me\b|\bcheck back\b/i.test(clause)) return null;
  const inN = clause.match(/\bin (\d{1,2}) (day|week)s?\b/i);
  if (inN) return addDays(today, Number(inN[1]) * (inN[2].toLowerCase() === "week" ? 7 : 1));
  if (/\bnext week\b/i.test(clause)) return addDays(today, 7);
  if (/\btomorrow\b/i.test(clause)) return addDays(today, 1);
  const on = clause.match(new RegExp(`\\b(${MONTHS.join("|")})[a-z]*\\.? (\\d{1,2})\\b`, "i"));
  if (on) {
    const m = MONTHS.indexOf(on[1].toLowerCase().slice(0, 3)) + 1;
    let year = Number(today.slice(0, 4));
    const candidate = `${year}-${String(m).padStart(2, "0")}-${String(Number(on[2])).padStart(2, "0")}`;
    if (candidate < today) year += 1;
    return `${year}-${String(m).padStart(2, "0")}-${String(Number(on[2])).padStart(2, "0")}`;
  }
  return addDays(today, 7);
}

/** Existing applications whose company is named in the clause (longest name wins). */
export function matchCompany(clause: string, apps: ParseApp[]): ParseApp[] {
  const text = ` ${norm(clause)} `;
  let best = "";
  for (const a of apps) {
    const c = norm(a.company);
    if (c.length >= 2 && c.length > best.length && text.includes(` ${c} `)) best = c;
  }
  if (!best) return [];
  return apps.filter((a) => norm(a.company) === best);
}

/** Pick one application at a company, using role words in the clause, else the most recent. */
function pickApp(clause: string, candidates: ParseApp[]): ParseApp {
  if (candidates.length === 1) return candidates[0];
  const words = new Set(norm(clause).split(" "));
  const scored = candidates.map((a) => {
    const roleWords = norm(a.role).split(" ").filter(Boolean);
    const acronym = roleWords.filter((w) => w.length > 2).map((w) => w[0]).join("");
    return { a, s: roleWords.filter((w) => w.length > 2 && words.has(w)).length + (acronym.length >= 2 && words.has(acronym) ? 2 : 0) };
  });
  scored.sort((x, y) => y.s - x.s || y.a.updated.localeCompare(x.a.updated));
  return scored[0].a;
}

const CLEAN_TAIL = /\s+(today|yesterday|this morning|last week|\d{1,2} days? ago|on linkedin|via linkedin|through linkedin|on their site|online)\b.*$/i;

/** New company + role from "applied to the SWE intern role at Figma", "applied to Figma for SWE intern", "saved Stripe new grad". */
export function extractNewRole(clause: string): { company: string; role: string } | null {
  const c = clause.trim().replace(/[!?.]+$/, "");
  const roleAt = c.match(/\b(?:appl(?:y|ied|ying)|submitted|save[d]?|bookmark(?:ed)?|interested in)\s+(?:to|for|in)?\s*(?:the\s+|a\s+|an\s+)?(.+?)\s+(?:role|position|job|internship|opening)?\s*(?:at|@|with)\s+(.+)$/i);
  if (roleAt) {
    const company = roleAt[2].replace(CLEAN_TAIL, "").trim();
    const role = roleAt[1].replace(/\s+(role|position|job|opening)$/i, "").trim();
    if (company && role && !/^(a|an|the|my|it)$/i.test(role)) return { company: titleCase(company), role };
  }
  const coFor = c.match(/\b(?:appl(?:y|ied|ying)|submitted)\s+(?:to|at|with)\s+(.+?)\s+for\s+(?:the\s+|a\s+|an\s+)?(.+?)(?:\s+(?:role|position|job|opening))?$/i);
  if (coFor) {
    const role = coFor[2].replace(CLEAN_TAIL, "").trim();
    return { company: titleCase(coFor[1].trim()), role };
  }
  const coOnly = c.match(/\b(?:appl(?:y|ied|ying)|submitted)\s+(?:to|at|with)\s+([A-Za-z0-9&.' -]+?)(?:\s+(?:today|yesterday|\d{1,2} days? ago))?$/i);
  if (coOnly) return { company: titleCase(coOnly[1].replace(CLEAN_TAIL, "").trim()), role: "" };
  return null;
}

function titleCase(s: string): string {
  // Keep user casing if they used any capitals ("OpenAI", "a16z"); otherwise capitalise words.
  if (/[A-Z]/.test(s)) return s;
  return s.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/** Split a message into clauses: sentences, newlines, and "…, and also …". */
export function splitClauses(text: string): string[] {
  return text
    .split(/(?<=[.!?;])\s+|\n+|,?\s+\b(?:and|but|also)\s+(?:also\s+|then\s+)?(?=(?:i|got|applied|heard|had|received|just)\b)/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

/** "Meta offer and Jane Street rejected me" → one clause per tracked company, split at and/also/commas. */
export function splitByCompanies(clause: string, apps: ParseApp[]): string[] {
  const parts = clause.split(/\s*(?:,|;|\band\b|\balso\b|\bbut\b)+\s*/i).filter(Boolean);
  if (parts.length < 2) return [clause];
  const owners = parts.map((p) => norm(matchCompany(p, apps)[0]?.company ?? ""));
  if (new Set(owners.filter(Boolean)).size < 2) return [clause];
  // Glue company-less fragments to the previous piece ("Stripe rejected me, sadly").
  const out: string[] = [];
  parts.forEach((p, i) => (owners[i] || out.length === 0 ? out.push(p) : (out[out.length - 1] += ` ${p}`)));
  return out;
}

export function parseCopilotText(text: string, apps: ParseApp[], today: string): ParseResult {
  const actions: ParsedAction[] = [];
  const unparsed: string[] = [];
  const touched = new Set<string>();

  for (const clause of splitClauses(text).flatMap((c) => splitByCompanies(c, apps))) {
    const status = detectStatus(clause);
    const followup = detectFollowup(clause, today);
    const matches = matchCompany(clause, apps);

    if (matches.length) {
      const app = pickApp(clause, matches);
      // "Applied to the PM role at Stripe" when you only track Stripe SWE → new application.
      const fresh = status === "Applied" || status === "Want to Apply" ? extractNewRole(clause) : null;
      if (fresh?.role && norm(fresh.role) !== norm(app.role) && !matches.some((m) => norm(m.role) === norm(fresh.role))) {
        actions.push({ tool: "create_application", args: { company: app.company, role: fresh.role, status: status as string, date: status === "Applied" ? detectDate(clause, today) : "" } });
        continue;
      }
      if (touched.has(app.id)) continue;
      const args: Record<string, string> = { id: app.id };
      if (status && status !== app.status) {
        args.status = status;
        if (status === "Applied" && app.status === "Want to Apply") args.date = detectDate(clause, today);
      }
      if (followup) args.followup = followup;
      if (Object.keys(args).length > 1) {
        actions.push({ tool: "update_application", args });
        touched.add(app.id);
      } else unparsed.push(clause);
      continue;
    }

    if (status === "Applied" || status === "Want to Apply") {
      const fresh = extractNewRole(clause);
      if (fresh?.company) {
        const args: Record<string, string> = { company: fresh.company, role: fresh.role || "Unknown role", status };
        if (status === "Applied") args.date = detectDate(clause, today);
        if (followup) args.followup = followup;
        actions.push({ tool: "create_application", args });
        continue;
      }
    }
    unparsed.push(clause);
  }
  return { actions, unparsed };
}
