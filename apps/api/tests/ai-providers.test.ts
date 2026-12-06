import { afterEach, expect, it, vi } from 'vitest';
import { geminiProvider } from '../src/services/ai/gemini.provider';
import { claudeProvider, ollamaProvider, openAiProvider } from '../src/services/ai/http.providers';
import type { AiProviderRequest } from '../src/services/ai/provider';

afterEach(() => vi.unstubAllGlobals());

const call: AiProviderRequest = {
  systemInstruction: 'Return a structured result.',
  input: '{"sourceText":"sample"}',
  jsonSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'], additionalProperties: false },
  maxOutputTokens: 100,
  signal: new AbortController().signal,
};
const output = '{"title":"Analyst"}';

function transport(body: object, status = 200) {
  const mockedFetch = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
  vi.stubGlobal('fetch', mockedFetch);
  return mockedFetch;
}

it('sends a JSON schema and system instruction through the Gemini SDK without enabling tools', async () => {
  const fetchMock = transport({
    candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: output }] } }],
    usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4, totalTokenCount: 15 },
  });
  const result = await geminiProvider('test-key', 'test-model').generate(call);
  expect(result).toEqual({ text: output, tokens: { input: 9, output: 4, total: 15 } });
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(String(url)).toContain('generativelanguage.googleapis.com');
  expect(JSON.parse(String(init?.body))).toMatchObject({
    contents: [{ role: 'user', parts: [{ text: call.input }] }],
    systemInstruction: { parts: [{ text: call.systemInstruction }] },
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: call.jsonSchema, maxOutputTokens: 100 },
  });
  expect(JSON.parse(String(init?.body)).tools ?? []).toEqual([]);
});

it('leaves Gemini SDK retries to the shared service', async () => {
  const fetchMock = transport({ error: { code: 503, message: 'Unavailable', status: 'UNAVAILABLE' } }, 503);
  await expect(geminiProvider('test-key', 'test-model').generate(call)).rejects.toMatchObject({ status: 503 });
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('requests strict JSON from OpenAI Responses without storing or attaching tools', async () => {
  const fetchMock = transport({
    status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: output }] }],
    usage: { input_tokens: 9, output_tokens: 4, total_tokens: 13 },
  });
  expect(await openAiProvider('test-key', 'test-model').generate(call))
    .toEqual({ text: output, tokens: { input: 9, output: 4, total: 13 } });
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(url).toBe('https://api.openai.com/v1/responses');
  expect(init).toMatchObject({ redirect: 'error', signal: call.signal });
  const payload = JSON.parse(String(init?.body));
  expect(payload).toMatchObject({
    store: false, instructions: call.systemInstruction, input: [{ role: 'user', content: call.input }],
    text: { format: { type: 'json_schema', strict: true, schema: call.jsonSchema } },
  });
  expect(payload.tools).toBeUndefined();
});

it('uses Claude Messages structured output configuration and maps its token counts', async () => {
  const fetchMock = transport({
    stop_reason: 'end_turn', content: [{ type: 'text', text: output }], usage: { input_tokens: 9, output_tokens: 4 },
  });
  expect(await claudeProvider('test-key', 'test-model').generate(call)).toEqual({ text: output, tokens: { input: 9, output: 4 } });
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(url).toBe('https://api.anthropic.com/v1/messages');
  const payload = JSON.parse(String(init?.body));
  expect(payload).toMatchObject({ system: call.systemInstruction, output_config: { format: { type: 'json_schema', schema: call.jsonSchema } } });
  expect(payload.tools).toBeUndefined();
});

it('rejects an over-limit HTTP provider response before validating its envelope', async () => {
  transport({ status: 'completed', output: [], padding: 'x'.repeat(2 * 1024 * 1024) });
  await expect(openAiProvider('test-key', 'test-model').generate(call)).rejects.toMatchObject({ code: 'AI_INVALID_OUTPUT' });
});

it('uses Ollama local chat with a token bound, disables streaming and rejects truncated output', async () => {
  const fetchMock = transport({ done: true, done_reason: 'length', message: { content: output }, prompt_eval_count: 9, eval_count: 4 });
  expect(await ollamaProvider('http://127.0.0.1:11434', 'test-model').generate(call))
    .toEqual({ text: undefined, tokens: { input: 9, output: 4 } });
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(url).toBe('http://127.0.0.1:11434/api/chat');
  const payload = JSON.parse(String(init?.body));
  expect(payload).toMatchObject({
    messages: [{ role: 'system', content: call.systemInstruction }, { role: 'user', content: call.input }],
    format: call.jsonSchema, stream: false, options: { num_predict: 100 },
  });
  expect(payload.tools).toBeUndefined();
});
