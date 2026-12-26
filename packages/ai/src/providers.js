import Anthropic from '@anthropic-ai/sdk';

// How a prompt reaches a model. The AI jobs (ai.js) don't care which provider answers: each
// provider takes the same request and returns the reply's text, or throws. A reply that didn't
// finish normally (cut off, refused, broke the schema) always throws, so it is never used.
//
// request: { model, system, prompt, schema, maxTokens, timeoutMs, retries, fast }
//   schema: a JSON schema the reply must follow, or null for plain text
//   fast:   a short, simple job (commentary, chat check, summary): no reasoning at all

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
// DeepSeek V4.1 Flash, the 14 Dec 2026 release, pinned so it can't change under us.
// $0.02 in and $0.10 out per million tokens (December 2026).
export const OPENROUTER_DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-6';
export const ANTHROPIC_DEFAULT_FAST_MODEL = 'claude-haiku-5-5';

// Worth trying again: rate limited, timed out, or the provider behind OpenRouter failed.
const RETRY = new Set([408, 429, 500, 502, 503, 524, 529]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// OpenRouter's chat completions API (OpenAI-style). fetchImpl can be swapped in tests.
export function openRouterProvider({ apiKey, fetchImpl = fetch }) {
  return {
    name: 'openrouter',
    async send({ model, system, prompt, schema, maxTokens, timeoutMs, retries = 0, fast }) {
      const body = {
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
        max_tokens: maxTokens,
        // DeepSeek reasons at high effort unless told otherwise, and reasoning is billed as
        // output. Short jobs need none; Ask gets a little.
        reasoning: { effort: fast ? 'none' : 'low' },
        ...(schema && {
          response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema } },
          // Only providers that really support the schema; otherwise it would be a hint.
          provider: { require_parameters: true },
        }),
      };
      for (let attempt = 0; ; attempt += 1) {
        const response = await fetchImpl(OPENROUTER_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'X-OpenRouter-Title': 'Krikbuzz Live' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.error) {
          const status = response.ok ? data.error?.code : response.status;
          if (RETRY.has(status) && attempt < retries) {
            await sleep(500 * 2 ** attempt);
            continue;
          }
          // 402 means the OpenRouter credit has run out.
          throw new Error(`OpenRouter ${status}: ${data.error?.message ?? response.statusText}`);
        }
        const choice = data.choices?.[0];
        if (choice?.finish_reason !== 'stop') throw new Error(`The AI stopped early: ${choice?.finish_reason ?? 'no reply'}`);
        return String(choice.message?.content ?? '').trim();
      }
    },
  };
}

// Anthropic's Messages API, through its SDK. client can be swapped in tests.
export function anthropicProvider({ client }) {
  return {
    name: 'anthropic',
    async send({ model, system, prompt, schema, maxTokens, timeoutMs, retries = 0, fast }) {
      const haiku = model.startsWith('claude-haiku');
      const response = await client.beta.messages.create(
        {
          model,
          max_tokens: maxTokens,
          // If the model declines a request, the API retries it on a suitable fallback model.
          // Haiku has no server-side fallback (the option is refused), so a decline there is
          // thrown below and the caller's plain fallback is used.
          ...(!haiku && { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
          // On Haiku, thinking is switched off (allowed at low effort) for the short jobs.
          ...(haiku && fast && { thinking: { type: 'disabled' } }),
          system,
          messages: [{ role: 'user', content: prompt }],
          output_config: { effort: 'low', ...(schema && { format: { type: 'json_schema', schema } }) },
        },
        { timeout: timeoutMs, maxRetries: retries },
      );
      if (response.stop_reason !== 'end_turn') throw new Error(`The AI stopped early: ${response.stop_reason}`);
      return response.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
    },
  };
}

// Picks the provider from the environment: AI_PROVIDER if set, else whichever key is there,
// OpenRouter first. Returns null with no key: the app then runs without AI.
export function providerFromEnv(env = process.env) {
  const choice = env.AI_PROVIDER || (env.OPENROUTER_API_KEY ? 'openrouter' : env.ANTHROPIC_API_KEY ? 'anthropic' : 'none');
  if (choice === 'openrouter' && env.OPENROUTER_API_KEY) {
    const model = env.OPENROUTER_MODEL || OPENROUTER_DEFAULT_MODEL;
    return { provider: openRouterProvider({ apiKey: env.OPENROUTER_API_KEY }), model, fastModel: env.OPENROUTER_FAST_MODEL || model };
  }
  if (choice === 'anthropic' && env.ANTHROPIC_API_KEY) {
    return {
      provider: anthropicProvider({ client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }) }),
      model: env.AI_MODEL || ANTHROPIC_DEFAULT_MODEL,
      fastModel: env.AI_FAST_MODEL || ANTHROPIC_DEFAULT_FAST_MODEL,
    };
  }
  return null;
}
