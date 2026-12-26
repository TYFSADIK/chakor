import { readPages } from './research';
import { webSearchList } from './live-search';
import { fetchPageText } from './safe-fetch';
import { createMemory } from './db';
import { randomUUID } from 'node:crypto';

/**
 * The tool registry. Each tool is an OpenAI-style function definition plus a
 * `run` that actually does the work on the server. Models that support function
 * calling (see lib/agent.ts) can ask to call these, we run them, and feed the
 * result back so the model can answer with real data.
 *
 * Keep these small and side-effect-light. They run with the server's network
 * access, so treat anything the model passes in as untrusted. URL fetching
 * goes through lib/safe-fetch.ts, which enforces the SSRF blocklist.
 */
/** Per-request context handed to tools that need to know who is asking. */
export interface ToolContext { userId?: number }

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  run: (args: Record<string, unknown>, ctx?: ToolContext) => Promise<string>;
}

export const TOOLS: Record<string, ToolSpec> = {
  web_search: {
    name: 'web_search',
    description: 'Search the web and get back a list of result titles, URLs and snippets. Use for current events, prices, versions, or any fact you are unsure about. Cite results by [number].',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'The search query' } },
      required: ['query'],
    },
    run: async (args) => {
      const query = String(args.query ?? '').trim();
      if (!query) return 'No query provided.';
      const results = await webSearchList(query, 6).catch(() => []);
      if (!results.length) return 'No results found.';
      const list = results
        .map((r, i) => `[${i + 1}]${r.live ? ' LIVE DATA:' : ''} ${r.title}${r.publishedDate ? ` (${r.publishedDate.slice(0, 10)})` : ''}\n${r.url}\n${(r.content ?? '').slice(0, r.live ? 1500 : 300)}`)
        .join('\n\n');
    if (results.some((r) => r.live)) return list;
    // Snippets alone lead to garbled facts, so add the best parts of the top pages.
    const pages = await readPages(results.filter((r) => !r.url.includes('news.google.com')).slice(0, 3).map((r) => r.url), 1500, query);
    return [list, ...[...pages].slice(0, 2).map(([url, text]) => `From ${url}:\n${text}`)].join('\n\n');
    },
  },

  fetch_url: {
    name: 'fetch_url',
    description: 'Fetch a single web page and return its readable text content. Use after web_search to read a specific result.',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'The full http(s) URL to fetch' } },
      required: ['url'],
    },
    run: async (args) => fetchPageText(String(args.url ?? ''), 6000),
  },

  calculator: {
    name: 'calculator',
    description: 'Always use this for math instead of working it out yourself. Evaluate a basic arithmetic expression (+, -, *, /, parentheses, decimals, exponent with **).',
    parameters: {
      type: 'object',
      properties: { expression: { type: 'string', description: 'e.g. (1200 * 1.08) / 12' } },
      required: ['expression'],
    },
    run: async (args) => {
      // Accept the ways people write math: 1,200 x 3, 2^8, 15%.
      const expr = String(args.expression ?? '').trim()
        .replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\^/g, '**')
        .replace(/[\u00d7]|(?<=[\d)\s])x(?=[\s\d(])/g, '*').replace(/\u00f7/g, '/')
        .replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
      // Restrict to arithmetic characters only, then evaluate. The charset guard
      // is what keeps this from running arbitrary code.
      if (!expr || !/^[-+*/().\d\s eE]+$/.test(expr.replace(/\*\*/g, ''))) {
        return 'Only basic arithmetic is supported.';
      }
      try {
        // The charset guard above is what keeps Function() from running code.
        const val = Function(`"use strict"; return (${expr});`)();
        if (typeof val !== 'number' || !isFinite(val)) return 'Could not evaluate that expression.';
        return String(val);
      } catch {
        return 'Could not evaluate that expression.';
      }
    },
  },

  current_time: {
    name: 'current_time',
    description: 'Get the current date and time on the server.',
    parameters: { type: 'object', properties: {} },
    run: async () => {
      const now = new Date();
      return `${now.toISOString()} (server local: ${now.toString()})`;
    },
  },

  save_memory: {
    name: 'save_memory',
    description: 'Remember a durable fact about the user for future conversations (name, role, preferences, ongoing projects). Use for stable facts, not one-off details.',
    parameters: {
      type: 'object',
      properties: { content: { type: 'string', description: 'The fact to remember, one short sentence.' } },
      required: ['content'],
    },
    run: async (args, ctx) => {
      const content = String(args.content ?? '').trim();
      if (!content) return 'Nothing to save.';
      if (!ctx?.userId) return 'No user context, cannot save.';
      createMemory(randomUUID(), ctx.userId, content, 'assistant');
      return `Saved to memory: ${content}`;
    },
  },
};

/** OpenAI-format tool definitions for the given enabled tool ids. */
export function toolDefs(ids: string[]) {
  return ids
    .filter((id) => TOOLS[id])
    .map((id) => ({
      type: 'function' as const,
      function: { name: TOOLS[id].name, description: TOOLS[id].description, parameters: TOOLS[id].parameters },
    }));
}

/** Lightweight list for the UI drawer. */
export function listTools() {
  return Object.values(TOOLS).map((t) => ({ name: t.name, description: t.description }));
}
