/**
 * Application schema tests (no DB).
 * Run: npx tsx tests/application-schema.test.ts   (part of `npm test`)
 *
 * Pins the lib/core/schemas behaviour to what the pre-zod `cleanInput` did, so
 * the web UI keeps working while MCP/agent surfaces reuse the same contract.
 */
import assert from "node:assert/strict";
import { CreateApplicationSchema, UpdateApplicationSchema, parseOr400 } from "@/lib/core/schemas";
import { HttpError } from "@/lib/http-error";

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.log(`  ✗ ${name}\n    ${(err as Error).message}`);
    failed++;
  }
}
function err400(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof HttpError);
    assert.equal(e.statusCode, 400);
    return e.message;
  }
  throw new Error("expected a 400");
}

console.log("application schemas");

test("trims strings and keeps absent keys absent", () => {
  const v = parseOr400(CreateApplicationSchema, { company: "  Stripe ", role: "SWE ", notes: null });
  assert.equal(v.company, "Stripe");
  assert.equal(v.role, "SWE");
  assert.equal(v.notes, "");
  assert.ok(!("location" in v) || v.location === undefined);
});

test("company then role are required, with the old messages", () => {
  assert.equal(err400(() => parseOr400(CreateApplicationSchema, { role: "SWE" })), "Company is required");
  assert.equal(err400(() => parseOr400(CreateApplicationSchema, { company: "Stripe" })), "Role is required");
});

test("unknown status falls back to Applied, unknown priority to Medium", () => {
  const v = parseOr400(CreateApplicationSchema, { company: "a", role: "b", status: "Hired!!", priority: "Urgent" });
  assert.equal(v.status, "Applied");
  assert.equal(v.priority, "Medium");
});

test("valid status and priority pass through", () => {
  const v = parseOr400(CreateApplicationSchema, { company: "a", role: "b", status: "Phone Screen", priority: "High" });
  assert.equal(v.status, "Phone Screen");
  assert.equal(v.priority, "High");
});

test("starred accepts true and 'true' only", () => {
  assert.equal(parseOr400(CreateApplicationSchema, { company: "a", role: "b", starred: "true" }).starred, true);
  assert.equal(parseOr400(CreateApplicationSchema, { company: "a", role: "b", starred: "yes" }).starred, false);
  assert.equal(parseOr400(CreateApplicationSchema, { company: "a", role: "b" }).starred, undefined);
});

test("rejects non-http urls but allows empty", () => {
  assert.equal(
    err400(() => parseOr400(CreateApplicationSchema, { company: "a", role: "b", url: "javascript:alert(1)" })),
    "URL must be a valid http(s) link"
  );
  assert.equal(parseOr400(CreateApplicationSchema, { company: "a", role: "b", url: "" }).url, "");
  assert.equal(parseOr400(CreateApplicationSchema, { company: "a", role: "b", url: "https://x.co/j" }).url, "https://x.co/j");
});

test("update requires an id and allows partial patches", () => {
  assert.equal(err400(() => parseOr400(UpdateApplicationSchema, { status: "Offer" })), "Missing application id");
  const v = parseOr400(UpdateApplicationSchema, { id: " abc ", status: "Offer" });
  assert.equal(v.id, "abc");
  assert.equal(v.status, "Offer");
  assert.equal(v.company, undefined);
});

console.log(`\n${failed ? "✗" : "✓"} ${passed} passed, ${failed} failed\n`);
if (failed) process.exit(1);
