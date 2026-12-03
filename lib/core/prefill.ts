import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { HttpError } from "@/lib/http-error";
import { extractFromGreenhouse, extractFromHtml, extractFromLever, parseJobUrl, type ExtractedJob } from "@/lib/job-extract";

/**
 * Paste a job URL → prefilled application fields. Server-side fetch with SSRF
 * guards: http(s) only, public IPs only (checked on every redirect hop), 6s
 * timeout, 2 MB cap, HTML/JSON only.
 */

const TIMEOUT_MS = 6000;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const UA = "Mozilla/5.0 (compatible; J2J-JobPrefill/1.0)";

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80") || v6.startsWith("ff");
}

async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(400, "That doesn't look like a link. Paste the full job URL (https://…).");
  }
  if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, "Only http(s) job links can be read.");
  if (u.username || u.password) throw new HttpError(400, "Links with credentials aren't supported.");
  if (u.port && !["80", "443"].includes(u.port)) throw new HttpError(400, "That link uses an unusual port, so it can't be read.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addrs.length === 0) throw new HttpError(400, "Couldn't reach that site. Check the link.");
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new HttpError(400, "That link points to a private network address.");
  return u;
}

async function safeFetch(raw: string, accept: string): Promise<{ body: string; url: string; type: string }> {
  let url = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = await assertPublicUrl(url);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(u, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": UA, Accept: accept } });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new HttpError(502, "The site redirected without a destination.");
        url = new URL(loc, u).toString();
        continue;
      }
      if (!res.ok) throw new HttpError(502, `The site answered ${res.status}. You can still fill the form by hand.`);
      const type = res.headers.get("content-type") || "";
      if (!/html|json|xml/.test(type)) throw new HttpError(415, "That link isn't a web page.");
      const reader = res.body?.getReader();
      if (!reader) return { body: "", url, type };
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
      return { body: new TextDecoder().decode(Buffer.concat(chunks)), url, type };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(504, "The site took too long to respond. You can still fill the form by hand.");
    } finally {
      clearTimeout(timer);
    }
  }
  throw new HttpError(502, "Too many redirects.");
}

export async function prefillFromUrl(raw: string): Promise<ExtractedJob> {
  const url = raw.trim();
  const ref = parseJobUrl(url);
  if (!ref) throw new HttpError(400, "That doesn't look like a link. Paste the full job URL (https://…).");
  // Reject private/loopback targets up front, so no fallback can answer for them.
  await assertPublicUrl(url);

  // Public ATS APIs give clean data for the most common boards.
  try {
    if (ref.kind === "greenhouse" && ref.slug && ref.jobId) {
      const { body } = await safeFetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ref.slug)}/jobs/${encodeURIComponent(ref.jobId)}`, "application/json");
      return extractFromGreenhouse(JSON.parse(body), ref.company, url);
    }
    if (ref.kind === "lever" && ref.slug && ref.jobId) {
      const { body } = await safeFetch(`https://api.lever.co/v0/postings/${encodeURIComponent(ref.slug)}/${encodeURIComponent(ref.jobId)}`, "application/json");
      return extractFromLever(JSON.parse(body), ref.company, url);
    }
  } catch {
    /* fall back to the page itself */
  }

  try {
    const page = await safeFetch(url, "text/html,application/xhtml+xml");
    const job = extractFromHtml(page.body, url);
    if (!job.company && ref.company) job.company = ref.company;
    return job;
  } catch (err) {
    // Still useful: company from the URL alone (not for invalid/blocked links).
    if (err instanceof HttpError && err.statusCode === 400) throw err;
    if (ref.company) return { company: ref.company, role: "", location: "", salary: "", description: "", url, source: "url" };
    throw err;
  }
}
