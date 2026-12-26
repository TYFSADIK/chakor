// Read lazily, not at module load: tests stub env, and a key added to the
// process env after boot (e.g. via a settings reload) should take effect.
function searxngUrl(): string {
  return process.env.SEARXNG_URL || 'http://127.0.0.1:8080';
}

function braveApiKey(): string | undefined {
  return process.env.BRAVE_SEARCH_API_KEY || undefined;
}

export interface SearchResult {
  title: string;
  url: string;
  content: string;
  publishedDate?: string;
  /** Straight from a live data source, so it outranks any web page. */
  live?: boolean;
}

// ── SearXNG ──────────────────────────────────────────────────────────────────

/** Search snippets arrive HTML-escaped. Decode so readers never see &#x27;. */
export function decodeEntities(s: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (m, hex, dec, name) => {
    if (name) return named[name.toLowerCase()] ?? m;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

const clean = (results: SearchResult[]) =>
  results.map((r) => ({ ...r, title: decodeEntities(r.title), content: decodeEntities(r.content) }));

async function searxngSearch(query: string, limit: number, engines?: string): Promise<SearchResult[]> {
  const url = new URL('/search', searxngUrl());
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('safesearch', '0');
  url.searchParams.set('language', 'en');
  if (engines) url.searchParams.set('engines', engines);

  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': 'Chakor/2.0', Accept: 'application/json' },
    signal: AbortSignal.timeout(8_000),
  });

  if (!res.ok) throw new Error(`SearXNG ${res.status}`);

  const data = await res.json();
  return ((data.results || []) as Array<{ title?: string; url?: string; content?: string; publishedDate?: string }>)
    .slice(0, limit)
    .map((r) => ({
      title: r.title || '',
      url: r.url || '',
      content: (r.content || '').slice(0, 300),
      publishedDate: r.publishedDate,
    }));
}

// ── Brave Search ─────────────────────────────────────────────────────────────

async function braveSearch(query: string, limit: number): Promise<SearchResult[]> {
  const key = braveApiKey();
  if (!key) throw new Error('no Brave key');

  const url = new URL('https://api.search.brave.com/res/v1/web/search');
  url.searchParams.set('q', query);
  url.searchParams.set('count', String(Math.min(limit, 20)));

  const res = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
      'Accept-Encoding': 'gzip',
      'X-Subscription-Token': key,
    },
    signal: AbortSignal.timeout(8_000),
  });

  if (!res.ok) throw new Error(`Brave ${res.status}`);

  const data = await res.json();
  return ((data.web?.results || []) as Array<{ title?: string; url?: string; description?: string; page_age?: string }>)
    .slice(0, limit)
    .map((r) => ({
      title: r.title || '',
      url: r.url || '',
      content: (r.description || '').slice(0, 300),
      publishedDate: r.page_age,
    }));
}

// ── DuckDuckGo HTML fallback ──────────────────────────────────────────────────

async function duckduckgoSearch(query: string, limit: number): Promise<SearchResult[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:109.0) Gecko/20100101 Firefox/115.0',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) throw new Error(`DDG ${res.status}`);

  const html = await res.text();
  const results: SearchResult[] = [];

  // Parse result blocks: <div class="result__body"> ... </div>
  const blockRe = /<div[^>]+class="result[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/g;
  const titleRe = /<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/;
  const snippetRe = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/;

  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(html)) !== null && results.length < limit) {
    const block = match[1];
    const titleMatch = titleRe.exec(block);
    const snippetMatch = snippetRe.exec(block);
    if (!titleMatch) continue;

    const rawUrl = titleMatch[1];
    const title = titleMatch[2].replace(/<[^>]+>/g, '').trim();
    const snippet = snippetMatch ? snippetMatch[1].replace(/<[^>]+>/g, '').trim() : '';

    // DDG uses redirect URLs — extract real URL from uddg param
    let finalUrl = rawUrl;
    try {
      const u = new URL(rawUrl.startsWith('//') ? 'https:' + rawUrl : rawUrl);
      finalUrl = u.searchParams.get('uddg') ?? rawUrl;
    } catch { /* keep rawUrl */ }

    if (finalUrl && title) {
      results.push({ title, url: finalUrl, content: snippet.slice(0, 300) });
    }
  }

  return results;
}

