import { z } from "zod";
import { STATUSES } from "@/lib/types";
import { isSafeHttpUrl } from "@/lib/safe-url";
import { HttpError } from "@/lib/http-error";

/**
 * Shared input/output contracts for applications. These are the single source
 * of truth for validation in the web routes and, later, for generated MCP tool
 * definitions and the OpenAPI spec.
 *
 * Behaviour matches the pre-zod `cleanInput`: absent keys stay absent (so a
 * PATCH-style update only touches what was sent), present values are coerced
 * to trimmed strings (null → ""), an unknown status falls back to "Applied"
 * and an unknown priority to "Medium".
 */

/** Optional field: undefined stays undefined, anything else becomes a trimmed string. */
const text = z.preprocess((v) => (v === undefined ? undefined : String(v ?? "").trim()), z.string().optional());

const PRIORITIES = ["High", "Medium", "Low"] as const;

const status = z.preprocess(
  (v) => {
    if (v === undefined) return undefined;
    const s = String(v ?? "").trim();
    return s && !(STATUSES as readonly string[]).includes(s) ? "Applied" : s;
  },
  z.string().optional()
);

const priority = z.preprocess(
  (v) => {
    if (v === undefined) return undefined;
    const s = String(v ?? "").trim();
    return s && !(PRIORITIES as readonly string[]).includes(s) ? "Medium" : s;
  },
  z.string().optional()
);

const starred = z.preprocess((v) => (v === undefined ? undefined : v === true || v === "true"), z.boolean().optional());

const url = text.refine((v) => v === undefined || isSafeHttpUrl(v), { message: "URL must be a valid http(s) link" });

export const ApplicationFieldsSchema = z.object({
  company: text,
  role: text,
  roleCategory: text,
  status,
  priority,
  location: text,
  /** Applied date, YYYY-MM-DD. */
  date: text,
  salary: text,
  /** Job description (free text). */
  description: text,
  url,
  recruiter: text,
  /** Follow-up date, YYYY-MM-DD. */
  followup: text,
  notes: text,
  starred,
});
export type ApplicationFields = z.infer<typeof ApplicationFieldsSchema>;

export const CreateApplicationSchema = ApplicationFieldsSchema.superRefine((v, ctx) => {
  if (!v.company) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["company"], message: "Company is required" });
  else if (!v.role) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["role"], message: "Role is required" });
});
export type CreateApplicationInput = z.infer<typeof CreateApplicationSchema>;

export const UpdateApplicationSchema = ApplicationFieldsSchema.extend({
  id: z.preprocess((v) => String(v ?? "").trim(), z.string().min(1, "Missing application id")),
});
export type UpdateApplicationInput = z.infer<typeof UpdateApplicationSchema>;

export const ApplicationIdSchema = z.preprocess((v) => String(v ?? "").trim(), z.string().min(1, "Missing application id"));

/** Shape returned to clients for one application (community view). */
export const ApplicationSchema = z.object({
  id: z.string(),
  company: z.string(),
  role: z.string(),
  roleCategory: z.string(),
  status: z.string(),
  priority: z.string(),
  location: z.string(),
  date: z.string(),
  salary: z.string(),
  /** Owner-only: empty for other members' applications. */
  description: z.string(),
  /** Owner-only attribution of the last edit ("ui", "mcp · Claude Desktop"). */
  lastEditedVia: z.string(),
  url: z.string(),
  recruiter: z.string(),
  followup: z.string(),
  notes: z.string(),
  starred: z.boolean(),
  reachedApplied: z.boolean(),
  reachedOA: z.boolean(),
  reachedPhoneScreen: z.boolean(),
  reachedInterview: z.boolean(),
  reachedOffer: z.boolean(),
  ownerUid: z.string(),
  ownerName: z.string(),
  added: z.string(),
  updated: z.string(),
});
export type Application = z.infer<typeof ApplicationSchema>;

/** Parse with a schema, turning the first validation issue into a 400 with its message. */
export function parseOr400<S extends z.ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  throw new HttpError(400, r.error.issues[0]?.message || "Invalid input");
}
