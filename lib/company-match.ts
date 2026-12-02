/**
 * Company / role name matching shared by Discover, the job board and the
 * tracker. Pure, so it runs on both server and client.
 */

/** Collapse all whitespace (incl. non-breaking / zero-width), lowercase, trim. Used as the stable key for companies and roles. */
export function companyKey(name: string): string {
  return String(name ?? "").replace(/[\s ​]+/g, " ").toLowerCase().trim();
}

/** Same normalisation for role titles. */
export const roleKey = companyKey;

/** Strip trailing punctuation and corporate suffixes ("inc", "labs", "capital"…) for fuzzy matching. */
export function normalizeCompany(name: string): string {
  return companyKey(name)
    .replace(/[.,\-]+$/g, "")
    .replace(
      /\s+(inc|llc|ltd|co|corp|corporation|group|capital|labs|technologies|tech|solutions|software|services|holdings|consulting)\.?$/gi,
      ""
    )
    .trim();
}

/**
 * Are two company names "close enough" to be the same company?
 * Exact, suffix-insensitive, or one containing the other (both ≥ 3 chars,
 * e.g. "burford" vs "burford capital").
 */
export function isSameCompany(a: string, b: string): boolean {
  const ca = companyKey(a);
  const cb = companyKey(b);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  if (ca.length >= 3 && cb.length >= 3 && (ca.includes(cb) || cb.includes(ca))) return true;
  const na = normalizeCompany(a);
  const nb = normalizeCompany(b);
  if (na === nb) return true;
  return na.length >= 3 && nb.length >= 3 && (na.includes(nb) || nb.includes(na));
}
