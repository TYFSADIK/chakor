/**
 * Removes em and en dashes from replies as they stream. The system prompt asks
 * for this too, but small local models slip, so this makes it certain.
 *
 * Fenced blocks and inline code pass through untouched: a dash in there may be
 * part of a string or a command.
 */
const DASH = /[\u2012-\u2015]/;

export class DashFilter {
  private pending = '';   // spaces and dashes waiting for the next character
  private line = '';      // current output line, for context
  private ticks = 0;      // length of the backtick run being read
  private fenced = false;
  private inline = 0;     // opening run length of the inline code span, 0 if none

  push(chunk: string): string {
    let out = '';
    for (const ch of chunk) out += this.step(ch);
    return out;
  }

  /** Call once at the end. A trailing dash is dropped, spaces are kept. */
  flush(): string {
    const rest = DASH.test(this.pending) ? '' : this.pending;
    this.pending = '';
    return rest;
  }

  private emit(s: string): string {
    const nl = s.lastIndexOf('\n');
    this.line = nl >= 0 ? s.slice(nl + 1) : this.line + s;
    return s;
  }

  private step(ch: string): string {
    if (ch === '`') {
      const out = this.release(ch);
      this.ticks++;
      return out + this.emit(ch);
    }
    if (this.ticks) this.closeTicks();
    if (ch === '\n' && !this.fenced) this.inline = 0; // unclosed span, don't get stuck
    if (this.fenced || this.inline) return this.emit(ch);
    if (ch === ' ' || DASH.test(ch)) { this.pending += ch; return ''; }
    return this.release(ch) + this.emit(ch);
  }

  private closeTicks(): void {
    const n = this.ticks;
    this.ticks = 0;
    if (this.fenced) { if (n >= 3) this.fenced = false; }
    else if (this.inline) { if (n === this.inline) this.inline = 0; }
    else if (n >= 3) this.fenced = true;
    else this.inline = n;
  }

  private release(next: string): string {
    const p = this.pending;
    if (!p) return '';
    this.pending = '';
    return this.emit(DASH.test(p) ? this.replacement(p, next) : p);
  }

  private replacement(p: string, next: string): string {
    const before = this.line;
    const lead = /^ */.exec(p)![0];
    if (!before.trim()) return next === '\n' ? lead : `${lead}- `; // used as a bullet
    if (/\|\s*$/.test(before)) return ' - ';                       // empty table cell
    if (next === '\n') return '';
    if (/\b(?:19|20)\d\d$/.test(before) && p === '\u2013') return '-'; // 2026-27 season, 2020-2024
    if (/\d%?$/.test(before) && /[\d$]/.test(next)) return ' to ';
    if (!p.includes(' ') && !p.includes('\u2014') && !p.includes('\u2015')) return '-'; // Paris-London
    if (/[,;:.!?]$/.test(before)) return ' ';
    if (/^\s*#{1,6} /.test(before) || /^\s*(?:[-*]|\d+\.)\s+\*\*[^*]+\*\*$/.test(before)) return ': ';
    if (/[,;:.!?)]/.test(next)) return '';
    return ', ';
  }
}

/** Wrap a reply stream so no em or en dash reaches the reader. */
export async function* withoutDashes(source: AsyncIterable<string>): AsyncGenerator<string> {
  const filter = new DashFilter();
  for await (const delta of source) {
    const out = filter.push(delta);
    if (out) yield out;
  }
  const rest = filter.flush();
  if (rest) yield rest;
}

/** Clean finished text, or every string inside a plain object or array. */
export function cleanDashes<T>(value: T): T {
  if (typeof value === 'string') {
    const f = new DashFilter();
    return (f.push(value) + f.flush()) as T;
  }
  if (Array.isArray(value)) return value.map(cleanDashes) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleanDashes(v)])) as T;
  }
  return value;
}
