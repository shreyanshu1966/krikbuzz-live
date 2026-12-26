import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAi, OPENROUTER_DEFAULT_MODEL, providerFromEnv } from '../src/index.js';
import { OPENROUTER_URL, openRouterProvider } from '../src/providers.js';

// A stand-in for fetch: each reply is [status, body]; every request is kept.
function fakeFetch(...replies) {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    const [status, body] = replies.length > 1 ? replies.shift() : replies[0];
    return { ok: status >= 200 && status < 300, status, statusText: 'x', json: async () => body };
  };
  return { fetchImpl, requests };
}
const reply = (content, finish = 'stop') => [200, { choices: [{ finish_reason: finish, message: { role: 'assistant', content } }] }];
const aiWith = (fetchImpl, model = OPENROUTER_DEFAULT_MODEL) =>
  createAi({ provider: openRouterProvider({ apiKey: 'test-key', fetchImpl }), model });

const single = {
  innings: 1, over: 3, ballInOver: 4, striker: 'Rohan Desai', nonStriker: 'Kabir Nair', bowler: 'Gokul Anand',
  runsBat: 1, extras: 0, extraType: null, wicketType: null, playerOut: null,
};

test('commentary goes to OpenRouter with the key, the model, and reasoning off', async () => {
  const { fetchImpl, requests } = fakeFetch(reply('Desai nudges Anand away for a single.'));
  const ai = aiWith(fetchImpl);
  assert.equal(ai.provider, 'openrouter');
  assert.match(await ai.commentary(single), /single/);
  const { url, options, body } = requests[0];
  assert.equal(url, OPENROUTER_URL);
  assert.equal(options.headers.Authorization, 'Bearer test-key');
  assert.equal(body.model, 'deepseek/deepseek-v4.1-flash-1214');
  assert.deepEqual(body.reasoning, { effort: 'none' });
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[1].content, /<ball>/);
  assert.equal(body.response_format, undefined);
  assert.ok(body.max_tokens <= 200);
});

test('Ask asks for the JSON schema from providers that support it, with a little reasoning', async () => {
  const { fetchImpl, requests } = fakeFetch(reply(JSON.stringify({ answerable: false, answer: '' })));
  await aiWith(fetchImpl).ask({ innings: [] }, 'Who will win?');
  const { body } = requests[0];
  assert.equal(body.response_format.type, 'json_schema');
  assert.equal(body.response_format.json_schema.strict, true);
  assert.deepEqual(body.response_format.json_schema.schema.required, ['answerable', 'answer']);
  assert.deepEqual(body.provider, { require_parameters: true });
  assert.deepEqual(body.reasoning, { effort: 'low' });
});

test('a rate limit is retried; running out of credit and a cut-off reply are errors', async () => {
  const limited = fakeFetch([429, { error: { code: 429, message: 'Rate limit exceeded' } }], reply(JSON.stringify({ answerable: false, answer: '' })));
  await aiWith(limited.fetchImpl).ask({ innings: [] }, 'x'); // Ask allows one retry
  assert.equal(limited.requests.length, 2);

  const broke = fakeFetch([402, { error: { code: 402, message: 'Insufficient credits' } }]);
  await assert.rejects(aiWith(broke.fetchImpl).commentary(single), /OpenRouter 402: Insufficient credits/);

  const cut = fakeFetch(reply('Desai', 'length'));
  await assert.rejects(aiWith(cut.fetchImpl).commentary(single), /stopped early: length/);

  const inBody = fakeFetch([200, { error: { code: 502, message: 'Provider returned error' } }]);
  await assert.rejects(aiWith(inBody.fetchImpl).commentary(single), /OpenRouter 502/);
});

test('the provider comes from the environment, OpenRouter first', () => {
  assert.equal(providerFromEnv({}), null);
  const both = providerFromEnv({ OPENROUTER_API_KEY: 'a', ANTHROPIC_API_KEY: 'b' });
  assert.equal(both.provider.name, 'openrouter');
  assert.equal(both.model, OPENROUTER_DEFAULT_MODEL);
  assert.equal(both.fastModel, OPENROUTER_DEFAULT_MODEL);
  assert.equal(providerFromEnv({ OPENROUTER_API_KEY: 'a', ANTHROPIC_API_KEY: 'b', AI_PROVIDER: 'anthropic' }).provider.name, 'anthropic');
  const picked = providerFromEnv({ OPENROUTER_API_KEY: 'a', OPENROUTER_MODEL: 'big', OPENROUTER_FAST_MODEL: 'small' });
  assert.deepEqual([picked.model, picked.fastModel], ['big', 'small']);
  assert.equal(providerFromEnv({ AI_PROVIDER: 'openrouter' }), null); // chosen, but no key
});
