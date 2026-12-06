import { GoogleGenAI } from '@google/genai';
import type { AiProvider } from './provider';

export function geminiProvider(apiKey: string, model: string): AiProvider {
  const client = new GoogleGenAI({ apiKey, vertexai: false, httpOptions: { retryOptions: { attempts: 1 } } });
  return {
    name: 'gemini',
    model,
    async generate(request) {
      const result = await client.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: request.input }] }],
        config: {
          systemInstruction: request.systemInstruction,
          responseMimeType: 'application/json',
          responseJsonSchema: request.jsonSchema,
          maxOutputTokens: request.maxOutputTokens,
          abortSignal: request.signal,
          tools: [],
          automaticFunctionCalling: { disable: true },
          automaticContinuation: false,
        },
      });
      const candidate = result.candidates?.[0];
      const usage = result.usageMetadata;
      return {
        text: candidate?.finishReason === 'STOP' && !result.functionCalls?.length ? result.text : undefined,
        tokens: usage && { input: usage.promptTokenCount, output: usage.candidatesTokenCount, total: usage.totalTokenCount },
      };
    },
  };
}
