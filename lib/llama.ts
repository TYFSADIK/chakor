import type { ModelEndpoint } from './models';
import { logger, errText } from './logger';
export type { ModelEndpoint };

const STREAM_IDLE_MS = 120_000;

/**
 * Idle watchdog for streaming inference calls: aborts if no bytes arrive for
 * `ms`, and is reset on every chunk. This is NOT a total timeout — legitimately
 * long generations keep resetting it. The caller's signal is combined in via
 * AbortSignal.any so client aborts still propagate.
 */
export function idleWatchdog(caller: AbortSignal | undefined, ms = STREAM_IDLE_MS) {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const reset = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => ctrl.abort(new Error(`No data for ${ms / 1000}s: connection stalled.`)), ms);
    timer.unref?.();
  };
  reset();
  const signal = caller ? AbortSignal.any([caller, ctrl.signal]) : ctrl.signal;
  const done = () => { if (timer) clearTimeout(timer); };
  return { signal, reset, done };
}

/**
 * A piece of message content. Plain text uses the string form of ChatMessage;
 * when images are attached we switch to the OpenAI-style parts array. Most
 * backends (llama.cpp, OpenAI, Ollama, OpenRouter) take this format directly;
 * Anthropic and Google get converted in providers.ts.
 */
export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface LlamaStats {
  promptTokens: number;
  generationTokens: number;
  generationMs: number;
  tokensPerSecond: number;
}

export interface ChatOptions {
  model: ModelEndpoint;
  messages: ChatMessage[];
  temperature?: number;
  top_p?: number;
  top_k?: number;
  min_p?: number;
  repeat_penalty?: number;
  max_tokens?: number;
  /** DRY sampler strength. Stops small models looping on whole phrases. 0 is off. */
  dry_multiplier?: number;
  signal?: AbortSignal;
  onStats?: (stats: LlamaStats) => void;
}

/**
 * Stream a chat completion from llama-server.
 *
 * We hit /v1/chat/completions (NOT /completion) so llama.cpp applies
 * the model's own chat template. This is what the built-in web UI does
 * and is why responses feel correct.
 *
 * We DO NOT inject any system prompt by default. If the caller passes one
 * in `messages`, it's used; otherwise the model runs "naked" like the
 * built-in UI does.
 */
export async function* streamChat(opts: ChatOptions): AsyncGenerator<string> {
  const body = {
    // llama-server accepts any model name; it uses whatever is loaded
    model: opts.model.label,
    messages: opts.messages,
    stream: true,
    temperature: opts.temperature ?? 0.8,
    top_p: opts.top_p ?? 0.95,
    top_k: opts.top_k ?? 60,
    min_p: opts.min_p ?? 0.02,
    // llama.cpp uses "repeat_penalty" in its native API; OpenAI uses
    // "frequency_penalty" / "presence_penalty". llama-server accepts both
    // on /v1/chat/completions. We send the llama native one.
    repeat_penalty: opts.repeat_penalty ?? 1.0,
    ...(opts.dry_multiplier
      ? { dry_multiplier: opts.dry_multiplier, dry_base: 1.75, dry_allowed_length: 6, dry_penalty_last_n: 1024 }
      : {}),
    // Explicit large cap avoids ambiguous -1 behaviour in some llama.cpp builds
    max_tokens: opts.max_tokens ?? 8192,
  };

  const wd = idleWatchdog(opts.signal);

  let res: Response;
  try {
    res = await fetch(`${opts.model.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: wd.signal,
    });
  } catch (e) {
    wd.done();
    logger.warn('llama.cpp chat request failed', { endpoint: opts.model.url, err: errText(e) });
    throw e;
  }

  if (!res.ok || !res.body) {
    wd.done();
    const text = await res.text().catch(() => '');
    logger.warn('llama.cpp chat HTTP error', { endpoint: opts.model.url, status: res.status });
    throw new Error(`llama.cpp error ${res.status}: ${text.slice(0, 300)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      wd.reset();
      buffer += decoder.decode(value, { stream: true });

      // SSE events are separated by \n\n
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';

      for (const evt of events) {
        const line = evt.trim();
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            yield delta;
          }
          if (parsed.timings && opts.onStats) {
            opts.onStats({
              promptTokens: parsed.timings.prompt_n ?? parsed.usage?.prompt_tokens ?? 0,
              generationTokens: parsed.timings.predicted_n ?? parsed.usage?.completion_tokens ?? 0,
              generationMs: parsed.timings.predicted_ms ?? 0,
              tokensPerSecond: parsed.timings.predicted_per_second ?? 0,
            });
          }
        } catch {
          // skip malformed frames
        }
      }
    }
  } finally {
    wd.done();
    reader.releaseLock();
  }
}

/**
 * Generate a short conversation title from the first user message.
 * Single non-streaming request, tiny max_tokens.
 */
export async function generateTitle(
  model: ModelEndpoint,
  firstUserMessage: string,
): Promise<string> {
  try {
    const res = await fetch(`${model.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: model.label,
        messages: [
          {
            role: 'user',
            content:
              `Generate a 3-6 word title for a chat that starts with this message. ` +
              `Reply with ONLY the title, no quotes, no punctuation at the end.\n\n` +
              `Message: ${firstUserMessage.slice(0, 400)}`,
          },
        ],
        stream: false,
        temperature: 0.3,
        max_tokens: 20,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return firstUserMessage.slice(0, 40);
    const json = await res.json();
    const title = (json.choices?.[0]?.message?.content ?? '').trim();
    return title.replace(/^["'`]|["'`.]$/g, '').slice(0, 60) || firstUserMessage.slice(0, 40);
  } catch {
    return firstUserMessage.slice(0, 40);
  }
}
