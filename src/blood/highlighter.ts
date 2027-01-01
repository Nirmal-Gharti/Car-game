import { BLOOD_KEYWORDS } from './lexer';

export interface HighlightSpan {
  text: string;
  className: string;
}

const EFFECT_KEYWORDS = new Set(['effect', 'handler', 'deep', 'shallow', 'perform', 'resume', 'handle', 'with', 'op']);
const TYPE_NAMES = new Set(['f64', 'f32', 'i32', 'i64', 'bool', 'str', 'Telemetry']);

export function tokenizeForHighlight(source: string): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i];

    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      let end = i + 2;
      while (end < source.length && source[end] !== '\n') end++;
      spans.push({ text: source.slice(i, end), className: 'text-slate-500 italic' });
      i = end;
      continue;
    }

    // String
    if (ch === '"') {
      let end = i + 1;
      while (end < source.length && source[end] !== '"') {
        if (source[end] === '\\') end++;
        end++;
      }
      if (end < source.length) end++;
      spans.push({ text: source.slice(i, end), className: 'text-emerald-300' });
      i = end;
      continue;
    }

    // Number
    if (/[0-9]/.test(ch)) {
      let end = i;
      while (end < source.length && /[0-9._]/.test(source[end])) end++;
      spans.push({ text: source.slice(i, end), className: 'text-amber-300' });
      i = end;
      continue;
    }

    // Identifier / keyword
    if (/[A-Za-z_]/.test(ch)) {
      let end = i;
      while (end < source.length && /[A-Za-z0-9_]/.test(source[end])) end++;
      const word = source.slice(i, end);
      let cls = 'text-slate-200';
      if (EFFECT_KEYWORDS.has(word)) {
        cls = 'text-rose-400 font-medium';
      } else if (BLOOD_KEYWORDS.has(word)) {
        cls = 'text-sky-300 font-medium';
      } else if (TYPE_NAMES.has(word) || /^[A-Z]/.test(word)) {
        cls = 'text-amber-200';
      } else if (source[end] === '(') {
        cls = 'text-cyan-200';
      }
      spans.push({ text: word, className: cls });
      i = end;
      continue;
    }

    // Arrow / operators / punctuation
    if (ch === '-' && source[i + 1] === '>') {
      spans.push({ text: '->', className: 'text-rose-300' });
      i += 2;
      continue;
    }

    spans.push({ text: ch, className: /[{}()\[\]]/.test(ch) ? 'text-slate-400' : 'text-slate-300' });
    i++;
  }

  return spans;
}
