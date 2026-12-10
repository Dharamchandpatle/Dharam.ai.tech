import { GoogleGenAI, UrlRetrievalStatus, type Part } from '@google/genai';
import { retryAfterMs, type AiProvider, type AiSource } from './provider';
import { withGeminiPdfFile } from './gemini-pdf-files';

const documentedModels = new Set(['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash']);

function isInvalidApiKey(error: unknown) {
  if (!(error instanceof Error) || error.message.length > 16_384) return false;
  try {
    const { error: problem } = JSON.parse(error.message) as {
      error?: { details?: Array<{ '@type'?: string; reason?: string; domain?: string } | null> };
    };
    return Array.isArray(problem?.details) && problem.details.some((detail) =>
      detail?.['@type'] === 'type.googleapis.com/google.rpc.ErrorInfo'
      && detail.domain === 'googleapis.com' && detail.reason === 'API_KEY_INVALID');
  } catch {
    return false;
  }
}

export function geminiCapabilities(model: string): AiProvider['capabilities'] {
  const name = model.replace(/^models\//, '');
  if (documentedModels.has(name)) {
    return { structuredOutput: true, inputs: ['text', 'url', 'image', 'image_set', 'pdf'], pdfFiles: true,
      urlContext: true, urlContextStructured: name === 'gemini-3.8-flash' };
  }
}

function inlinePart(source: { mimeType: string; bytes: Buffer }): Part {
  return { inlineData: { mimeType: source.mimeType, data: source.bytes.toString('base64') } };
}

function sourceParts(source: AiSource): Part[] {
  if (source.kind === 'text' || source.kind === 'url') return [{ text: JSON.stringify(source) }];
  if (source.kind === 'image_set') return source.images.flatMap((image, index) => [
    { text: 'Source image ' + (index + 1) }, inlinePart(image),
  ]);
  return [inlinePart(source)];
}

export function geminiProvider(apiKey: string, model: string): AiProvider {
  const client = new GoogleGenAI({ apiKey, vertexai: false, httpOptions: { retryOptions: { attempts: 1 } } });
  let filesClient: GoogleGenAI | undefined;
  return {
    name: 'gemini',
    model,
    capabilities: geminiCapabilities(model),
    async generate(request) {
      const source = request.source;
      const context = request.urlContext;
      const extra: Part[] = source?.kind === 'pdf' && source.links?.length
        ? [{ text: JSON.stringify({ pdfLinkAnnotations: source.links }) }] : [];
      const infer = async (parts: Part[]) => {
        let responseFailure: { status: number; retryAfterMs?: number } | undefined;
        try {
          return await client.models.generateContent({
            model,
            contents: [{ role: 'user', parts: [{ text: request.input }, ...parts, ...extra] }],
            config: {
              systemInstruction: request.systemInstruction,
              ...(!context?.retrieveOnly && { responseMimeType: 'application/json', responseJsonSchema: request.jsonSchema }),
              maxOutputTokens: request.maxOutputTokens,
              abortSignal: request.signal,
              httpOptions: { fetch: async (input, init) => {
                const response = await fetch(input, init);
                if (!response.ok) responseFailure = { status: response.status, retryAfterMs: retryAfterMs(response.headers) };
                return response;
              } },
              tools: context ? [{ urlContext: {} }] : [],
              automaticFunctionCalling: { disable: true },
              automaticContinuation: false,
            },
          });
        } catch (error) {
          if (responseFailure?.status === 400 && isInvalidApiKey(error)) throw { status: 401 };
          if (responseFailure) throw responseFailure;
          throw error;
        }
      };
      let result;
      if (context) {
        result = await infer([{ text: context.address }]);
      } else if (source?.kind === 'pdf' && source.useFilesApi) {
        filesClient ??= new GoogleGenAI({ apiKey, vertexai: false, httpOptions: { timeout: 15_000, retryOptions: { attempts: 1 } } });
        try {
          result = await withGeminiPdfFile(filesClient.files, source.bytes, request.signal, (fileUri) =>
            infer([{ fileData: { fileUri, mimeType: 'application/pdf' } }]));
        } catch (error) {
          if (isInvalidApiKey(error)) throw { status: 401 };
          throw error;
        }
      } else result = await infer(source ? sourceParts(source) : []);
      const candidate = result.candidates?.[0];
      const usage = result.usageMetadata;
      const urls = candidate?.urlContextMetadata?.urlMetadata ?? [];
      const retrieved = urls[0];
      const urlRetrieval = !context ? undefined
        : urls.some(({ urlRetrievalStatus }) => urlRetrievalStatus === UrlRetrievalStatus.URL_RETRIEVAL_STATUS_PAYWALL
          || urlRetrievalStatus === UrlRetrievalStatus.URL_RETRIEVAL_STATUS_UNSAFE) ? 'restricted'
        : urls.length === 1 && retrieved?.urlRetrievalStatus === UrlRetrievalStatus.URL_RETRIEVAL_STATUS_SUCCESS
          && retrieved.retrievedUrl && URL.canParse(retrieved.retrievedUrl) && new URL(retrieved.retrievedUrl).href === context.address
          ? 'success' : 'failed';
      const output = candidate?.finishReason === 'STOP' && !result.functionCalls?.length ? result.text : undefined;
      return {
        text: urlRetrieval === 'failed' || urlRetrieval === 'restricted' ? undefined
          : context?.retrieveOnly && output !== undefined ? JSON.stringify({ text: output }) : output,
        urlRetrieval,
        tokens: usage && { input: usage.promptTokenCount, output: usage.candidatesTokenCount, total: usage.totalTokenCount },
      };
    },
  };
}
