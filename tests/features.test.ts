import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { detectImageIntent } from '@/lib/image-intent';
import { bm25Search, searchDocuments, docxText } from '@/lib/rag';
import { decodeEntities, relevantOnly } from '@/lib/searxng';
import { TOOLS } from '@/lib/tools';
import { speechText, speechChunks } from '@/lib/speech-text';
import { cleanDashes } from '@/lib/dash-filter';

describe('image intent stays out of normal questions', () => {
  it.each([
    'how do I draw a circle in CSS?',
    'Docker says it failed to create image of my app, why?',
    'draw a conclusion from these numbers',
    'draw a flowchart of the login process',
    'create an image with a mermaid diagram of my network',
  ])('%s', (q) => expect(detectImageIntent(q)).toBeNull());

  it('still catches real requests', () => {
    expect(detectImageIntent('hey, can you draw me a dragon')).toBe('dragon');
    expect(detectImageIntent('Generate an image of a foggy harbour')).toBe('a foggy harbour');
  });
});

describe('document search', () => {
  const c = (id: number, document_id: number, filename: string, content: string) => ({ id, document_id, filename, content });
  const chunks = [
    c(1, 1, 'lease.pdf', 'Opening of the lease agreement between the parties'),
    c(2, 1, 'lease.pdf', 'The 5G antenna on the roof belongs to the landlord'),
    c(3, 2, 'notes.txt', 'বাংলাদেশের রাজধানী ঢাকা'),
  ];
  it('matches short terms', () => expect(bm25Search('5G', chunks)[0]?.id).toBe(2));
  it('matches other scripts', () => expect(bm25Search('রাজধানী', chunks)[0]?.id).toBe(3));
  it('ignores filler words', () => expect(bm25Search('what is the', chunks)).toEqual([]));
  it('gives the opening for whole-document questions', () => {
    expect(searchDocuments('summarize lease', chunks)[0]?.id).toBe(1);
    expect(searchDocuments('summarize this document', chunks)[0]?.id).toBe(3);
  });
  it('adds nothing to unrelated questions', () => expect(searchDocuments('hello there', chunks)).toEqual([]));

  it('reads a docx and rejects junk', () => {
    const name = Buffer.from('word/document.xml');
    const data = deflateRawSync(Buffer.from('<w:p><w:t>Rent &amp; fees</w:t></w:p><w:p><w:t>Due monthly</w:t></w:p>'));
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(name.length, 26);
    const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(data.length, 20); cd.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10);
    end.writeUInt32LE(30 + name.length + data.length, 16);
    expect(docxText(Buffer.concat([local, name, data, cd, name, end]))).toBe('Rent & fees\n\nDue monthly');
    expect(() => docxText(Buffer.from('not a zip'))).toThrow();
  });
});

it('decodes entities in search results', () => {
  expect(decodeEntities('What&#x27;s new &amp; good &#39;now&#39;')).toBe("What's new & good 'now'");
});

it('calculator takes everyday notation', async () => {
  const calc = (expression: string) => TOOLS.calculator.run({ expression });
  expect(await calc('1,200 x 3')).toBe('3600');
  expect(await calc('2^8')).toBe('256');
  expect(await calc('200 * 15%')).toBe('30');
  expect(await calc('constructor')).toContain('Only basic');
});

it('cleans dashes inside document arguments', () => {
  expect(cleanDashes({ title: 'Plan \u2014 2026', slides: [{ bullets: ['a \u2014 b'] }] }))
    .toEqual({ title: 'Plan, 2026', slides: [{ bullets: ['a, b'] }] });
});

describe('read aloud text', () => {
  it('keeps the words and drops the markup', () => {
    expect(speechText('## Setup\n\nRun `npm start` now [1][2].\n- **Fast**\n- See [docs](https://a.co/x)'))
      .toBe('Setup. Run npm start now. Fast. See docs');
    expect(speechText('a\n```js\nx()\n```\nb')).toContain('Code block skipped.');
    expect(speechText('| A | B |\n|---|---|\n| 1 | 2 |')).toBe('A, B. 1, 2');
    expect(speechText('snake_case_name stays')).toBe('snake_case_name stays');
  });
  it('splits long text without losing any of it', () => {
    const long = 'This is one sentence. '.repeat(40) + 'word '.repeat(100);
    const chunks = speechChunks(long);
    expect(chunks.every((c) => c.length <= 200)).toBe(true);
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(long.trim());
  });
});

it('drops decoy search results', () => {
  const r = (title: string) => ({ title, url: 'https://x.test', content: '' });
  const q = 'Are heat pumps worth it in cold Canadian winters?';
  expect(relevantOnly(q, [r('Heat (1995 film)'), r('Miami Heat'), r('Cold climate heat pump guide')]).map((x) => x.title))
    .toEqual(['Cold climate heat pump guide']);
  expect(relevantOnly('What is the latest Node.js LTS version?', [r('Fine silica sand'), r('Node.js releases')])).toHaveLength(1);
});
