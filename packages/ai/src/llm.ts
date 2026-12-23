export interface LlmConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
}

export interface ChatMessage {
  role: "system" | "user";
  content: string;
}

export interface ChatResult {
  text: string;
  model: string;
  latencyMs: number;
}

export function llmConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  return {
    apiKey: env.OPENAI_API_KEY || undefined,
    baseUrl: env.OPENAI_BASE_URL || "https://api.openai.com/v1",
    model: env.OPENAI_MODEL || "gpt-4o-mini",
    timeoutMs: 8000,
  };
}

export function isLlmConfigured(config: LlmConfig = llmConfigFromEnv()): boolean {
  return Boolean(config.apiKey);
}

/**
 * Minimal OpenAI-compatible chat completion call. Returns null on any failure
 * so callers can switch to the deterministic explainer without surfacing errors.
 */
export async function chatCompletion(
  messages: ChatMessage[],
  config: LlmConfig = llmConfigFromEnv(),
): Promise<ChatResult | null> {
  if (!config.apiKey) return null;
  const baseUrl = (config.baseUrl ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = config.model ?? "gpt-4o-mini";
  const started = Date.now();
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 420,
        messages,
      }),
      signal: AbortSignal.timeout(config.timeoutMs ?? 8000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      model?: string;
    };
    const text = json.choices?.[0]?.message?.content?.trim();
    if (!text) return null;
    return { text, model: json.model ?? model, latencyMs: Date.now() - started };
  } catch {
    return null;
  }
}
