import { describe, it, expect } from 'vitest';
import { DashFilter, withoutDashes } from '@/lib/dash-filter';
import { buildSystemPrompt } from '@/lib/system-prompt';

const run = (s: string, size = s.length || 1) => {
  const f = new DashFilter();
  let out = '';
  for (let i = 0; i < s.length; i += size) out += f.push(s.slice(i, i + size));
  return out + f.flush();
};

const cases: [string, string][] = [
  ['It works \u2014 mostly.', 'It works, mostly.'],
  ['fast\u2014really fast', 'fast, really fast'],
  ['5\u201310 minutes', '5 to 10 minutes'],
  ['$5 \u2013 $10', '$5 to $10'],
  ['the 2026\u201327 season', 'the 2026-27 season'],
  ['Paris\u2013London', 'Paris-London'],
  ['## Setup \u2014 Linux', '## Setup: Linux'],
  ['- **Cost** \u2014 low', '- **Cost**: low'],
  ['\u2014 first\n\u2014 second', '- first\n- second'],
  ['| a | \u2014 |', '| a | - |'],
  ['Really? \u2014 yes', 'Really? yes'],
  ['well\u2014\nnext', 'well\nnext'],
  ['use `a \u2014 b` here \u2014 ok', 'use `a \u2014 b` here, ok'],
  ['```js\nx = "\u2014"\n```\nthen \u2014 done', '```js\nx = "\u2014"\n```\nthen, done'],
  ['plain - hyphen --flag well-known', 'plain - hyphen --flag well-known'],
  ['  indented\n    code  x', '  indented\n    code  x'],
  ['cut off \u2014', 'cut off'],
];

describe('DashFilter', () => {
  it.each(cases)('%j', (input, expected) => {
    expect(run(input)).toBe(expected);
  });

  it('gives the same result however the stream is split', () => {
    for (const [input, expected] of cases) {
      for (const size of [1, 2, 3, 5]) expect(run(input, size)).toBe(expected);
    }
  });

  it('wraps an async stream', async () => {
    async function* src() { yield 'a '; yield '\u2014'; yield ' b '; }
    let out = '';
    for await (const d of withoutDashes(src())) out += d;
    expect(out).toBe('a, b ');
  });

  it('keeps the system prompt itself free of dashes', () => {
    expect(buildSystemPrompt()).not.toMatch(/[\u2012-\u2015]/);
  });
});
