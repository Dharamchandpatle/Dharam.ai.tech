import { parse, parseFragment, type DefaultTreeAdapterTypes as Html } from 'parse5';
import { hasBoundedStructure } from '../../utils/bounded-structure';
import { assertOutboundUrlSyntax } from '../../utils/outbound-url';

type JsonRecord = Record<string, unknown>;
export const jsonRecord = (value: unknown): JsonRecord | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as JsonRecord : undefined;
export const valuesOf = (value: unknown): unknown[] => Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
export function schemaType(value: unknown, schema: string) {
  return valuesOf(value).some((entry) => entry === schema || entry === 'https://schema.org/' + schema || entry === 'http://schema.org/' + schema);
}
const attr = (node: Html.Element, name: string) => node.attrs.find((entry) => entry.name === name)?.value;
const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();

const noiseTags = new Set(['script', 'style', 'template', 'noscript', 'svg', 'iframe', 'nav', 'footer', 'head', 'aside', 'form']);
const blockTags = new Set(['article', 'main', 'section', 'div', 'p', 'li', 'br', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const noise = /(?:^|[\s_-])(?:breadcrumb|sidebar|cookie-banner|cookie-consent|social-share|newsletter|advertisement-banner|ad-slot|ad-container|sponsored|related-jobs|site-header|site-nav)(?:$|[\s_-])/i;
const isApply = /\b(?:apply(?: now| online| here| for (?:this|the) (?:job|role|position))?|application (?:form|portal|link)|start application|submit application)\b|आवेदन करें/i;
const isHowTo = /\b(?:how to|instructions|deadline|help|guide|faq)\b/i;
export const noAiDirective = (value: string) => /(?:^|[\s,:;])noai(?:$|[\s,;])/i.test(value);

export function visibleHttpLink(value: string, base: string) {
  // eslint-disable-next-line no-control-regex -- Raw control characters are invalid in source links.
  if (!value || value.startsWith('#') || /[{}\\\u0000-\u001f]/u.test(value) || /…|\.{3}$/.test(value)) return null;
  try {
    const address = assertOutboundUrlSyntax(new URL(value, base).href, true);
    if (address.port || address.href.length > 500) return null;
    return address.href;
  } catch {
    return null;
  }
}

function* elements(root: Html.ParentNode) {
  const pending: Html.Node[] = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if ('tagName' in node) yield node;
    if ('childNodes' in node) {
      for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]!);
    }
  }
}

function nodeText(root: Html.ParentNode, limit: number) {
  let output = '';
  const pending: Html.Node[] = [root];
  while (pending.length && output.length < limit) {
    const node = pending.pop()!;
    if ('value' in node) output += ' ' + node.value.slice(0, limit - output.length);
    if ('tagName' in node && noiseTags.has(node.tagName)) continue;
    if ('childNodes' in node) {
      for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]!);
    }
  }
  return normalize(output);
}

/** JSON-LD descriptions often contain HTML. Read text nodes only. */
export function schemaDescription(value: string, limit: number) {
  return nodeText(parseFragment(value.slice(0, 50_000)), limit);
}

function jsonLd(block: string) {
  if (block.length > 160_000) return [];
  try {
    const data: unknown = JSON.parse(block, (key, value: unknown) => {
      if (key === '__proto__' || key === 'prototype' || key === 'constructor') throw new Error('Unsafe JSON key');
      return value;
    });
    if (!hasBoundedStructure(data)) return [];
    const entries = valuesOf(data).slice();
    const flattened: JsonRecord[] = [];
    while (entries.length && flattened.length < 200) {
      const record = jsonRecord(entries.shift());
      if (!record) continue;
      flattened.push(record);
      entries.push(...valuesOf(record['@graph']));
    }
    return flattened;
  } catch {
    return [];
  }
}

