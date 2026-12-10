import { ERROR_CODES, type AiImportOptions, type AiImportRouting, type AiImportSourceKind } from '@jobsetu/shared';
import type { Env } from '../../config/env';
import { ApiError } from '../../utils/api-error';
import { geminiCapabilities } from './gemini.provider';
import type { SourcePart } from './universal-source';

function complexity(kind: AiImportSourceKind, parts: SourcePart[]) {
  if (kind === 'pdf' || parts.some(({ source }) => source.kind === 'pdf')) return 'PDF pages can contain scanned text and recruitment tables.';
  if (parts.some(({ source }) => source.kind === 'image_set' && (source.images.length > 1 || source.images.some(({ bytes }) => bytes.length > 1_000_000)))) {
    return 'The screenshot batch has multiple or detailed images.';
  }
  if (parts.length > 1) return 'The source contains multiple data sections.';
  const source = parts[0]?.source;
  if (source?.kind !== 'text' && source?.kind !== 'url') return;
  const value = source.text;
  if (value.length > 6000) return 'The prepared source exceeds 6,000 characters.';
  if ((value.match(/^(?:job title|position|post name|role|designation)\s*:/gim)?.length ?? 0) > 1) return 'The source names multiple positions.';
  if ((value.match(/\b(?:vacanc(?:y|ies)|eligibility|qualification|requisition|reservation)\b/gi)?.length ?? 0) >= 4) {
    return 'The source has several recruitment or eligibility markers.';
  }
}

export function routeImportModel(settings: Env, requested: AiImportOptions['mode'], kind: AiImportSourceKind, parts: SourcePart[]) {
  const reason = complexity(kind, parts);
  const effective = requested === 'automatic' ? reason ? 'smart' : 'fast' : requested;
  const supports = (model: string) => {
    const capabilities = geminiCapabilities(model);
    return capabilities?.structuredOutput && capabilities.inputs.includes('text')
      && parts.every(({ source }) => capabilities.inputs.includes(source.kind)
        && (source.kind !== 'pdf' || !source.useFilesApi || capabilities.pdfFiles));
  };
  const fast = supports(settings.AI_IMPORT_FAST_MODEL) ? settings.AI_IMPORT_FAST_MODEL : undefined;
  const smart = supports(settings.AI_IMPORT_SMART_MODEL) ? settings.AI_IMPORT_SMART_MODEL : undefined;
  if (effective === 'smart' && smart) return { model: smart, routing: {
    mode: 'smart', reason: requested === 'smart' ? 'Smart mode was selected.' : reason!,
  } satisfies AiImportRouting, fallback: requested === 'automatic' && fast !== smart ? fast : undefined };
  if (fast && (requested !== 'smart')) return { model: fast, routing: {
    mode: 'fast', reason: effective === 'smart' ? 'A supported Smart model is unavailable. Automatic used Fast.' :
      requested === 'fast' ? 'Fast mode was selected.' : 'The source fits the Fast extraction strategy.',
  } satisfies AiImportRouting, fallback: undefined };
  throw new ApiError(503, ERROR_CODES.AI_NOT_CONFIGURED, effective === 'smart'
    ? 'A supported Smart model is unavailable. Choose Fast or Automatic.'
    : 'The configured Fast model does not support this source and structured output.');
}
