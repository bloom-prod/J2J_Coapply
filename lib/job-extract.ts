/**
 * Pure extraction of job fields from a posting URL / HTML / ATS JSON (no I/O).
 * Network fetching (with SSRF guards) lives in lib/core/prefill.ts.
 */

export interface ExtractedJob {
  company: string;
  role: string;
  location: string;
  salary: string;
  description: string;
  url: string;
  source: "greenhouse" | "lever" | "ashby" | "jsonld" | "meta" | "url";
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", "#x27": "'", "#x2F": "/" };

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z0-9#]+);/gi, (m, n) => ENTITIES[n] ?? m);
}

/** HTML → readable plain text (paragraphs and bullets kept). */
export function htmlToText(html: string): string {
  return decodeEntities(
    decodeEntities(html) // ATS APIs often double-encode
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, "")
      .replace(/<li[^>]*>/gi, "\n• ")
      .replace(/<\/(p|div|h[1-6]|ul|ol|section)>|<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .trim();
}

const cap = (s: string) => s.replace(/(^|[-\s])([a-z])/g, (_, p, c) => p + c.toUpperCase());
/** "ramp-network" → "Ramp Network" */
export const slugToName = (slug: string) => cap(decodeURIComponent(slug).replace(/[-_]+/g, " ").trim());

export interface AtsRef {
  kind: "greenhouse" | "lever" | "ashby" | "workday" | "generic";
  company: string;
  slug?: string;
  jobId?: string;
}

/** Recognise ATS URLs and the company they belong to. */
export function parseJobUrl(raw: string): AtsRef | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);

  if (/(^|\.)greenhouse\.io$/.test(host)) {
    const embed = parts[0] === "embed" || !!u.searchParams.get("for");
    const slug = embed ? u.searchParams.get("for") || "" : parts[0];
    const jobId = embed ? u.searchParams.get("token") || undefined : parts.includes("jobs") ? parts[parts.indexOf("jobs") + 1] : u.searchParams.get("gh_jid") || undefined;
    if (slug) return { kind: "greenhouse", company: slugToName(slug), slug, jobId };
  }
  const ghJid = u.searchParams.get("gh_jid");
  if (host === "jobs.lever.co" && parts[0]) return { kind: "lever", company: slugToName(parts[0]), slug: parts[0], jobId: parts[1] };
  if (host === "jobs.ashbyhq.com" && parts[0]) return { kind: "ashby", company: slugToName(parts[0]), slug: parts[0], jobId: parts[1] };
  const wd = host.match(/^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/);
  if (wd) return { kind: "workday", company: slugToName(wd[1]) };

  // Bare IP addresses carry no company name.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":") || host.startsWith("[")) return { kind: "generic", company: "" };
  // careers.acme.com / jobs.acme.com / acme.com/careers → "Acme"
  const labels = host.replace(/^www\./, "").split(".");
  const generic = new Set(["careers", "jobs", "apply", "boards", "job", "work", "talent", "hire"]);
  const core = labels.length >= 2 ? labels[labels.length - 2] : labels[0];
  const name = labels.length > 2 && !generic.has(labels[0]) && labels[0] !== "www" ? labels[labels.length - 2] : core;
  const ref: AtsRef = { kind: "generic", company: ["linkedin", "indeed", "glassdoor", "wellfound", "ycombinator", "handshake", "joinhandshake"].includes(name) ? "" : slugToName(name) };
  if (ghJid) ref.jobId = ghJid;
  return ref;
}

function first<T>(...vals: (T | undefined | null | "")[]): T | undefined {
  for (const v of vals) if (v !== undefined && v !== null && v !== "") return v as T;
  return undefined;
}

type Json = Record<string, unknown>;

function findJobPosting(node: unknown): Json | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = findJobPosting(n);
      if (hit) return hit;
    }
    return null;
  }
  const o = node as Json;
  const t = o["@type"];
  if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) return o;
  if (o["@graph"]) return findJobPosting(o["@graph"]);
  return null;
}

function locationFromLd(loc: unknown): string {
  const list = Array.isArray(loc) ? loc : loc ? [loc] : [];
  const names = list
    .map((l) => {
      const a = ((l as Json)?.address ?? {}) as Json;
      return [a.addressLocality, a.addressRegion].filter(Boolean).join(", ") || String(a.addressCountry ?? "");
    })
    .filter(Boolean);
  return [...new Set(names)].slice(0, 3).join(" / ");
}

