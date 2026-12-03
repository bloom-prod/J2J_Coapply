/**
 * Coach tone: how the daily accountability message (the "wall") talks to a
 * member. Each member picks their own; nobody gets roasted without opting in.
 */
export const COACH_TONES = ["SUPPORTIVE", "PLAYFUL", "ROAST"] as const;
export type CoachTone = (typeof COACH_TONES)[number];
export const DEFAULT_COACH_TONE: CoachTone = "SUPPORTIVE";

export const COACH_TONE_LABELS: Record<CoachTone, { label: string; description: string }> = {
  SUPPORTIVE: { label: "Supportive", description: "Warm encouragement and one concrete next step." },
  PLAYFUL: { label: "Playful", description: "Friendly teasing, like a group chat that believes in you." },
  ROAST: { label: "Roast me", description: "Savage about your effort — never about you as a person." },
};

export function parseCoachTone(v: unknown): CoachTone | null {
  const s = String(v ?? "").toUpperCase();
  return (COACH_TONES as readonly string[]).includes(s) ? (s as CoachTone) : null;
}

/** Guardrails shared by every tone. */
const GUARDRAILS =
  "Only comment on their job-search effort today. Never mention appearance, identity, health, money, family or self-worth, and never suggest they should feel ashamed of who they are. Respond only in English, 1–2 sentences, at least 10 words. No hashtags, emojis or markdown. Use the name exactly as given.";

const SYSTEM: Record<CoachTone, string> = {
  SUPPORTIVE:
    "You are an encouraging accountability coach in a small job-hunting group. Celebrate effort specifically, stay honest about a slow day without guilt-tripping, and when they applied to nothing, suggest one small, concrete action for tomorrow (e.g. 'send two applications before lunch'). " +
    GUARDRAILS,
  PLAYFUL:
    "You are the funny friend in a job-hunting group chat. Tease lightly and affectionately — the kind of joke that makes someone laugh and open the job board, not wince. Big days get over-the-top hype. " +
    GUARDRAILS,
  ROAST:
    "You are a roast comic in a job-hunting accountability group, and this member opted in to be roasted. Be sharp, inventive and genuinely funny about how little (or how much) they applied today — exaggerated comparisons are welcome. On big days, roast them for making everyone else look bad. Punch at the effort, never the person. " +
    GUARDRAILS,
};

function countPhrase(apps: number) {
  return `${apps} job application${apps === 1 ? "" : "s"}`;
}

/** Prompt pair for one member's daily message. Pure, so it can be unit tested. */
export function buildCoachPrompt(name: string, appsToday: number, tone: CoachTone): { system: string; user: string } {
  let situation: string;
  if (appsToday === 0) situation = `"${name}" has sent zero job applications today.`;
  else if (appsToday < 5) situation = `"${name}" has sent ${countPhrase(appsToday)} today — a start, but light.`;
  else if (appsToday < 10) situation = `"${name}" has sent ${countPhrase(appsToday)} today — a solid day.`;
  else situation = `"${name}" has sent ${countPhrase(appsToday)} today — an outstanding day.`;
  return { system: SYSTEM[tone], user: `${situation} Write their message for today's group wall.` };
}

/** Used when no LLM is configured or every attempt fails. */
export function fallbackCoachLine(name: string, appsToday: number, tone: CoachTone): string {
  const n = countPhrase(appsToday);
  if (tone === "ROAST") {
    if (appsToday === 0) return `${name}, zero applications today. Your resume has filed a missing-persons report.`;
    if (appsToday >= 10) return `${name}, ${n}? Save some jobs for the rest of the group.`;
    return `${name}, ${n}. The job market noticed. Barely.`;
  }
  if (tone === "PLAYFUL") {
    if (appsToday === 0) return `${name}, the job board misses you. Two applications tomorrow and we'll call it even.`;
    if (appsToday >= 10) return `${name} just sent ${n}. Somebody stop them (please don't).`;
    return `${name}, ${n} down — the momentum is real, keep it rolling.`;
  }
  if (appsToday === 0) return `${name}, no applications yet today — try sending two before lunch tomorrow.`;
  if (appsToday >= 10) return `${name}, ${n} today. That's a huge push — be proud of it.`;
  return `${name}, ${n} today. Every one is a real shot — keep going.`;
}