// ── Wikipedia ────────────────────────────────────────────────────────────────

async function wikipediaSearch(query: string, limit: number): Promise<SearchResult[]> {
  const url = new URL('https://en.wikipedia.org/w/api.php');
  url.search = new URLSearchParams({
    action: 'query', list: 'search', format: 'json', srlimit: String(limit), srsearch: query,
  }).toString();
  const res = await fetch(url.toString(), {
    headers: { 'User-Agent': 'Chakor/2.0 (self-hosted)' },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
  const data = await res.json();
  return ((data.query?.search || []) as Array<{ title: string; snippet?: string; timestamp?: string }>).map((r) => ({
    title: r.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`,
    content: (r.snippet || '').replace(/<[^>]+>/g, '').slice(0, 300),
  }));
}

// ── Relevance ────────────────────────────────────────────────────────────────

const FILLER = new Set(('a an and are as at be best by can current did do does for from has have how in is it its latest me my '
  + 'new of on or should tell that the their this to was were what when where which who why will with worth you your').split(' '));

/** Drop results that share almost no words with the query. */
export function relevantOnly(query: string, results: SearchResult[]): SearchResult[] {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])].filter((w) => w.length > 1 && !FILLER.has(w));
  if (words.length === 0) return results;
  const need = Math.min(2, words.length);
  return results.filter((r) => {
    const text = `${r.title} ${r.content} ${r.url}`.toLowerCase();
    // Compare stems loosely so "winters" still finds "winter".
    return words.filter((w) => text.includes(w.length > 4 ? w.replace(/(?:es|s)$/, '') : w)).length >= need;
  });
}

// ── Public API: tries providers in priority order ─────────────────────────────

export async function searxSearch(query: string, limit = 10): Promise<SearchResult[]> {
  return clean(await searchProviders(query, limit));
}

async function searchProviders(query: string, limit: number): Promise<SearchResult[]> {
  // 1. SearXNG
  try {
    const results = await searxngSearch(query, limit);
    if (results.length > 0) return results;
  } catch { /* fall through */ }

  // 2. Brave (if key is set) — covers SearXNG returning {"results": []} when
  // every upstream engine is suspended, as well as SearXNG being down outright.
  if (braveApiKey()) {
    try {
      const results = await braveSearch(query, limit);
      if (results.length > 0) return results;
    } catch { /* fall through */ }
  }

  // 3. SearXNG again, naming two engines that are off by default. The usual
  // ones often block a home server all at once while these still answer. Bing
  // sometimes serves scrapers unrelated pages, so off-topic hits are dropped.
  try {
    const results = relevantOnly(query, await searxngSearch(query, limit * 2, 'seznam,bing'));
    if (results.length > 0) return results.slice(0, limit);
  } catch { /* fall through */ }

  // 4. DuckDuckGo HTML scrape
  try {
    const results = await duckduckgoSearch(query, limit);
    if (results.length > 0) return results;
  } catch { /* fall through */ }

  // 5. Wikipedia's own search. Narrow, but it doesn't block home servers.
  try {
    return relevantOnly(query, await wikipediaSearch(query, Math.min(limit, 5)));
  } catch {
    return [];
  }
}

export function formatSearchContext(query: string, results: SearchResult[], pages?: Map<string, string>): string {
  if (results.length === 0) return '';
  const lines = results.map(
    (r, i) => `[${i + 1}]${r.live ? ' LIVE DATA:' : ''} ${r.title}${r.publishedDate ? ` (${r.publishedDate.slice(0, 10)})` : ''}\n${r.url}\n${pages?.get(r.url) ?? r.content}`,
  );
  return (
    `Web search results for: "${query}"\nRetrieved ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.\n` +
    `─────────────────────────────────\n` +
    lines.join('\n\n') +
    `\n─────────────────────────────────\n` +
    `Answer from these results. Put the source [number] right after each fact it supports. ` +
    `Rules: LIVE DATA is current, so trust it over every web page. Otherwise prefer the newest dated and official sources. ` +
    `Never work out dates yourself. If sources disagree, go with the newer one and say so.\n\nQuestion: `
  );
}
