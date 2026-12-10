import { z } from 'zod';
import { hasBoundedStructure } from '../../utils/bounded-structure';
import { invalidOutput, retryAfterMs, type AiProvider } from './provider';

async function boundedJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw invalidOutput();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2 * 1024 * 1024) {
        await reader.cancel().catch(() => undefined);
        throw invalidOutput();
      }
      text += decoder.decode(value, { stream: true });
    }
    const data: unknown = JSON.parse(text + decoder.decode());
    if (!hasBoundedStructure(data)) throw invalidOutput();
    return data;
  } catch {
    throw invalidOutput();
  } finally {
    reader.releaseLock();
  }
}

async function post<T>(url: string, body: object, headers: Record<string, string>, signal: AbortSignal, schema: z.ZodType<T>) {
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body), signal, redirect: 'error',
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw { status: response.status, retryAfterMs: retryAfterMs(response.headers) };
  }
  const parsed = schema.safeParse(await boundedJson(response));
  if (!parsed.success) throw invalidOutput();
  return parsed.data;
}

const count = z.number().int().nonnegative().optional();
const part = z.object({ type: z.string(), text: z.string().optional() });
const openAiResponse = z.object({
  status: z.string(),
  output: z.array(z.object({ type: z.string(), content: z.array(part).optional() })),
  usage: z.object({ input_tokens: count, output_tokens: count, total_tokens: count }).nullish(),
});

export function openAiProvider(apiKey: string, model: string): AiProvider {
  return {
    name: 'openai',
    model,
    async generate(request) {
      const result = await post('https://api.openai.com/v1/responses', {
        model,
        instructions: request.systemInstruction,
        input: [{ role: 'user', content: request.input }],
        text: { format: { type: 'json_schema', name: 'structured_result', schema: request.jsonSchema, strict: true } },
        max_output_tokens: request.maxOutputTokens,
        store: false,
      }, { Authorization: 'Bearer ' + apiKey }, request.signal, openAiResponse);
      const content = result.output.filter((item) => item.type === 'message').flatMap((item) => item.content ?? []);
      const text = result.status === 'completed' && content.every((item) => item.type === 'output_text')
        ? content.map((item) => item.text ?? '').join('') : undefined;
      const usage = result.usage;
      return { text, tokens: usage ? { input: usage.input_tokens, output: usage.output_tokens, total: usage.total_tokens } : undefined };
    },
  };
}

const claudeResponse = z.object({
  stop_reason: z.string().nullable(),
  content: z.array(part),
  usage: z.object({ input_tokens: count, output_tokens: count }).optional(),
});

export function claudeProvider(apiKey: string, model: string): AiProvider {
  return {
    name: 'claude',
    model,
    async generate(request) {
      const result = await post('https://api.anthropic.com/v1/messages', {
        model,
        system: request.systemInstruction,
        messages: [{ role: 'user', content: request.input }],
        output_config: { format: { type: 'json_schema', schema: request.jsonSchema } },
        max_tokens: request.maxOutputTokens,
      }, { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, request.signal, claudeResponse);
      const text = result.stop_reason === 'end_turn'
        ? result.content.filter((item) => item.type === 'text').map((item) => item.text ?? '').join('') : undefined;
      return { text, tokens: { input: result.usage?.input_tokens, output: result.usage?.output_tokens } };
    },
  };
}

const ollamaResponse = z.object({
  done: z.boolean(),
  done_reason: z.string().optional(),
  message: z.object({ content: z.string() }),
  prompt_eval_count: count,
  eval_count: count,
});

export function ollamaProvider(origin: string, model: string): AiProvider {
  return {
    name: 'ollama',
    model,
    async generate(request) {
      const result = await post(new URL('/api/chat', origin).href, {
        model,
        messages: [{ role: 'system', content: request.systemInstruction }, { role: 'user', content: request.input }],
        format: request.jsonSchema,
        options: { num_predict: request.maxOutputTokens },
        stream: false,
      }, {}, request.signal, ollamaResponse);
      return {
        text: result.done && result.done_reason !== 'length' ? result.message.content : undefined,
        tokens: { input: result.prompt_eval_count, output: result.eval_count },
      };
    },
  };
}
