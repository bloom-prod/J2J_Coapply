import { buildCoachPrompt, DEFAULT_COACH_TONE, fallbackCoachLine, type CoachTone } from "@/lib/coach-tone";

interface UserApps {
  name: string;
  appsToday: number;
  tone: CoachTone;
}

interface LLMProvider {
  name: string;
  endpoint: string;
  model: string;
  token: string;
}

function getProviders(): LLMProvider[] {
  const providers: LLMProvider[] = [];

  // OpenRouter primary — OpenAI-compatible, reachable via the OPENROUTER_API_KEY.
  const openRouterToken = process.env.OPENROUTER_API_KEY || "";
  if (openRouterToken) {
    providers.push({
      name: "OpenRouter",
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      model: "deepseek/deepseek-v4-flash-0731:floor",
      token: openRouterToken,
    });
  }

  return providers;
}

async function callLLM(
  provider: LLMProvider,
  systemPrompt: string,
  userPrompt: string,
  temperature = 1.0,
): Promise<string | null> {
  try {
    const res = await fetch(provider.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${provider.token}`,
      },
      body: JSON.stringify({
        model: provider.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature,
        reasoning: { enabled: true },
      }),
    });

    if (res.status === 429) {
      console.warn(`[${provider.name}] 429 rate limit`);
      return null;
    }

    if (!res.ok) {
      const errBody = await res.text();
      console.error(`[${provider.name}] ${res.status}:`, errBody);
      return null;
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content?.trim() || null;
    if (!content) {
      const finish = data?.choices?.[0]?.finish_reason;
      const usage = data?.usage;
      const reasoning = data?.choices?.[0]?.message?.reasoning;
      console.warn(
        `[${provider.name}] empty content (finish=${finish}, usage=${JSON.stringify(usage)}) reasoning=${reasoning ? reasoning.slice(0, 300) : "none"}`,
      );
    }
    return content;
  } catch (err) {
    console.error(`[${provider.name}] Error:`, err);
    return null;
  }
}

/** Try each provider in order until one succeeds. */
async function callWithFallback(
  systemPrompt: string,
  userPrompt: string,
  temperature = 1.0,
): Promise<string | null> {
  const providers = getProviders();
  console.log("[LLM] callWithFallback — providers available:", providers.map((p) => p.name).join(", ") || "NONE");
  for (const provider of providers) {
    console.log(`[LLM] Trying ${provider.name}...`);
    const result = await callLLM(provider, systemPrompt, userPrompt, temperature);
    if (result) {
      console.log(`[LLM] ${provider.name} succeeded (${result.length} chars)`);
      return result;
    }
    console.warn(`[LLM] ${provider.name} returned null, trying next...`);
  }
  console.error("[LLM] All providers failed — using fallback");
  return null;
}

/**
 * One daily wall message per member, each in that member's own coach tone.
 * (One call per member: a single batched call blows the reasoning model's
 * output budget.)
 */
export async function generateRoasts(users: UserApps[]): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const u of users) result[u.name] = await generateSingleRoast(u.name, u.appsToday, u.tone);
  return result;
}

/** One member's message (also used for milestone regeneration and tone changes). */
export async function generateSingleRoast(name: string, appsToday: number, tone: CoachTone = DEFAULT_COACH_TONE): Promise<string> {
  const fallback = fallbackCoachLine(name, appsToday, tone);
  if (getProviders().length === 0) return fallback;

  const { system, user } = buildCoachPrompt(name, appsToday, tone);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await callWithFallback(system, user);
    if (result) return result;
    console.warn(`[LLM] wall message for "${name}" (${tone}, ${appsToday} apps) attempt ${attempt} failed`);
  }
  return fallback;
}

/** True when an LLM provider is configured (OPENROUTER_API_KEY). */
export const hasLLM = () => getProviders().length > 0;

/**
 * Ask the LLM for a JSON value (copilot extraction). Returns null when no
 * provider is configured, the call fails, or the reply isn't valid JSON.
 */
export async function completeJSON<T>(systemPrompt: string, userPrompt: string): Promise<T | null> {
  if (!hasLLM()) return null;
  const raw = await callWithFallback(systemPrompt, userPrompt, 0.2);
  if (!raw) return null;
  const body = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try {
    return JSON.parse(body) as T;
  } catch {
    const m = body.match(/[\[{][\s\S]*[\]}]/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]) as T;
    } catch {
      return null;
    }
  }
}
