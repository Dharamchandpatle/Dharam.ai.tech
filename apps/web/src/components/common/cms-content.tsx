import { cmsDestination, cmsHttps, mediaPathSchema } from '@jobsetu/shared';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { Link } from 'react-router';
import { mediaUrl } from '@/lib/media';

export function CmsLink({ href, children, ...props }: ComponentPropsWithoutRef<'a'> & { href: string }) {
  return href.startsWith('/') ? <Link to={href} {...props}>{children}</Link> :
    <a href={href} target="_blank" rel={props.rel ?? 'noopener noreferrer'} {...props}>{children}</a>;
}

const inlinePattern = /(!?\[([^\]\n]{0,200})\]\(([^\s()]{1,500})\)|\*\*([^*\n]+)\*\*|`([^`\n]+)`|\*([^*\n]+)\*)/gu;
const contentPath = /^\/(?:jobs|companies|articles|hiring-updates)\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

function inline(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(inlinePattern)) {
    const index = match.index;
    tokens.push(text.slice(end, index));
    const [raw, , title, destination, bold, code, italics] = match;
    end = index + raw.length;
    if (bold) tokens.push(<strong key={index}>{bold}</strong>);
    else if (code) tokens.push(<code key={index} className="rounded bg-muted px-1">{code}</code>);
    else if (italics) tokens.push(<em key={index}>{italics}</em>);
    else if (destination && raw.startsWith('!') && (cmsHttps.safeParse(destination).success || mediaPathSchema.safeParse(destination).success)) {
      tokens.push(<img key={index} src={mediaUrl(destination)} alt={title ?? ''} loading="lazy" className="my-3 block max-w-full rounded-lg" />);
    } else if (destination && !raw.startsWith('!') && (cmsDestination.safeParse(destination).success || contentPath.test(destination))) {
      tokens.push(<CmsLink key={index} href={destination} className="break-words font-medium text-primary underline underline-offset-4">{title}</CmsLink>);
    } else tokens.push(raw);
  }
  tokens.push(text.slice(end));
  return tokens;
}

const cells = (line: string) => line.replace(/^\||\|$/g, '').split('|').map((value) => value.trim());
const unordered = /^[-*] +/;
const ordered = /^\d+\. +/;
const tableSeparator = /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/;

/** A bounded Markdown subset rendered as React text and elements. HTML has no execution path. */
export function CmsRichText({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const start = i++;
    if (!line.trim()) continue;
    const heading = /^(#{1,3}) +(.*)/.exec(line);
    if (heading) {
      const Tag = heading[1]?.length === 1 ? 'h2' : heading[1]?.length === 2 ? 'h3' : 'h4';
      blocks.push(<Tag key={start} className="text-lg font-semibold sm:text-xl">{inline(heading[2] ?? '')}</Tag>);
    } else if (line.startsWith('```')) {
      const code: string[] = [];
      while (i < lines.length && !lines[i]?.startsWith('```')) code.push(lines[i++]!);
      if (i < lines.length) i++;
      blocks.push(<pre key={start} tabIndex={0} className="overflow-x-auto rounded-lg bg-muted p-4 text-sm"><code>{code.join('\n')}</code></pre>);
    } else if (unordered.test(line) || ordered.test(line)) {
      const numeric = ordered.test(line);
      const marker = numeric ? ordered : unordered;
      const items = [line.replace(marker, '')];
      while (i < lines.length && marker.test(lines[i]!)) items.push(lines[i++]!.replace(marker, ''));
      const Tag = numeric ? 'ol' : 'ul';
      blocks.push(<Tag key={start} className={`${numeric ? 'list-decimal' : 'list-disc'} space-y-1 pl-6`}>{items.map((value, index) => <li key={index}>{inline(value)}</li>)}</Tag>);
    } else if (line.includes('|') && tableSeparator.test(lines[i] ?? '')) {
      i++;
      const headers = cells(line);
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.includes('|')) rows.push(cells(lines[i++]!));
      blocks.push(<div key={start} className="relative overflow-x-auto rounded-lg border" tabIndex={0}>
        <table className="w-full text-left text-sm">
          <thead className="bg-muted"><tr>{headers.map((value, index) => <th scope="col" className="p-2" key={index}>{inline(value)}</th>)}</tr></thead>
          <tbody className="divide-y">{rows.map((row, index) => <tr key={index}>{headers.map((_, column) => <td className="p-2" key={column}>{inline(row[column] ?? '')}</td>)}</tr>)}</tbody>
        </table>
      </div>);
    } else {
      const text = [line];
      while (i < lines.length && lines[i]!.trim() && !/^(?:#{1,3} |```)/.test(lines[i]!) && !unordered.test(lines[i]!) && !ordered.test(lines[i]!)
        && !(lines[i]!.includes('|') && tableSeparator.test(lines[i + 1] ?? ''))) text.push(lines[i++]!);
      blocks.push(<p key={start} className="whitespace-pre-line break-words">{inline(text.join('\n'))}</p>);
    }
  }
  return <div className="min-w-0 space-y-4 leading-relaxed">{blocks}</div>;
}