function visibleContent(root: Html.ParentNode, address: string, limit: number) {
  const pending: (Html.Node | string)[] = [root];
  const output: string[] = [];
  const applyLinks = new Set<string>();
  let length = 0;
  while (pending.length && length < limit * 2 + 4096) {
    const node = pending.pop()!;
    if (typeof node === 'string') {
      output.push(node);
      length += node.length;
      continue;
    }
    if ('value' in node) pending.push(node.value.replace(/\s+/g, ' '));
    if (!('childNodes' in node)) continue;
    if ('tagName' in node) {
      if (noiseTags.has(node.tagName) || attr(node, 'hidden') !== undefined || attr(node, 'aria-hidden') === 'true'
        || /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attr(node, 'style') ?? '')
        || noise.test((attr(node, 'class') ?? '') + ' ' + (attr(node, 'id') ?? ''))) continue;
      if (blockTags.has(node.tagName)) {
        output.push('\n');
        pending.push('\n');
      }
      if (node.tagName === 'a') {
        const href = attr(node, 'href') ?? '';
        const link = visibleHttpLink(href, address);
        const label = nodeText(node, 180) || attr(node, 'aria-label') || '';
        if (link) {
          pending.push(' ' + link + ' ');
          if (isApply.test(label) && !isHowTo.test(label)) applyLinks.add(link);
        }
        if (/^mailto:[^?\s]{1,254}/i.test(href)) pending.push(' ' + href.slice(7).split('?')[0] + ' ');
      }
      if (node.tagName === 'td' || node.tagName === 'th') pending.push(' ');
    }
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]!);
  }
  const occurrences = new Map<string, number>();
  const joined = output.join('').replace(/[^\S\n]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const cleaned = joined.split('\n').filter((line) => {
    if (!line) return true;
    const seen = occurrences.get(line) ?? 0;
    occurrences.set(line, seen + 1);
    return seen < 2;
  }).join('\n');
  return { text: cleaned.slice(0, limit), truncated: Boolean(pending.length || cleaned.length > limit), applyLinks: [...applyLinks] };
}

export function plainUrlContent(text: string, address: string, limit: number) {
  const compact = text.trim().slice(0, limit);
  const explicitLinks = compact.split('\n').flatMap((line) => isApply.test(line) && !isHowTo.test(line)
    ? [...line.matchAll(/https?:\/\/[^\s<>"']+/ig)].flatMap(([raw]) => {
      const link = visibleHttpLink(raw.replace(/[,.]+$/, ''), address);
      return link ? [link] : [];
    }) : []);
  return { text: compact, truncated: text.trim().length > limit, applyLinks: [...new Set(explicitLinks)], postings: [] as JsonRecord[],
    restricted: false, needsRendering: /\b(?:enable javascript|javascript is required)\b/i.test(compact) };
}

export function inspectUrlHtml(html: string, address: string, limit: number) {
  const document = parse(html, { scriptingEnabled: false });
  const records: JsonRecord[] = [];
  let title = '';
  let main: Html.ParentNode | undefined;
  let blocked = false;
  let password = false;
  for (const element of elements(document)) {
    if (!main && (element.tagName === 'main' || attr(element, 'role') === 'main')) main = element;
    if (element.tagName === 'title') title = nodeText(element, 300);
    if (element.tagName === 'meta' && /^(?:robots|googlebot|jobsetuimporter)$/i.test(attr(element, 'name') ?? '')) {
      blocked ||= noAiDirective(attr(element, 'content') ?? '');
    }
    if (element.tagName === 'input' && attr(element, 'type')?.toLowerCase() === 'password') password = true;
    if (records.length < 200 && element.tagName === 'script' && attr(element, 'type')?.trim().toLowerCase() === 'application/ld+json') {
      const block = element.childNodes.filter((entry): entry is Html.TextNode => 'value' in entry).map(({ value }) => value).join('');
      records.push(...jsonLd(block));
    }
  }
  const visible = visibleContent(main ?? document, address, limit);
  const plain = plainUrlContent(visible.text, address, limit);
  const postings = records.filter((record) => schemaType(record['@type'], 'JobPosting'));
  const restrictionText = /\b(?:verify (?:that )?you are human|checking your browser before accessing|attention required|security check required|subscription required|access denied|enable cookies to continue|sign in to (?:continue|view (?:this|the) (?:page|job)))\b/i;
  const pageStart = visible.text.slice(0, 550);
  // Restricted interstitials may return 200 and must never be offered to URL Context as a workaround.
  blocked ||= restrictionText.test(title) || restrictionText.test(pageStart)
    || (password && !postings.length && /\b(?:sign[ -]?in|log[ -]?in|authenticate)\b/i.test(title + ' ' + pageStart))
    || records.some(({ isAccessibleForFree }) => isAccessibleForFree === false || isAccessibleForFree === 'false');
  return {
    text: visible.text, truncated: visible.truncated, postings,
    applyLinks: [...new Set([...visible.applyLinks, ...plain.applyLinks])],
    restricted: blocked,
    needsRendering: /\b(?:enable javascript|javascript is required|please wait while we load)\b/i.test(title + ' ' + pageStart)
      || (!visible.text && /<script\b/i.test(html)),
  };
}

export type UrlMarkup = ReturnType<typeof inspectUrlHtml>;
