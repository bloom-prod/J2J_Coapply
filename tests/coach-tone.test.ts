/**
 * Coach tone tests (no DB, no LLM).
 * Run: npx tsx tests/coach-tone.test.ts   (part of `npm test`)
 */
import assert from "node:assert/strict";
import { buildCoachPrompt, COACH_TONES, fallbackCoachLine, parseCoachTone } from "@/lib/coach-tone";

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

console.log("coach tone");

test("parseCoachTone accepts any case and rejects junk", () => {
  assert.equal(parseCoachTone("roast"), "ROAST");
  assert.equal(parseCoachTone("Supportive"), "SUPPORTIVE");
  assert.equal(parseCoachTone("vicious"), null);
  assert.equal(parseCoachTone(undefined), null);
});

test("zero applications are described as zero, never as a milestone to hype", () => {
  for (const t of COACH_TONES) {
    const { user } = buildCoachPrompt("Maya", 0, t);
    assert.match(user, /zero job applications/);
    assert.doesNotMatch(user, /hype|just hit/i);
  }
});

test("count bands: light, solid, outstanding", () => {
  assert.match(buildCoachPrompt("Arjun", 1, "PLAYFUL").user, /1 job application today — a start/);
  assert.match(buildCoachPrompt("Arjun", 6, "PLAYFUL").user, /6 job applications today — a solid day/);
  assert.match(buildCoachPrompt("Arjun", 12, "PLAYFUL").user, /12 job applications today — an outstanding day/);
});

test("every tone carries the guardrails", () => {
  for (const t of COACH_TONES) {
    const { system } = buildCoachPrompt("Maya", 3, t);
    assert.match(system, /Never mention appearance, identity, health/);
    assert.match(system, /job-search effort/);
  }
});

test("tones differ and only ROAST mentions opting in", () => {
  const sys = COACH_TONES.map((t) => buildCoachPrompt("Maya", 3, t).system);
  assert.equal(new Set(sys).size, 3);
  assert.match(sys[2]!, /opted in/);
  assert.doesNotMatch(sys[0]!, /roast/i);
});

test("fallback lines use the name and differ by tone", () => {
  const lines = COACH_TONES.map((t) => fallbackCoachLine("Kai", 0, t));
  for (const l of lines) assert.match(l, /^Kai/);
  assert.equal(new Set(lines).size, 3);
  assert.match(fallbackCoachLine("Kai", 1, "SUPPORTIVE"), /1 job application today/);
});

console.log(`\n${failed ? "✗" : "✓"} ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
