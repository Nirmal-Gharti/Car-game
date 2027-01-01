import type { BloodDiagnostic, Token, TokenKind } from './types';

export const BLOOD_KEYWORDS = new Set([
  'fn',
  'struct',
  'effect',
  'op',
  'deep',
  'shallow',
  'handler',
  'for',
  'handle',
  'with',
  'perform',
  'resume',
  'return',
  'let',
  'mut',
  'if',
  'else',
  'while',
  'true',
  'false',
]);

export class BloodError extends Error {
  readonly diagnostic: BloodDiagnostic;

  constructor(message: string, line: number, col: number, phase: 'lex' | 'parse' | 'runtime') {
    super(message);
    this.name = 'BloodError';
    this.diagnostic = { message, line, col, phase };
  }
}

export function tokenizeBlood(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const peek = (offset = 0): string => (i + offset < source.length ? source[i + offset] : '\0');
  const advance = (): string => {
    const ch = source[i++];
    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  while (i < source.length) {
    const ch = peek();

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance();
      continue;
    }

    // Line comments
    if (ch === '/' && peek(1) === '/') {
      advance();
      advance();
      while (i < source.length && peek() !== '\n') {
        advance();
      }
      continue;
    }

    // Block comments
    if (ch === '/' && peek(1) === '*') {
      const startLine = line;
      const startCol = col;
      advance();
      advance();
      let closed = false;
      while (i < source.length) {
        if (peek() === '*' && peek(1) === '/') {
          advance();
          advance();
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) {
        throw new BloodError('Unterminated block comment', startLine, startCol, 'lex');
      }
      continue;
    }

    const startLine = line;
    const startCol = col;

    // String literal
    if (ch === '"') {
      advance();
      let value = '';
      let closed = false;
      while (i < source.length) {
        const c = advance();
        if (c === '"') {
          closed = true;
          break;
        }
        if (c === '\\') {
          const esc = advance();
          if (esc === 'n') value += '\n';
          else if (esc === 't') value += '\t';
          else if (esc === '"') value += '"';
          else if (esc === '\\') value += '\\';
          else value += esc;
        } else {
          value += c;
        }
      }
      if (!closed) {
        throw new BloodError('Unterminated string literal', startLine, startCol, 'lex');
      }
      tokens.push({ kind: 'string', lexeme: value, line: startLine, col: startCol });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch)) {
      let lexeme = '';
      while (/[0-9]/.test(peek())) {
        lexeme += advance();
      }
      if (peek() === '.' && /[0-9]/.test(peek(1))) {
        lexeme += advance();
        while (/[0-9]/.test(peek())) {
          lexeme += advance();
        }
      }
      // Optional type suffix like f64, f32, i32
      if (peek() === 'f' || peek() === 'i') {
        const saved = i;
        const savedCol = col;
        const savedLine = line;
        let suffix = advance();
        while (/[0-9]/.test(peek())) suffix += advance();
        if (!['f64', 'f32', 'i32', 'i64'].includes(suffix)) {
          i = saved;
          col = savedCol;
          line = savedLine;
        }
      }
      tokens.push({ kind: 'number', lexeme, line: startLine, col: startCol });
      continue;
    }

    // Identifier or keyword
    if (/[A-Za-z_]/.test(ch)) {
      let lexeme = '';
      while (/[A-Za-z0-9_]/.test(peek())) {
        lexeme += advance();
      }
      const kind: TokenKind = BLOOD_KEYWORDS.has(lexeme) ? 'keyword' : 'ident';
      tokens.push({ kind, lexeme, line: startLine, col: startCol });
      continue;
    }

    // Two-character operators
    const two = ch + peek(1);
    const twoCharMap: Record<string, TokenKind> = {
      '->': 'arrow',
      '=>': 'fatArrow',
      '==': 'eqeq',
      '!=': 'neq',
      '<=': 'lte',
      '>=': 'gte',
      '&&': 'and',
      '||': 'or',
      '+=': 'plusEq',
      '-=': 'minusEq',
      '*=': 'starEq',
      '/=': 'slashEq',
    };
    if (two in twoCharMap) {
      advance();
      advance();
      tokens.push({ kind: twoCharMap[two], lexeme: two, line: startLine, col: startCol });
      continue;
    }

    // Single-character punctuation & operators
    const oneCharMap: Record<string, TokenKind> = {
      '{': 'lbrace',
      '}': 'rbrace',
      '(': 'lparen',
      ')': 'rparen',
      '[': 'lbracket',
      ']': 'rbracket',
      ',': 'comma',
      ':': 'colon',
      ';': 'semi',
      '.': 'dot',
      '+': 'plus',
      '-': 'minus',
      '*': 'star',
      '/': 'slash',
      '%': 'percent',
      '=': 'eq',
      '<': 'lt',
      '>': 'gt',
      '!': 'bang',
    };
    if (ch in oneCharMap) {
      advance();
      tokens.push({ kind: oneCharMap[ch], lexeme: ch, line: startLine, col: startCol });
      continue;
    }

    throw new BloodError(`Unexpected character '${ch}'`, startLine, startCol, 'lex');
  }

  tokens.push({ kind: 'eof', lexeme: '', line, col });
  return tokens;
}
