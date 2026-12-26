/** Turn a markdown reply into sentences that sound right when read aloud. */
export function speechText(text: string): string {
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, ' Code block skipped. ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(?:\s*\[\d+(?:\s*,\s*\d+)*\])+/g, '')          // citations
    .replace(/https?:\/\/(?:www\.)?([^\s/)]+)\S*/g, '$1')     // say the site, not the path
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*\n?/gm, '')           // table rules, dividers
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row: string) => row.split('|').map((c) => c.trim()).filter(Boolean).join(', '))
    .replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\W|$)/g, '$1$2')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .replace(/([^\s.!?:;,])[ \t]*\n+/g, '$1. ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Browsers cut off long utterances, so speak in sentence-sized pieces. */
export function speechChunks(text: string, max = 200): string[] {
  const out: string[] = [];
  let cur = '';
  for (const s of text.match(/[^.!?\u0964\u3002]+(?:[.!?\u0964\u3002]+|$)\s*/g) ?? []) {
    for (const piece of s.length > max ? s.match(new RegExp(`.{1,${max}}(?:\\s|$)|\\S{${max}}`, 'g')) ?? [s] : [s]) {
      if (cur && cur.length + piece.length > max) { out.push(cur.trim()); cur = ''; }
      cur += piece;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
