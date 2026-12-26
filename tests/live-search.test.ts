import { localDate } from '@/lib/today';
import { describe, it, expect } from 'vitest';
import { placeFrom, productFrom, describeReleases, parseNewsRss, rankSites, wantsNews } from '@/lib/live-search';
import { stripHtml } from '@/lib/safe-fetch';
import { bestPassages } from '@/lib/research';

describe('placeFrom', () => {
  it.each([
    ["what's the weather in Toronto this weekend?", 'Toronto'],
    ['Toronto weather this week', 'Toronto'],
    ['will it rain tomorrow in Dhaka', 'Dhaka'],
    ['what time is it in New York right now?', 'New York'],
    ['forecast for London, Ontario', 'London, Ontario'],
  ])('%s', (q, want) => expect(placeFrom(q)).toBe(want));
  it('gives up without a place', () => expect(placeFrom("what's the weather today?")).toBeNull());
});

it('uses the local date, not UTC', () => {
  expect(localDate(new Date(2026, 11, 26, 23, 30))).toBe('2026-12-26');
});

describe('software versions', () => {
  it('leads with the regular edition, not a special one', () => {
    const out = describeReleases('windows', [
      { cycle: '10-22h2', releaseDate: '2022-10-18', eol: '2025-10-14' },
      { cycle: '10-21h2-iot-lts', releaseDate: '2021-11-16', eol: '2032-01-13', lts: true },
      { cycle: '10-21h2-e', releaseDate: '2021-11-16', eol: '2024-06-11' },
    ], new Date('2026-12-26'), 'when does Windows 10 support end');
    expect(out).toMatch(/Final regular version[^\n]*10-22h2[^\n]*ended on 2025-10-14/);
    expect(out).toContain('iot-lts');
    expect(out).not.toContain('2024-06-11');
  });
  const ids = new Set(['nodejs', 'python', 'ubuntu', 'go', 'nextjs', 'postgresql', 'windows-server']);
  it('finds the product however it is written', () => {
    expect(productFrom('latest Node.js LTS version', ids)).toBe('nodejs');
    expect(productFrom('is postgres 14 supported', ids)).toBe('postgresql');
    expect(productFrom('Windows Server 2019 end of life', ids)).toBe('windows-server');
    expect(productFrom('where should I go for the latest shoes', ids)).toBeNull();
  });
  it('works out what is current on a given day', () => {
    const cycles = [
      { cycle: '26', releaseDate: '2026-05-05', lts: '2026-10-28', eol: '2029-04-30', latest: '26.15.1' },
      { cycle: '24', releaseDate: '2025-05-06', lts: '2025-10-28', eol: '2028-04-30', latest: '24.9.0' },
    ];
    expect(describeReleases('nodejs', cycles, new Date('2026-12-26'))).toContain('Newest LTS release today: nodejs 26');
    const before = describeReleases('nodejs', cycles, new Date('2026-09-01'));
    expect(before).toContain('Newest LTS release today: nodejs 24');
    expect(before).toContain('becomes LTS on 2026-10-28');
    const asked = describeReleases('nodejs', cycles, new Date('2026-12-26'), 'when does node 24 support end');
    expect(asked).toMatch(/asked about:\n- nodejs 24 .*supported until 2028-04-30/);
  });
});

it('reads news feeds and unwraps Bing links', () => {
  const xml = '<item><title>A &amp; B win</title><link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fx.test%2fa&amp;c=1</link><description>Full story</description><pubDate>Sat, 26 Dec 2026 10:00:00 GMT</pubDate></item>';
  expect(parseNewsRss(xml)).toEqual([{ title: 'A & B win', url: 'https://x.test/a', content: 'Full story', publishedDate: '2026-12-26T10:00:00.000Z' }]);
  expect(wantsNews('who won the game last night')).toBe(true);
  expect(wantsNews('how do magnets work')).toBe(false);
  expect(wantsNews('2022 World Cup final score', 2026)).toBe(false);
  expect(wantsNews('2026 election news', 2026)).toBe(true);
});

it('puts the official site first and limits repeats', () => {
  const r = (url: string) => ({ title: 't', url, content: '' });
  const out = rankSites('latest node.js version', [r('https://play.google.com/x'), r('https://blog.test/1'), r('https://blog.test/2'), r('https://blog.test/3'), r('https://nodejs.org/en')]).map((x) => x.url);
  expect(out[0]).toBe('https://nodejs.org/en');
  expect(out).not.toContain('https://blog.test/3');
  expect(out.at(-1)).toBe('https://play.google.com/x');
});

it('strips page furniture and keeps structure', () => {
  expect(stripHtml('<nav>Menu</nav><h1>Rates</h1><p>It&#x27;s 2.25%</p><script>x()</script><footer>(c)</footer>')).toBe("Rates\n\nIt's 2.25%");
});

it('finds the passage that answers the question deep in a page', () => {
  const page = `Intro paragraph about the bank.\n\n${'Filler text about other matters entirely.\n\n'.repeat(400)}The overnight interest rate is 2.25 percent.\n\n${'More filler.\n\n'.repeat(300)}`;
  const out = bestPassages(page, 'what is the overnight interest rate', 2200);
  expect(out).toContain('2.25 percent');
  expect(out.length).toBeLessThan(2400);
});
