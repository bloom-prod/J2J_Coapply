import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDigest } from "../lib/digest";

const T = "2026-11-23";
const app = (o: Record<string, string>) => ({ id: "a", company: "Stripe", role: "SWE", status: "Applied", date: "", followup: "", added: `${T}T00:00:00Z`, updated: `${T}T00:00:00Z`, ...o });

test("no digest when nothing to say", () => {
  assert.equal(buildDigest("Ana", [app({})], T, "https://j2j.app"), null);
});

test("follow-ups lead the subject; HTML is escaped", () => {
  const d = buildDigest("Ana Li", [app({ followup: "2026-11-22", company: "<Evil & Co>" })], T, "https://j2j.app")!;
  assert.equal(d.subject, "1 follow-up due today");
  assert.ok(d.text.startsWith("Hi Ana,"));
  assert.ok(d.html.includes("&lt;Evil &amp; Co&gt;"));
  assert.ok(!d.html.includes("<Evil"));
  assert.ok(d.text.includes("https://j2j.app/today?app=a"));
});

test("ghost detector suggests, hot roles included", () => {
  const d = buildDigest("", [app({ date: "2026-10-01", added: "2026-10-01T00:00:00Z", updated: "2026-10-01T00:00:00Z" })], T, "o", [{ company: "Ramp", role: "Backend" }])!;
  assert.ok(d.text.includes("suggest: mark Ghosted"));
  assert.ok(d.text.includes("Ramp — Backend"));
});
