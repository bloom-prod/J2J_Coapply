import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTodayQueue, summarizePipeline, type PipelineApp } from "../lib/core/pipeline";

const T = "2026-11-23";
const mk = (o: Partial<PipelineApp>): PipelineApp => ({ id: "x", company: "Co", role: "SWE", status: "Applied", date: "", followup: "", added: `${T}T00:00:00Z`, updated: `${T}T00:00:00Z`, ...o });

test("summary counts and response rate", () => {
  const s = summarizePipeline([mk({ status: "Applied", date: "2026-11-20" }), mk({ status: "OA" }), mk({ status: "Want to Apply" }), mk({ status: "Rejected" })], T);
  assert.equal(s.total, 4);
  assert.equal(s.wantToApply, 1);
  assert.equal(s.responseRate, 0.67);
  assert.equal(s.appliedLast7Days, 1);
  assert.equal(s.interviewsInFlight, 1);
});

test("queue: follow-up due beats everything, ghost after 21 days, nudge after 10", () => {
  const q = buildTodayQueue(
    [
      mk({ id: "due", followup: "2026-11-21", status: "Interview" }),
      mk({ id: "ghost", date: "2026-10-20", added: "2026-10-20T00:00:00Z", updated: "2026-10-20T00:00:00Z" }),
      mk({ id: "nudge", date: "2026-11-10", added: "2026-11-10T00:00:00Z", updated: "2026-11-10T00:00:00Z" }),
      mk({ id: "fresh", date: "2026-11-22" }),
      mk({ id: "wish", status: "Want to Apply", added: "2026-11-01T00:00:00Z" }),
      mk({ id: "done", status: "Rejected", followup: "2026-11-01" }),
    ],
    T
  );
  const ids = q.map((i) => i.appId);
  assert.equal(ids[0], "due");
  assert.ok(!ids.includes("fresh"));
  assert.ok(!ids.includes("done"));
  assert.equal(q.find((i) => i.appId === "ghost")?.suggestStatus, "Ghosted");
  assert.equal(q.find((i) => i.appId === "nudge")?.kind, "nudge");
  assert.equal(q.find((i) => i.appId === "wish")?.kind, "wishlist");
});

test("touching an application resets its silence", () => {
  const q = buildTodayQueue([mk({ id: "a", date: "2026-10-01", added: "2026-10-01T00:00:00Z", updated: "2026-11-20T00:00:00Z" })], T);
  assert.equal(q.length, 0);
});
