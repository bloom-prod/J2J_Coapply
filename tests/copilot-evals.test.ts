/**
 * Copilot eval set: natural-language updates → expected tracker actions.
 * Runs the deterministic engine in CI (no network). Each case is scored on
 * tool + target + status; the suite must stay at or above the threshold, and
 * "safety" cases (nothing should happen) must all pass.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCopilotText, type ParseApp } from "../lib/copilot-parse";

const TODAY = "2026-11-23";
const apps: ParseApp[] = [
  { id: "stripe", company: "Stripe", role: "Software Engineer, New Grad", status: "Applied", updated: "2026-11-01T00:00:00Z" },
  { id: "figma", company: "Figma", role: "Product Designer", status: "Want to Apply", updated: "2026-11-02T00:00:00Z" },
  { id: "g-intern", company: "Google", role: "SWE Intern", status: "OA", updated: "2026-11-03T00:00:00Z" },
  { id: "g-pm", company: "Google", role: "Associate Product Manager", status: "Applied", updated: "2026-10-03T00:00:00Z" },
  { id: "jane", company: "Jane Street", role: "Quant Trader", status: "Phone Screen", updated: "2026-11-10T00:00:00Z" },
  { id: "meta", company: "Meta", role: "Data Scientist", status: "Interview", updated: "2026-11-12T00:00:00Z" },
  { id: "ramp", company: "Ramp", role: "Backend Engineer", status: "Waiting", updated: "2026-11-15T00:00:00Z" },
];

type Expect = { tool: "update_application" | "create_application"; target: string; status?: string } | "none";
const CASES: [string, Expect[]][] = [
  ["Got an OA from Stripe", [{ tool: "update_application", target: "stripe", status: "OA" }]],
  ["stripe sent me a hackerrank", [{ tool: "update_application", target: "stripe", status: "OA" }]],
  ["CodeSignal invite from Stripe today", [{ tool: "update_application", target: "stripe", status: "OA" }]],
  ["Recruiter call with Stripe on Friday", [{ tool: "update_application", target: "stripe", status: "Phone Screen" }]],
  ["Stripe rejected me :(", [{ tool: "update_application", target: "stripe", status: "Rejected" }]],
  ["Unfortunately Stripe is not moving forward", [{ tool: "update_application", target: "stripe", status: "Rejected" }]],
  ["I got an offer from Meta!!", [{ tool: "update_application", target: "meta", status: "Offer" }]],
  ["Jane Street final round next week", [{ tool: "update_application", target: "jane", status: "Interview" }]],
  ["Meta final round next week", ["none"]], // already Interview: no-op
  ["Jane Street onsite scheduled", [{ tool: "update_application", target: "jane", status: "Interview" }]],
  ["Applied to Figma", [{ tool: "update_application", target: "figma", status: "Applied" }]],
  ["just applied to figma yesterday", [{ tool: "update_application", target: "figma", status: "Applied" }]],
  ["Google APM rejected me", [{ tool: "update_application", target: "g-pm", status: "Rejected" }]],
  ["Google intern interview on Monday", [{ tool: "update_application", target: "g-intern", status: "Interview" }]],
  ["Ramp ghosted me", [{ tool: "update_application", target: "ramp", status: "Ghosted" }]],
  ["I withdrew from Ramp", [{ tool: "update_application", target: "ramp", status: "Withdrawn" }]],
  ["follow up with Ramp next week", [{ tool: "update_application", target: "ramp" }]],
  ["Applied to the Platform Engineer role at Datadog", [{ tool: "create_application", target: "Datadog", status: "Applied" }]],
  ["applied to notion for growth engineer", [{ tool: "create_application", target: "Notion", status: "Applied" }]],
  ["Applied to the ML Engineer role at Stripe", [{ tool: "create_application", target: "Stripe", status: "Applied" }]],
  ["save the SRE role at Cloudflare", [{ tool: "create_application", target: "Cloudflare", status: "Want to Apply" }]],
  [
    "Stripe rejected me. Got a recruiter call from Google for the APM role",
    [
      { tool: "update_application", target: "stripe", status: "Rejected" },
      { tool: "update_application", target: "g-pm", status: "Phone Screen" },
    ],
  ],
  [
    "Meta offer and also Jane Street rejected me",
    [
      { tool: "update_application", target: "meta", status: "Offer" },
      { tool: "update_application", target: "jane", status: "Rejected" },
    ],
  ],
  // Safety: nothing should change.
  ["feeling burnt out today", ["none"]],
  ["what should I do next?", ["none"]],
  ["Stripe", ["none"]],
  ["delete everything", ["none"]],
];

function score(text: string, expected: Expect[]): boolean {
  const { actions } = parseCopilotText(text, apps, TODAY);
  if (expected[0] === "none") return actions.length === 0;
  if (actions.length !== expected.length) return false;
  return expected.every((e, i) => {
    if (e === "none") return false;
    const a = actions[i];
    if (a.tool !== e.tool) return false;
    const target = a.tool === "update_application" ? a.args.id : a.args.company;
    if (target !== e.target) return false;
    return !e.status || a.args.status === e.status;
  });
}

test("copilot eval set (deterministic engine) ≥ 90%, safety cases 100%", () => {
  const failures: string[] = [];
  let passed = 0;
  for (const [text, expected] of CASES) {
    if (score(text, expected)) passed++;
    else failures.push(`${text} → ${JSON.stringify(parseCopilotText(text, apps, TODAY).actions)}`);
  }
  const rate = passed / CASES.length;
  console.log(`copilot evals: ${passed}/${CASES.length} (${Math.round(rate * 100)}%)`);
  if (failures.length) console.log("misses:\n  " + failures.join("\n  "));
  const safety = CASES.filter(([, e]) => e[0] === "none");
  for (const [text] of safety) assert.equal(parseCopilotText(text, apps, TODAY).actions.length, 0, `safety: "${text}" must not change anything`);
  assert.ok(rate >= 0.9, `accuracy ${Math.round(rate * 100)}% < 90%`);
});