function salaryFromLd(s: unknown): string {
  const o = (s ?? {}) as Json;
  const v = (o.value ?? {}) as Json;
  const cur = String(o.currency ?? "") === "USD" || !o.currency ? "$" : `${o.currency} `;
  const fmt = (n: unknown) => (typeof n === "number" || /^\d+(\.\d+)?$/.test(String(n)) ? `${cur}${Math.round(Number(n) / (Number(n) >= 1000 ? 1000 : 1))}${Number(n) >= 1000 ? "k" : ""}` : "");
  const min = fmt(v.minValue ?? v.value);
  const max = fmt(v.maxValue);
  return min && max && min !== max ? `${min}–${max}` : min;
}

const meta = (html: string, key: string) => {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, "i");
  const m = html.match(re);
  return m ? decodeEntities(m[1] ?? m[2] ?? "").trim() : "";
};

/** "Senior Engineer - Payments at Stripe | Careers" → { role, company } */
export function splitTitle(title: string, knownCompany = ""): { role: string; company: string } {
  let t = title.replace(/\s*[|·•–—-]\s*(careers?|jobs?|job board|greenhouse|lever|ashby|workday|linkedin|indeed).*$/i, "").trim();
  const at = t.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
  if (at) return { role: at[1].trim(), company: at[2].trim() };
  if (knownCompany) {
    const re = new RegExp(`\\s*[|·•–—-]\\s*${knownCompany.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$|^${knownCompany.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[|·•–—:-]\\s*`, "i");
    t = t.replace(re, "").trim();
    return { role: t, company: knownCompany };
  }
  const parts = t.split(/\s+[|·•–—-]\s+/);
  if (parts.length >= 2) return { role: parts[0].trim(), company: parts[parts.length - 1].trim() };
  return { role: t, company: "" };
}

/** Extract from a posting page's HTML (JSON-LD JobPosting, then OpenGraph/title). */
export function extractFromHtml(html: string, url: string): ExtractedJob {
  const ref = parseJobUrl(url);
  const lds = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of lds) {
    try {
      const job = findJobPosting(JSON.parse(m[1].trim()));
      if (job) {
        const org = (job.hiringOrganization ?? {}) as Json;
        return {
          company: String(first(org.name as string, ref?.company) ?? ""),
          role: decodeEntities(String(job.title ?? "")).trim(),
          location: locationFromLd(job.jobLocation) || (job.jobLocationType === "TELECOMMUTE" ? "Remote" : ""),
          salary: salaryFromLd(job.baseSalary),
          description: htmlToText(String(job.description ?? "")).slice(0, 20000),
          url,
          source: "jsonld",
        };
      }
    } catch {
      /* malformed JSON-LD — fall through */
    }
  }
  const ogTitle = meta(html, "og:title") || decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim();
  const site = meta(html, "og:site_name");
  const { role, company } = splitTitle(ogTitle, ref?.company || site);
  const co = company || site || ref?.company || "";
  return {
    company: co,
    // A board/landing page title is often just the company name: not a role.
    role: role.trim().toLowerCase() === co.trim().toLowerCase() ? "" : role,
    location: "",
    salary: "",
    description: (meta(html, "og:description") || meta(html, "description")).slice(0, 5000),
    url,
    source: ogTitle ? "meta" : "url",
  };
}

/** Greenhouse job-board API response → fields. */
export function extractFromGreenhouse(j: Json, company: string, url: string): ExtractedJob {
  return {
    company: String((j.company_name as string) || company),
    role: String(j.title ?? ""),
    location: String(((j.location ?? {}) as Json).name ?? ""),
    salary: "",
    description: htmlToText(String(j.content ?? "")).slice(0, 20000),
    url,
    source: "greenhouse",
  };
}

/** Lever postings API response → fields. */
export function extractFromLever(j: Json, company: string, url: string): ExtractedJob {
  const cats = (j.categories ?? {}) as Json;
  const range = (j.salaryRange ?? null) as Json | null;
  const lists = Array.isArray(j.lists) ? (j.lists as Json[]).map((l) => `${l.text}\n${htmlToText(String(l.content ?? ""))}`).join("\n\n") : "";
  return {
    company,
    role: String(j.text ?? ""),
    location: String(cats.location ?? ""),
    salary: range && range.min ? `$${Math.round(Number(range.min) / 1000)}k–$${Math.round(Number(range.max) / 1000)}k` : "",
    description: [String(j.descriptionPlain ?? ""), lists, String(j.additionalPlain ?? "")].filter(Boolean).join("\n\n").trim().slice(0, 20000),
    url,
    source: "lever",
  };
}
