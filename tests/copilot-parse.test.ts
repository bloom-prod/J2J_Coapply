import assert from "node:assert/strict";
import { test } from "node:test";
import { detectFollowup, detectStatus, extractNewRole, parseCopilotText, splitClauses, type ParseApp } from "../lib/copilot-parse";

const TODAY = "2026-11-23";
const apps: ParseApp[] = [
  { id: "s1", company: "Stripe", role: "Software Engineer, New Grad", status: "Applied", updated: "2026-11-01T00:00:00Z" },
  { id: "f1", company: "Figma", role: "Product Designer", status: "Want to Apply", updated: "2026-11-02T00:00:00Z" },
  { id: "g1", company: "Google", role: "SWE Intern", status: "OA", updated: "2026-11-03T00:00:00Z" },
  { id: "g2", company: "Google", role: "Product Manager", status: "Applied", updated: "2026-10-03T00:00:00Z" },
];

test("status keywords", () => {
  assert.equal(detectStatus("Got an OA from Stripe"), "OA");
  assert.equal(detectStatus("HackerRank came in"), "OA");
  assert.equal(detectStatus("Stripe rejected me"), "Rejected");
  assert.equal(detectStatus("unfortunately they are not moving forward"), "Rejected");
  assert.equal(detectStatus("recruiter call with Figma next week"), "Phone Screen");
  assert.equal(detectStatus("onsite at Google!"), "Interview");
  assert.equal(detectStatus("I got an offer from Stripe"), "Offer");
  assert.equal(detectStatus("had lunch"), null);
});

test("updates the tracked application and keeps ids", () => {
  const r = parseCopilotText("Got an OA from Stripe", apps, TODAY);
  assert.deepEqual(r.actions, [{ tool: "update_application", args: { id: "s1", status: "OA" } }]);
});

test("Want to Apply → Applied sets the date", () => {
  const r = parseCopilotText("applied to figma yesterday", apps, TODAY);
  assert.deepEqual(r.actions, [{ tool: "update_application", args: { id: "f1", status: "Applied", date: "2026-11-22" } }]);
});

test("picks the right role when a company has several", () => {
  const r = parseCopilotText("Google PM rejected me", apps, TODAY);
  assert.equal(r.actions[0].args.id, "g2");
  const r2 = parseCopilotText("Google intern onsite scheduled", apps, TODAY);
  assert.deepEqual(r2.actions[0].args, { id: "g1", status: "Interview" });
});

test("new company creates an application", () => {
  const r = parseCopilotText("Applied to the Backend Engineer role at Ramp", apps, TODAY);
  assert.deepEqual(r.actions, [{ tool: "create_application", args: { company: "Ramp", role: "Backend Engineer", status: "Applied", date: TODAY } }]);
  assert.deepEqual(extractNewRole("applied to notion for growth engineer"), { company: "Notion", role: "growth engineer" });
});

test("new role at a tracked company creates, not overwrites", () => {
  const r = parseCopilotText("applied to the Data Scientist role at Stripe", apps, TODAY);
  assert.equal(r.actions[0].tool, "create_application");
  assert.equal(r.actions[0].args.company, "Stripe");
});

test("multiple clauses and follow-ups", () => {
  const r = parseCopilotText("Stripe rejected me. Got a recruiter call from Figma, follow up in 3 days", apps, TODAY);
  assert.equal(r.actions.length, 2);
  assert.deepEqual(r.actions[0].args, { id: "s1", status: "Rejected" });
  assert.deepEqual(r.actions[1].args, { id: "f1", status: "Phone Screen", followup: "2026-11-26" });
  assert.equal(detectFollowup("follow up next week", TODAY), "2026-11-30");
  assert.equal(detectFollowup("remind me jan 5", TODAY), "2027-01-05");
});

test("splits 'and' clauses only before a new event", () => {
  assert.deepEqual(splitClauses("Stripe rejected me and I got an OA from Google"), ["Stripe rejected me", "I got an OA from Google"]);
  assert.deepEqual(splitClauses("research and development role"), ["research and development role"]);
});

test("unknown text is reported, not guessed", () => {
  const r = parseCopilotText("feeling tired today", apps, TODAY);
  assert.equal(r.actions.length, 0);
  assert.deepEqual(r.unparsed, ["feeling tired today"]);
});
