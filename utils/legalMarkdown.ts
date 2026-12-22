export type LegalBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'numbered'; text: string }
  | { type: 'quote'; text: string }
  | { type: 'divider' };

const INLINE_PATTERN = /\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

/** Plain text with markers removed; styled runs are applied by the renderer. */
export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)\s]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1')
    .replace(/[*_`]/g, '');
}

export function inlineRuns(text: string): Array<{ text: string; bold?: boolean; italic?: boolean; mono?: boolean; link?: string }> {
  const runs: Array<{ text: string; bold?: boolean; italic?: boolean; mono?: boolean; link?: string }> = [];
  let last = 0;
  INLINE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_PATTERN.exec(text)) !== null) {
    if (match.index > last) runs.push({ text: text.slice(last, match.index) });
    if (match[1]) runs.push({ text: match[1], bold: true });
    else if (match[2]) runs.push({ text: match[2], italic: true });
    else if (match[3]) runs.push({ text: match[3], italic: true });
    else if (match[4]) runs.push({ text: match[4], mono: true });
    else if (match[5]) runs.push({ text: match[5], link: match[6] });
    last = match.index + match[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs.length ? runs : [{ text }];
}

export function parseLegalMarkdown(source: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  for (const raw of String(source || '').replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      blocks.push({ type: 'divider' });
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      blocks.push({ type: 'quote', text: quote[1] });
      continue;
    }
    const bullet = /^[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      blocks.push({ type: 'bullet', text: bullet[1] });
      continue;
    }
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      blocks.push({ type: 'numbered', text: numbered[1] });
      continue;
    }
    blocks.push({ type: 'paragraph', text: line });
  }
  return blocks;
}
