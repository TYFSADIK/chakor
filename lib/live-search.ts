import { searxSearch, decodeEntities, relevantOnly, type SearchResult } from './searxng';

/**
 * Real-time layer on top of web search. Questions with one live, structured
 * answer (weather, exchange rates, crypto, software versions, local time) go to
 * a free public API, and dates are worked out in code, so a small model never
 * has to dig them out of a stale page. News questions also get fresh headlines.
 *
 * Everything is best effort: a source that fails or doesn't apply returns null.
 */

const TIMEOUT_MS = 6_000;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

// ── Weather and local time ───────────────────────────────────────────────────

interface Place { name: string; admin1?: string; country?: string; latitude: number; longitude: number; timezone: string }

/** Pull the place out of "what's the weather in Toronto this weekend?". */
export function placeFrom(query: string): string | null {
  const q = query.replace(/[?!.]+\s*$/, '');
  const after = /\b(?:in|for|at|near)\s+(?!the\s+(?:morning|evening|afternoon)|celsius|fahrenheit)([\p{L}][\p{L}\s,.'-]+)/iu.exec(q)?.[1];
  const place = (after ?? q)
    .replace(/\b(?:what(?:'s|s| is| time is it)?|how(?:'s| is)?|will|is|it|the|current|local|live|weather|temperature|forecast|time|rain\w*|snow\w*|hot|cold|be|going|to|like|today|tonight|tomorrow|now|right|this|next|week|weekend|month|morning|evening|afternoon|hour\w*|days?|please|tell|me|show|get|\d+)\b/gi, ' ')
    .replace(/[^\p{L}\s,.'-]/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s,.'-]+|[\s,.'-]+$/g, '');
  return place.length >= 2 && place.length <= 60 ? place : null;
}

async function geocode(place: string): Promise<Place | null> {
  const [city, region] = place.split(',').map((s) => s.trim());
  const d = await getJson<{ results?: Place[] }>(
    `https://geocoding-api.open-meteo.com/v1/search?count=10&name=${encodeURIComponent(city)}`,
  );
  const hits = d.results ?? [];
  const r = region?.toLowerCase();
  return (r && hits.find((h) => [h.admin1, h.country].some((x) => x?.toLowerCase().startsWith(r)))) || hits[0] || null;
}

const WMO: [number, string][] = [
  [0, 'clear'], [1, 'mostly clear'], [2, 'partly cloudy'], [3, 'overcast'], [48, 'fog'], [57, 'drizzle'], [65, 'rain'],
  [67, 'freezing rain'], [77, 'snow'], [82, 'rain showers'], [86, 'snow showers'], [99, 'thunderstorm'],
];
const sky = (code: number) => WMO.find(([max]) => code <= max)?.[1] ?? 'unknown';

async function weather(query: string): Promise<SearchResult | null> {
  if (!/\b(weather|forecast|temperature|rain(?:ing)?|snow(?:ing)?|how (?:hot|cold))\b/i.test(query)) return null;
  const place = placeFrom(query);
  const p = place && (await geocode(place));
  if (!p) return null;
  const d = await getJson<{
    current: { time: string; temperature_2m: number; apparent_temperature: number; weather_code: number; wind_speed_10m: number; relative_humidity_2m: number };
    daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] };
  }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&timezone=auto&forecast_days=7` +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  );
  const c = d.current;
  const name = [p.name, p.admin1, p.country].filter(Boolean).join(', ');
  // Label the days here: the model mixed up today and tomorrow.
  const days = d.daily.time.map((t, i) =>
    `${i === 0 ? 'TODAY, ' : i === 1 ? 'TOMORROW, ' : ''}${new Date(`${t}T12:00:00Z`).toLocaleDateString('en-CA', { weekday: 'long', timeZone: 'UTC' })} ${t}: ${sky(d.daily.weather_code[i])}, ` +
    `high ${d.daily.temperature_2m_max[i]}°C, low ${d.daily.temperature_2m_min[i]}°C, ${d.daily.precipitation_probability_max[i] ?? 0}% chance of precipitation`);
  return {
    title: `Live weather for ${name}`,
    url: 'https://open-meteo.com/',
    content: `Right now (${c.time.replace('T', ' ')} local time): ${c.temperature_2m}°C, feels like ${c.apparent_temperature}°C, ${sky(c.weather_code)}, ` +
      `humidity ${c.relative_humidity_2m}%, wind ${c.wind_speed_10m} km/h.\nForecast:\n${days.join('\n')}`,
    publishedDate: c.time,
  };
}

async function localTime(query: string): Promise<SearchResult | null> {
  if (!/\bwhat time\b|\b(?:current|local) time\b|\btime (?:is it )?in\b/i.test(query)) return null;
  const place = /\b(?:in|at)\s+\p{L}/iu.test(query) ? placeFrom(query) : null;
  const p = place && (await geocode(place));
  if (!p) return null;
  const now = new Date();
  return {
    title: `Current time in ${[p.name, p.country].filter(Boolean).join(', ')}`,
    url: 'https://open-meteo.com/',
    content: `It is ${now.toLocaleString('en-CA', { timeZone: p.timezone, dateStyle: 'full', timeStyle: 'short' })} (${p.timezone}).`,
    publishedDate: now.toISOString(),
  };
}

// ── Money ────────────────────────────────────────────────────────────────────

const CURRENCIES: [RegExp, string][] = [
  [/\b(?:cad|canadian dollars?|loonie)\b/i, 'CAD'], [/\b(?:aud|australian dollars?)\b/i, 'AUD'], [/\b(?:nzd|new zealand dollars?)\b/i, 'NZD'],
  [/\b(?:hkd|hong kong dollars?)\b/i, 'HKD'], [/\b(?:sgd|singapore dollars?)\b/i, 'SGD'], [/\b(?:eur|euros?)\b/i, 'EUR'],
  [/\b(?:gbp|british pounds?|pounds? sterling)\b/i, 'GBP'], [/\b(?:jpy|(?:japanese )?yen)\b/i, 'JPY'], [/\b(?:inr|(?:indian )?rupees?)\b/i, 'INR'],
  [/\b(?:bdt|(?:bangladeshi )?taka)\b/i, 'BDT'], [/\b(?:pkr|pakistani rupees?)\b/i, 'PKR'], [/\b(?:cny|rmb|yuan)\b/i, 'CNY'],
  [/\b(?:chf|swiss francs?)\b/i, 'CHF'], [/\b(?:mxn|mexican pesos?)\b/i, 'MXN'], [/\b(?:aed|dirhams?)\b/i, 'AED'],
  [/\b(?:sar|saudi riyals?)\b/i, 'SAR'], [/\b(?:usd|us dollars?|american dollars?)\b/i, 'USD'],
];

async function exchangeRate(query: string): Promise<SearchResult | null> {
  const found = CURRENCIES
    .map(([re, code]) => ({ code, at: query.search(re) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at);
  if (found.length === 1 && /\b(?:exchange|convert|rate|worth|to|in)\b/i.test(query) && /\bdollars?\b|\$/i.test(query) && found[0].code !== 'USD') {
    found.push({ code: 'USD', at: -1 });
    found.sort((a, b) => a.at - b.at);
  }
  if (found.length < 2) return null;
  const [from, to] = found.map((x) => x.code);
  const d = await getJson<{ rates: Record<string, number>; time_last_update_unix: number }>(`https://open.er-api.com/v6/latest/${from}`);
  const rate = d.rates?.[to];
  if (!rate) return null;
  const amount = Number(/(\d[\d,]*(?:\.\d+)?)/.exec(query)?.[1]?.replace(/,/g, '') ?? 1) || 1;
  const updated = new Date(d.time_last_update_unix * 1000);
  return {
    title: `Exchange rate ${from} to ${to}`,
    url: 'https://www.exchangerate-api.com',
    content: `1 ${from} = ${rate} ${to}. 1 ${to} = ${(1 / rate).toPrecision(6)} ${from}.` +
      (amount !== 1 ? ` ${amount} ${from} = ${(amount * rate).toFixed(2)} ${to}.` : '') +
      ` Daily mid-market rate, updated ${updated.toUTCString()}. Banks charge more.`,
    publishedDate: updated.toISOString(),
  };
}

/** The Bank of Canada publishes its policy rate as open data. */
async function bankOfCanadaRate(query: string): Promise<SearchResult | null> {
  if (!/\b(?:bank of canada|boc|canad\w+)\b/i.test(query) || !/\b(?:interest|policy|overnight|key) rates?\b|\bboc rate\b/i.test(query)) return null;
  const d = await getJson<{ observations: { d: string; V39079: { v: string } }[] }>(
    'https://www.bankofcanada.ca/valet/observations/V39079/json?recent=260',
  );
  const obs = d.observations.sort((a, b) => b.d.localeCompare(a.d));
  const now = obs[0];
  if (!now) return null;
  const i = obs.findIndex((o) => o.V39079.v !== now.V39079.v);
  return {
    title: 'Bank of Canada policy interest rate',
    url: 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/',
    content: `The policy interest rate (target for the overnight rate) is ${now.V39079.v}% as of ${now.d}.` +
      (i > 0 ? ` In effect since ${obs[i - 1].d}. Before that it was ${obs[i].V39079.v}%.` : ''),
    publishedDate: now.d,
  };
}

const COINS: [RegExp, string][] = [
  [/\b(?:bitcoin|btc)\b/i, 'bitcoin'], [/\b(?:ethereum|eth)\b/i, 'ethereum'], [/\b(?:solana)\b/i, 'solana'], [/\b(?:dogecoin|doge)\b/i, 'dogecoin'],
  [/\b(?:xrp|ripple)\b/i, 'ripple'], [/\b(?:cardano)\b/i, 'cardano'], [/\b(?:litecoin|ltc)\b/i, 'litecoin'], [/\b(?:monero|xmr)\b/i, 'monero'],
];

async function crypto(query: string): Promise<SearchResult | null> {
  if (!/\b(?:price|worth|cost|value|how much|trading|usd|cad|dollars?)\b/i.test(query)) return null;
  const ids = COINS.filter(([re]) => re.test(query)).map(([, id]) => id);
  if (ids.length === 0) return null;
  const d = await getJson<Record<string, { usd: number; cad: number; usd_24h_change?: number; last_updated_at: number }>>(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd,cad&include_last_updated_at=true&include_24hr_change=true`,
  );
  const lines = ids.filter((id) => d[id]).map((id) =>
    `${id}: $${d[id].usd} USD, $${d[id].cad} CAD, ${(d[id].usd_24h_change ?? 0).toFixed(2)}% over 24 hours, as of ${new Date(d[id].last_updated_at * 1000).toUTCString()}.`);
  return lines.length
    ? { title: 'Live crypto prices', url: 'https://www.coingecko.com', content: lines.join('\n'), publishedDate: new Date().toISOString() }
    : null;
}

// ── Software versions ────────────────────────────────────────────────────────

interface Cycle { cycle: string; releaseDate?: string; lts?: boolean | string; eol?: boolean | string; latest?: string; latestReleaseDate?: string }

let products: { at: number; ids: Set<string> } | null = null;
const PRODUCT_ALIASES: Record<string, string> = {
  node: 'nodejs', postgres: 'postgresql', golang: 'go', k8s: 'kubernetes', mongo: 'mongodb', macos: 'macos', dotnet: 'dotnet',
  next: 'nextjs', vue: 'vue', debian: 'debian', rhel: 'rhel', angularjs: 'angularjs', java: 'oracle-jdk', jdk: 'oracle-jdk',
};
// Product names that are also everyday words need more than a bare mention.
const PLAIN_WORDS = new Set(['go', 'next', 'composer', 'office', 'pixel', 'surface', 'horizon', 'unity', 'antix', 'space']);

export function productFrom(query: string, ids: Set<string>): string | null {
  const words = query.toLowerCase().replace(/\b(\w+)\.js\b/g, '$1js').match(/[a-z0-9+#]+/g) ?? [];
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const w = words.slice(i, i + n);
      if (n === 1 && PLAIN_WORDS.has(w[0])) continue;
      for (const id of [w.join('-'), w.join(''), PRODUCT_ALIASES[w.join(' ')]]) if (id && ids.has(id)) return id;
    }
  }
  return null;
}

/** Spell out what is current today, so the model has no date logic left to do. */
export function describeReleases(product: string, cycles: Cycle[], now = new Date(), query = ''): string {
  const today = day(now);
  const dated = (v: boolean | string | undefined) => (typeof v === 'string' ? v : null);
  const released = cycles.filter((c) => !c.releaseDate || c.releaseDate <= today);
  const supported = (c: Cycle) => c.eol === false || c.eol === undefined || (typeof c.eol === 'string' && c.eol > today);
  const isLts = (c: Cycle) => c.lts === true || (typeof c.lts === 'string' && c.lts <= today);
  const line = (c: Cycle) =>
    `${product} ${c.cycle}${c.latest ? ` (latest patch ${c.latest}${c.latestReleaseDate ? `, released ${c.latestReleaseDate}` : ''})` : ''}` +
    `${isLts(c) ? ', LTS' : dated(c.lts) ? `, becomes LTS on ${dated(c.lts)}` : ''}` +
    `, ${supported(c) ? `supported${dated(c.eol) ? ` until ${dated(c.eol)}` : ''}` : `support ended${dated(c.eol) ? ` on ${dated(c.eol)}` : ''}`}`;
  // "When does Windows 10 support end?" is about 10, not the newest one.
  const asked = (query.match(/\d+(?:\.\d+)*/g) ?? []).filter((n) => !/^20\d\d$/.test(n) || cycles.some((c) => c.cycle === n));
  const matching = released.filter((c) => asked.some((n) => c.cycle === n || new RegExp(`^${n.replace(/\./g, '\\.')}[.-]`).test(c.cycle)));
  if (matching.length > 0) {
    // Special editions outlive the one people actually run, so lead with that.
    const regular = matching.find((c) => !/-(?:lts|iot|e)\b/.test(c.cycle));
    if (matching.length > 1 && regular) {
      const special = matching.filter((c) => c !== regular && supported(c));
      return `Today is ${today}. Final regular version of the one asked about: ${line(regular)}.` +
        (special.length ? `\nOnly special long-term editions for businesses and devices are still supported:\n${special.map((c) => `- ${line(c)}`).join('\n')}` : '');
    }
    return `Today is ${today}. The version asked about:\n${matching.slice(0, 8).map((c) => `- ${line(c)}`).join('\n')}` +
      (released[0] ? `\nNewest release today: ${line(released[0])}.` : '');
  }
  const lts = released.find((c) => isLts(c) && supported(c));
  return [
    released[0] && `Newest release today: ${line(released[0])}.`,
    lts && `Newest LTS release today: ${line(lts)}.`,
    `All recent versions:\n${released.slice(0, 7).map((c) => `- ${line(c)}`).join('\n')}`,
  ].filter(Boolean).join('\n');
}

async function softwareVersion(query: string): Promise<SearchResult | null> {
  if (!/\b(?:versions?|lts|releases?|released|eol|end of life|support(?:ed)?|supports? end|latest|newest|stable)\b/i.test(query)) return null;
  if (!products || Date.now() - products.at > 86_400_000) {
    products = { at: Date.now(), ids: new Set(await getJson<string[]>('https://endoflife.date/api/all.json')) };
  }
  const id = productFrom(query, products.ids);
  if (!id) return null;
  const cycles = await getJson<Cycle[]>(`https://endoflife.date/api/${id}.json`);
  return {
    title: `${id} release and support dates`,
    url: `https://endoflife.date/${id}`,
    content: describeReleases(id, cycles, new Date(), query),
    publishedDate: new Date().toISOString(),
  };
}

/** Live answers that fit the question, usually none or one. */
export async function liveFacts(query: string): Promise<SearchResult[]> {
  const found = await Promise.all(
    [weather, localTime, exchangeRate, bankOfCanadaRate, crypto, softwareVersion].map((f) => f(query).catch(() => null)),
  );
  return found.filter((r): r is SearchResult => r !== null).map((r) => ({ ...r, live: true }));
}

// ── News ─────────────────────────────────────────────────────────────────────

const NEWS_RE = /\b(?:news|headlines?|today|tonight|yesterday|this (?:week|month|morning)|breaking|recent(?:ly)?|happen(?:ed|ing)|update on|latest on|who won|scores?|election|standings|announced?|strike|outage|interest rates?|right now)\b/i;
const FRESH_RE = /\b(?:latest|current(?:ly)?|now|newest|best|top|price|cost|cheapest|rate|who is|still|upcoming|schedule)\b/i;

/** A question about an earlier year is history, however newsy it sounds. */
export const wantsNews = (q: string, year = new Date().getFullYear()) =>
  NEWS_RE.test(q) && !(q.match(/\b(?:19|20)\d\d\b/g) ?? []).some((y) => Number(y) < year);

export function parseNewsRss(xml: string): SearchResult[] {
  const tag = (item: string, name: string) =>
    decodeEntities((new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(item)?.[1] ?? '').replace(/^<!\[CDATA\[|\]\]>$/g, '')).trim();
  return (xml.match(/<item>[\s\S]*?<\/item>/g) ?? []).map((item) => {
    let url = tag(item, 'link');
    // Bing wraps the article address in a tracking link.
    try { url = new URL(url).searchParams.get('url') ?? url; } catch { /* keep as is */ }
    const date = new Date(tag(item, 'pubDate'));
    const text = tag(item, 'description').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = tag(item, 'title');
    return {
      title,
      url,
      content: text && !text.startsWith(title.slice(0, 30)) ? text.slice(0, 300) : '',
      publishedDate: isNaN(date.getTime()) ? undefined : date.toISOString(),
    };
  }).filter((r) => r.title && /^https?:/.test(r.url));
}

async function newsSearch(query: string, limit: number): Promise<SearchResult[]> {
  const topic = query.replace(/\b(?:what(?:'s| is| are)?|the|latest|news|headlines?|about|on|today|tell me|any|recent|happening|with|breaking)\b|[?!]/gi, ' ').replace(/\s+/g, ' ').trim();
  const q = encodeURIComponent(topic || 'top stories');
  const feeds = await Promise.all([
    `https://www.bing.com/news/search?q=${q}&format=rss`,
    `https://news.google.com/rss/search?q=${q}+when:7d&hl=en-CA&gl=CA&ceid=CA:en`,
  ].map(async (u) => {
    const res = await fetch(u, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return res.ok ? parseNewsRss((await res.text()).slice(0, 2_000_000)) : [];
  }).map((p) => p.catch(() => [] as SearchResult[])));
  const seen = new Set<string>();
  // Feeds are in relevance order. Take the top of each, then sort by time.
  return feeds
    .flatMap((f) => (topic ? relevantOnly(topic, f) : f).slice(0, limit))
    .filter((r) => {
      const key = r.title.toLowerCase().replace(/ - [^-]+$/, '').slice(0, 50);
      return !seen.has(key) && !!seen.add(key);
    })
    .sort((a, b) => (b.publishedDate ?? '').localeCompare(a.publishedDate ?? ''))
    .slice(0, limit);
}

// ── Ranking ──────────────────────────────────────────────────────────────────

const WEAK_SITES = /(?:^|\.)(?:pinterest|facebook|instagram|tiktok|quora|play\.google|books\.google|amazon|ebay|etsy|aliexpress)\.[a-z.]+$/;

/** Official sites up, shops and social feeds down, at most two hits per site. */
export function rankSites(query: string, results: SearchResult[]): SearchResult[] {
  const names: string[] = (query.toLowerCase().replace(/\.js\b/g, 'js').match(/[a-z0-9]{3,}/g) ?? []);
  const year = new Date().getFullYear();
  const scored = results.map((r, i) => {
    let host = '';
    try { host = new URL(r.url).hostname.replace(/^www\./, ''); } catch { /* leave blank */ }
    let score = -i;
    if (names.includes(host.split('.').slice(-2)[0])) score += 8;
    if (/\.(?:gov|edu)$|\.(?:gc|gov)\.[a-z]{2}$|(?:^|\.)canada\.ca$|(?:^|\.)wikipedia\.org$/.test(host)) score += 3;
    if (WEAK_SITES.test(host)) score -= 12;
    if (`${r.title} ${r.content}`.includes(String(year))) score += 2;
    return { r, host, score };
  }).sort((a, b) => b.score - a.score);
  const perHost = new Map<string, number>();
  return scored.filter(({ host }) => {
    const n = (perHost.get(host) ?? 0) + 1;
    perHost.set(host, n);
    return n <= 2;
  }).map(({ r }) => r);
}

export interface WebResults { facts: SearchResult[]; news: SearchResult[]; web: SearchResult[] }

/** The full search: live data, fresh news when it matters, and ranked pages. */
export async function webSearch(query: string, limit = 8): Promise<WebResults> {
  const year = new Date().getFullYear();
  const fresh = wantsNews(query) || FRESH_RE.test(query);
  // Naming the year pulls engines away from old pages.
  const webQuery = fresh && !/\b(?:19|20)\d\d\b/.test(query) ? `${query.replace(/[?!]+$/, '')} ${year}` : query;
  const [facts, news, web] = await Promise.all([
    liveFacts(query),
    wantsNews(query) ? newsSearch(query, 6) : [],
    searxSearch(webQuery, limit + 4).catch(() => []),
  ]);
  // Next to an exact live figure, headlines only give the model dates to mix up.
  const keepNews = facts.length === 0 || /\b(?:news|headlines?|why|announce\w*)\b/i.test(query);
  return { facts, news: keepNews ? news : [], web: rankSites(query, web).slice(0, limit) };
}

/** Same search as one flat list, for tools and agents. */
export async function webSearchList(query: string, limit = 8): Promise<SearchResult[]> {
  const { facts, news, web } = await webSearch(query, limit);
  return [...facts, ...news, ...web].slice(0, limit + facts.length);
}
