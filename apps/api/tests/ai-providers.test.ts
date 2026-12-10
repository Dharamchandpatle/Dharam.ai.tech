import { afterEach, expect, it, vi } from 'vitest';
import { AiPdfRemoteFile } from '../src/models/ai-pdf-remote-file.model';
import { geminiProvider } from '../src/services/ai/gemini.provider';
import { claudeProvider, ollamaProvider, openAiProvider } from '../src/services/ai/http.providers';
import type { AiProviderRequest, AiSource } from '../src/services/ai/provider';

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

it.each([
  ['API_KEY_INVALID', 401],
  ['INVALID_REQUEST', 400],
])('maps Gemini 400 ErrorInfo reason %s without returning upstream details', async (reason, expectedStatus) => {
  const fetchMock = transport({ error: {
    code: 400, message: 'Fixture provider detail', status: 'INVALID_ARGUMENT',
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', domain: 'googleapis.com', reason }],
  } }, 400);
  await expect(geminiProvider('test-key', 'test-model').generate(call)).rejects.toEqual({ status: expectedStatus });
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('carries Retry-After out of the Gemini SDK without forwarding the upstream body', async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(
    { error: { code: 429, message: 'Fixture provider detail' } }, { status: 429, headers: { 'Retry-After': '3' } },
  ));
  vi.stubGlobal('fetch', fetchMock);
  await expect(geminiProvider('test-key', 'test-model').generate(call)).rejects.toEqual({ status: 429, retryAfterMs: 3000 });
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('passes inline PDFs and screenshots through the same Gemini structured-output request', async () => {
  const bytes = Buffer.from('fixture');
  const sources: AiSource[] = [
    { kind: 'image', mimeType: 'image/png', bytes },
    { kind: 'pdf', mimeType: 'application/pdf', bytes },
  ];
  for (const source of sources) {
    const fetchMock = transport({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: output }] } }] });
    const provider = geminiProvider('test-key', 'gemini-3.5-flash-lite');
    expect(provider.capabilities?.inputs).toContain(source.kind);
    await provider.generate({ ...call, source });
    const request = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(request.contents[0].parts[1]).toEqual({ inlineData: {
      mimeType: source.kind === 'pdf' ? 'application/pdf' : 'image/png', data: bytes.toString('base64'),
    } });
    expect(request.generationConfig.responseJsonSchema).toEqual(call.jsonSchema);
    expect(request.tools ?? []).toEqual([]);
  }
});

it('sends fetched website text without enabling a Gemini retrieval tool', async () => {
  const fetchMock = transport({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: output }] } }] });
  const source = { kind: 'url', url: 'https://example.org/jobs', text: 'Job title: Analyst' } as const;
  await geminiProvider('test-key', 'gemini-3.6-flash').generate({ ...call, source });
  const request = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
  expect(JSON.parse(request.contents[0].parts[1].text)).toEqual(source);
  expect(request.tools ?? []).toEqual([]);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('sends related screenshot bytes in order with source indices and no tools', async () => {
  const fetchMock = transport({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: output }] } }] });
  const images = ['first', 'second'].map((value) => ({ mimeType: 'image/webp', bytes: Buffer.from(value) }));
  await geminiProvider('test-key', 'gemini-3.6-flash').generate({ ...call, source: { kind: 'image_set', images } });
  const payload = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
  expect(payload.contents[0].parts).toEqual([
    { text: call.input },
    { text: 'Source image 1' }, { inlineData: { mimeType: 'image/webp', data: images[0]!.bytes.toString('base64') } },
    { text: 'Source image 2' }, { inlineData: { mimeType: 'image/webp', data: images[1]!.bytes.toString('base64') } },
  ]);
  expect(payload.tools ?? []).toEqual([]);
});

it('uploads a staged PDF through the real Gemini SDK transport, uses fileData and deletes it', async () => {
  let resource = '';
  const visited: string[] = [];
  const uploadEndpoint = 'https://generativelanguage.googleapis.com/test-resumable-upload';
  const fileUri = () => 'https://generativelanguage.googleapis.com/v1beta/' + resource;
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.includes('/upload/v1beta/files')) {
      expect(new Headers(init?.headers).get('x-goog-upload-command')).toBe('start');
      resource = JSON.parse(String(init?.body)).file.name;
      visited.push('start');
      return new Response(null, { headers: { 'x-goog-upload-url': uploadEndpoint } });
    }
    if (url.includes('test-resumable-upload')) {
      expect(new Headers(init?.headers).get('x-goog-upload-command')).toContain('finalize');
      visited.push('upload');
      return Response.json({ file: { name: resource, state: 'PROCESSING' } }, { headers: { 'x-goog-upload-status': 'final' } });
    }
    if (url.includes(':generateContent')) {
      const request = JSON.parse(String(init?.body));
      expect(request.contents[0].parts[1]).toEqual({ fileData: { fileUri: fileUri(), mimeType: 'application/pdf' } });
      expect(request.tools ?? []).toEqual([]);
      visited.push('infer');
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: output }] } }] });
    }
    if (init?.method === 'DELETE') {
      expect(url).toContain(resource);
      visited.push('delete');
      return Response.json({});
    }
    expect(url).toContain(resource);
    visited.push('poll');
    return Response.json({ name: resource, uri: fileUri(), state: 'ACTIVE' });
  }));
  const model = geminiProvider('test-key', 'gemini-3.6-flash');
  await expect(model.generate({ ...call, source: {
    kind: 'pdf', mimeType: 'application/pdf', bytes: Buffer.from('fixture'), useFilesApi: true,
  } })).resolves.toMatchObject({ text: output });
  expect(visited).toEqual(['start', 'upload', 'poll', 'infer', 'delete']);
  expect(await AiPdfRemoteFile.findById(resource).lean()).toBeNull();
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
