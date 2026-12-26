import { inflateRawSync } from 'node:zlib';
import { decodeEntities } from './searxng';

const MAX_CHUNK_CHARS = 900;
const OVERLAP_CHARS = 120;
const BM25_K1 = 1.5;
const BM25_B = 0.75;

export async function extractText(buffer: Buffer, mimeType: string, filename: string): Promise<string> {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (mimeType === 'application/pdf' || ext === 'pdf') {
    // pdf-parse v2 uses a class-based API: new PDFParse({ data }).getText()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { PDFParse } = (await import('pdf-parse')) as any;
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      return result.text ?? '';
    } finally {
      // The parser holds the PDF in memory; release it even when parsing throws.
      await parser.destroy().catch(() => {});
    }
  }
  if (ext === 'docx') return docxText(buffer);
  return buffer.toString('utf-8');
}

const MAX_DOCX_XML = 30 * 1024 * 1024;

/** Pull the text out of a Word file: a zip holding word/document.xml. */
export function docxText(zip: Buffer): string {
  // Find the end-of-directory record, then walk the file list to our entry.
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('not a docx file');
  let p = zip.readUInt32LE(eocd + 16);
  for (let i = zip.readUInt16LE(eocd + 10); i > 0 && zip.readUInt32LE(p) === 0x02014b50; i--) {
    const nameLen = zip.readUInt16LE(p + 28);
    if (zip.toString('utf-8', p + 46, p + 46 + nameLen) === 'word/document.xml') {
      const local = zip.readUInt32LE(p + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(p + 20));
      // The output cap stops a tiny file from unpacking into gigabytes.
      const xml = (zip.readUInt16LE(p + 10) === 0 ? data : inflateRawSync(data, { maxOutputLength: MAX_DOCX_XML })).toString('utf-8');
      return decodeEntities(
        xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*>/g, '\n').replace(/<\/w:p>/g, '\n\n').replace(/<[^>]+>/g, ''),
      ).trim();
    }
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  throw new Error('docx has no document text');
}

export function chunkText(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\n{2,}/).map(p => p.trim()).filter(p => p.length > 0);
  const chunks: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    if (!current) {
      current = para;
      continue;
    }
    if (current.length + 2 + para.length <= MAX_CHUNK_CHARS) {
      current += '\n\n' + para;
    } else {
      chunks.push(current);
      const tail = current.slice(-OVERLAP_CHARS).trimStart();
      current = tail ? tail + '\n\n' + para : para;
    }
  }
  if (current.trim()) chunks.push(current.trim());

  // Hard-split any chunk that still exceeds limit
  const result: string[] = [];
  for (const c of chunks) {
    if (c.length <= MAX_CHUNK_CHARS) {
      result.push(c);
    } else {
      for (let i = 0; i < c.length; i += MAX_CHUNK_CHARS - OVERLAP_CHARS) {
        const slice = c.slice(i, i + MAX_CHUNK_CHARS).trim();
        if (slice.length >= 20) result.push(slice);
      }
    }
  }

  return result.filter(c => c.trim().length >= 20);
}

const STOPWORDS = new Set(('a an and are as at be by can could did do does for from had has have how i if in is it its '
  + 'me my of on or our please should so tell that the their them then there these this to us was we were what when '
  + 'where which who why will with would you your').split(' '));

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    // Keep letters, marks and digits from every script, not just English.
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(t => t.length >= 2 && !STOPWORDS.has(t));
}

export interface ScoredChunk {
  id: number;
  document_id: number;
  filename: string;
  content: string;
  score: number;
}

export function bm25Search(
  query: string,
  chunks: Array<{ id: number; document_id: number; filename: string; content: string }>,
  limit = 6,
): ScoredChunk[] {
  if (chunks.length === 0) return [];

  const queryTokens = [...new Set(tokenize(query))];
  if (queryTokens.length === 0) return [];

  const tokenized = chunks.map(c => ({ ...c, tokens: tokenize(c.content) }));
  const N = tokenized.length;
  const avgdl = tokenized.reduce((s, c) => s + c.tokens.length, 0) / N;

  const idf = new Map<string, number>();
  for (const qt of queryTokens) {
    const df = tokenized.filter(c => c.tokens.includes(qt)).length;
    idf.set(qt, Math.log((N - df + 0.5) / (df + 0.5) + 1));
  }

  const scored = tokenized.map(c => {
    const dl = c.tokens.length;
    const freq = new Map<string, number>();
    for (const t of c.tokens) freq.set(t, (freq.get(t) ?? 0) + 1);

    let score = 0;
    for (const qt of queryTokens) {
      const f = freq.get(qt) ?? 0;
      if (f === 0) continue;
      score += (idf.get(qt) ?? 0) * (f * (BM25_K1 + 1)) / (f + BM25_K1 * (1 - BM25_B + BM25_B * dl / avgdl));
    }
    return { ...c, score };
  });

  return scored
    .filter(c => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Pick the passages to show the model. Questions about a document as a whole
 * ("summarize this") share no words with its text, so those get its opening.
 */
export function searchDocuments(
  query: string,
  chunks: Array<{ id: number; document_id: number; filename: string; content: string }>,
  limit = 6,
): ScoredChunk[] {
  const hits = bm25Search(query, chunks, limit);
  const aboutWhole = /\b(summar\w*|overview|tl;?dr|key points|main points|what(?:'s| is) (?:this|the|my) (?:doc\w*|file|pdf)|about (?:this|the|my) (?:doc\w*|file|pdf))\b/i.test(query);
  if (hits.length > 0 && !aboutWhole) return hits;
  if (!aboutWhole && !/\b(doc\w*|file|pdf|upload\w*)\b/i.test(query)) return hits;
  const named = chunks.filter((c) => query.toLowerCase().includes(c.filename.toLowerCase().replace(/\.[^.]+$/, '')));
  const pool = named.length > 0 ? named : chunks;
  const newest = pool.reduce((id, c) => Math.max(id, c.document_id), 0);
  return pool
    .filter((c) => c.document_id === newest)
    .sort((a, b) => a.id - b.id)
    .slice(0, limit + 4)
    .map((c) => ({ ...c, score: 0 }));
}

export function formatRagContext(chunks: ScoredChunk[]): string {
  if (chunks.length === 0) return '';

  const grouped = new Map<string, string[]>();
  for (const c of chunks) {
    if (!grouped.has(c.filename)) grouped.set(c.filename, []);
    grouped.get(c.filename)!.push(c.content);
  }

  let ctx = '=== DOCUMENT CONTEXT ===\n';
  for (const [filename, contents] of grouped) {
    ctx += `\n[Source: ${filename}]\n`;
    ctx += contents.join('\n[...]\n') + '\n';
  }
  ctx += '=== END DOCUMENT CONTEXT ===\n\nAnswer from the document context above and name the file you used. If the answer is not in it, say so plainly instead of guessing.\n\nQuestion:\n\n';
  return ctx;
}
