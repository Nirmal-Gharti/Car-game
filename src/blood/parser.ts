import { BloodError, tokenizeBlood } from './lexer';
import type {
  Block,
  EffectDecl,
  EffectOpDecl,
  Expr,
  FnDecl,
  HandlerDecl,
  HandlerOpImpl,
  HandlerStateField,
  Param,
  ProgramAst,
  SourceLoc,
  Stmt,
  StructDecl,
  Token,
  TokenKind,
  TopDecl,
} from './types';

class Parser {
  private readonly tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token {
    const idx = Math.min(this.pos + offset, this.tokens.length - 1);
    return this.tokens[idx];
  }

  private advance(): Token {
    const tok = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return tok;
  }

  private check(kind: TokenKind, lexeme?: string): boolean {
    const tok = this.peek();
    if (tok.kind !== kind) return false;
    return lexeme === undefined || tok.lexeme === lexeme;
  }

  private match(kind: TokenKind, lexeme?: string): Token | null {
    if (this.check(kind, lexeme)) return this.advance();
    return null;
  }

  private expect(kind: TokenKind, lexeme?: string, hint?: string): Token {
    if (this.check(kind, lexeme)) return this.advance();
    const tok = this.peek();
    const got = tok.kind === 'eof' ? 'end of file' : `'${tok.lexeme}'`;
    const wanted = hint ?? (lexeme ? `'${lexeme}'` : kind);
    throw new BloodError(`Expected ${wanted}, found ${got}`, tok.line, tok.col, 'parse');
  }

  private loc(tok: Token): SourceLoc {
    return { line: tok.line, col: tok.col };
  }

  parseProgram(): ProgramAst {
    const decls: TopDecl[] = [];
    while (!this.check('eof')) {
      const tok = this.peek();
      if (this.check('keyword', 'struct')) {
        decls.push(this.parseStructDecl());
      } else if (this.check('keyword', 'effect')) {
        decls.push(this.parseEffectDecl());
      } else if (this.check('keyword', 'deep') || this.check('keyword', 'shallow') || this.check('keyword', 'handler')) {
        decls.push(this.parseHandlerDecl());
      } else if (this.check('keyword', 'fn')) {
        decls.push(this.parseFnDecl());
      } else {
        throw new BloodError(
          `Expected top-level declaration (struct, effect, deep handler, or fn), found '${tok.lexeme}'`,
          tok.line,
          tok.col,
          'parse',
        );
      }
    }
    return { decls };
  }

  private parseTypeName(): string {
    const tok = this.expect('ident', undefined, 'type name');
    return tok.lexeme;
  }

  private parseStructDecl(): StructDecl {
    const kw = this.expect('keyword', 'struct');
    const name = this.expect('ident', undefined, 'struct name').lexeme;
    this.expect('lbrace');
    const fields: { name: string; typeName: string }[] = [];
    while (!this.check('rbrace') && !this.check('eof')) {
      const fieldName = this.expect('ident', undefined, 'field name').lexeme;
      this.expect('colon');
      const typeName = this.parseTypeName();
      fields.push({ name: fieldName, typeName });
      if (!this.match('comma')) break;
    }
    this.expect('rbrace');
    return { kind: 'struct', name, fields, loc: this.loc(kw) };
  }

  private parseParams(): Param[] {
    this.expect('lparen');
    const params: Param[] = [];
    while (!this.check('rparen') && !this.check('eof')) {
      const name = this.expect('ident', undefined, 'parameter name').lexeme;
      let typeName: string | undefined;
      if (this.match('colon')) {
        typeName = this.parseTypeName();
      }
      params.push({ name, typeName });
      if (!this.match('comma')) break;
    }
    this.expect('rparen');
    return params;
  }

  private parseEffectDecl(): EffectDecl {
    const kw = this.expect('keyword', 'effect');
    const name = this.expect('ident', undefined, 'effect name').lexeme;
    this.expect('lbrace');
    const ops: EffectOpDecl[] = [];
    while (!this.check('rbrace') && !this.check('eof')) {
      if (this.match('keyword', 'op') || this.match('keyword', 'fn')) {
        const opName = this.expect('ident', undefined, 'operation name').lexeme;
        const params = this.parseParams();
        let returnType: string | undefined;
        if (this.match('arrow')) {
          if (this.match('lparen')) {
            this.expect('rparen');
            returnType = '()';
          } else {
            returnType = this.parseTypeName();
          }
        }
        this.match('semi');
        ops.push({ name: opName, params, returnType });
      } else {
        const tok = this.peek();
        throw new BloodError(`Expected 'op' declaration inside effect '${name}', found '${tok.lexeme}'`, tok.line, tok.col, 'parse');
      }
    }
    this.expect('rbrace');
    return { kind: 'effect', name, ops, loc: this.loc(kw) };
  }

  private parseHandlerDecl(): HandlerDecl {
    let isDeep = true;
    let startTok = this.peek();
    if (this.match('keyword', 'deep')) {
      isDeep = true;
    } else if (this.match('keyword', 'shallow')) {
      isDeep = false;
    }
    const handlerKw = this.expect('keyword', 'handler');
    if (!startTok) startTok = handlerKw;
    const name = this.expect('ident', undefined, 'handler name').lexeme;
    this.expect('keyword', 'for');
    const effectName = this.expect('ident', undefined, 'effect name').lexeme;
    this.expect('lbrace');

    const stateFields: HandlerStateField[] = [];
    const ops: HandlerOpImpl[] = [];
    let returnClause: { param: string; body: Block } | undefined;

    while (!this.check('rbrace') && !this.check('eof')) {
      if (this.match('keyword', 'let')) {
        const mutable = Boolean(this.match('keyword', 'mut'));
        const fieldName = this.expect('ident', undefined, 'handler state field').lexeme;
        let typeName: string | undefined;
        if (this.match('colon')) typeName = this.parseTypeName();
        let defaultExpr: Expr | undefined;
        if (this.match('eq')) defaultExpr = this.parseExpr();
        this.match('semi');
        stateFields.push({ name: fieldName, mutable, typeName, defaultExpr });
      } else if (this.match('keyword', 'return')) {
        this.expect('lparen');
        const param = this.expect('ident', undefined, 'return parameter').lexeme;
        this.expect('rparen');
        const body = this.parseBlock();
        returnClause = { param, body };
      } else if (this.check('keyword', 'op')) {
        const opKw = this.advance();
        const opName = this.expect('ident', undefined, 'operation name').lexeme;
        this.expect('lparen');
        const params: string[] = [];
        while (!this.check('rparen') && !this.check('eof')) {
          params.push(this.expect('ident', undefined, 'operation parameter').lexeme);
          if (this.match('colon')) this.parseTypeName();
          if (!this.match('comma')) break;
        }
        this.expect('rparen');
        const body = this.parseBlock();
        ops.push({ name: opName, params, body, loc: this.loc(opKw) });
      } else {
        const tok = this.peek();
        throw new BloodError(`Unexpected token '${tok.lexeme}' inside handler '${name}'`, tok.line, tok.col, 'parse');
      }
    }

    this.expect('rbrace');
    return { kind: 'handler', isDeep, name, effectName, stateFields, returnClause, ops, loc: this.loc(startTok) };
  }

  private parseFnDecl(): FnDecl {
    const kw = this.expect('keyword', 'fn');
    const name = this.expect('ident', undefined, 'function name').lexeme;
    const params = this.parseParams();
    let returnType: string | undefined;
    const effects: string[] = [];

    if (this.match('arrow')) {
      if (this.match('lparen')) {
        this.expect('rparen');
        returnType = '()';
      } else {
        returnType = this.parseTypeName();
      }
    }

    // Effect row annotation: / {EffectA, EffectB}
    if (this.match('slash')) {
      this.expect('lbrace');
      while (!this.check('rbrace') && !this.check('eof')) {
        effects.push(this.expect('ident', undefined, 'effect name').lexeme);
        if (!this.match('comma')) break;
      }
      this.expect('rbrace');
    }

    const body = this.parseBlock();
    return { kind: 'fn', name, params, returnType, effects, body, loc: this.loc(kw) };
  }

  private parseBlock(): Block {
    const open = this.expect('lbrace');
    const stmts: Stmt[] = [];
    let tail: Expr | undefined;

    while (!this.check('rbrace') && !this.check('eof')) {
      if (this.check('keyword', 'let')) {
        stmts.push(this.parseLetStmt());
      } else if (this.check('keyword', 'while')) {
        stmts.push(this.parseWhileStmt());
      } else if (this.check('keyword', 'return')) {
        const kw = this.advance();
        let value: Expr | undefined;
        if (!this.check('semi') && !this.check('rbrace')) {
          value = this.parseExpr();
        }
        this.match('semi');
        stmts.push({ kind: 'return', value, loc: this.loc(kw) });
      } else {
        const expr = this.parseExpr();

        // Check for assignment operators: =, +=, -=, *=, /=
        const assignTok = this.matchAssignOp();
        if (assignTok) {
          const rhs = this.parseExpr();
          this.match('semi');
          if (expr.kind === 'ident') {
            stmts.push({
              kind: 'assign',
              target: expr.name,
              op: assignTok.lexeme as '=' | '+=' | '-=' | '*=' | '/=',
              value: rhs,
              loc: expr.loc,
            });
          } else if (expr.kind === 'member') {
            stmts.push({
              kind: 'assign',
              target: { object: expr.object, field: expr.field },
              op: assignTok.lexeme as '=' | '+=' | '-=' | '*=' | '/=',
              value: rhs,
              loc: expr.loc,
            });
          } else {
            throw new BloodError('Invalid assignment target', expr.loc.line, expr.loc.col, 'parse');
          }
        } else if (this.match('semi')) {
          stmts.push({ kind: 'expr', expr, loc: expr.loc });
        } else if (this.check('rbrace')) {
          tail = expr;
          break;
        } else {
          // Allow newline-separated statements like Blood/Koka after block expressions or calls
          stmts.push({ kind: 'expr', expr, loc: expr.loc });
        }
      }
    }

    this.expect('rbrace');
    return { stmts, tail, loc: this.loc(open) };
  }

  private matchAssignOp(): Token | null {
    const kinds: TokenKind[] = ['eq', 'plusEq', 'minusEq', 'starEq', 'slashEq'];
    for (const k of kinds) {
      const m = this.match(k);
      if (m) return m;
    }
    return null;
  }

  private parseLetStmt(): Stmt {
    const kw = this.expect('keyword', 'let');
    const mutable = Boolean(this.match('keyword', 'mut'));
    const name = this.expect('ident', undefined, 'variable name').lexeme;
    let typeName: string | undefined;
    if (this.match('colon')) {
      typeName = this.parseTypeName();
    }
    this.expect('eq');
    const value = this.parseExpr();
    this.match('semi');
    return { kind: 'let', name, mutable, typeName, value, loc: this.loc(kw) };
  }

  private parseWhileStmt(): Stmt {
    const kw = this.expect('keyword', 'while');
    const cond = this.parseExpr();
    const body = this.parseBlock();
    return { kind: 'while', cond, body, loc: this.loc(kw) };
  }

  private parseExpr(): Expr {
    return this.parseHandle();
  }

  private parseHandle(): Expr {
    if (this.check('keyword', 'handle')) {
      const kw = this.advance();
      const body = this.parseExpr();
      this.expect('keyword', 'with');
      const handlerName = this.expect('ident', undefined, 'handler name').lexeme;
      const initFields: { name: string; value: Expr }[] = [];
      if (this.match('lbrace')) {
        while (!this.check('rbrace') && !this.check('eof')) {
          const fname = this.expect('ident', undefined, 'handler field name').lexeme;
          this.expect('colon');
          const value = this.parseExpr();
          initFields.push({ name: fname, value });
          if (!this.match('comma')) break;
        }
        this.expect('rbrace');
      }
      return { kind: 'handle', body, handlerName, initFields, loc: this.loc(kw) };
    }
    return this.parseOr();
  }

  private parseOr(): Expr {
    let expr = this.parseAnd();
    while (this.match('or')) {
      const op = this.peek(-1);
      const right = this.parseAnd();
      expr = { kind: 'binary', op: op.lexeme, left: expr, right, loc: this.loc(op) };
    }
    return expr;
  }

  private parseAnd(): Expr {
    let expr = this.parseEquality();
    while (this.match('and')) {
      const op = this.peek(-1);
      const right = this.parseEquality();
      expr = { kind: 'binary', op: op.lexeme, left: expr, right, loc: this.loc(op) };
    }
    return expr;
  }

  private parseEquality(): Expr {
    let expr = this.parseComparison();
    while (this.check('eqeq') || this.check('neq')) {
      const op = this.advance();
      const right = this.parseComparison();
      expr = { kind: 'binary', op: op.lexeme, left: expr, right, loc: this.loc(op) };
    }
    return expr;
  }

  private parseComparison(): Expr {
    let expr = this.parseTerm();
    while (this.check('lt') || this.check('lte') || this.check('gt') || this.check('gte')) {
      const op = this.advance();
      const right = this.parseTerm();
      expr = { kind: 'binary', op: op.lexeme, left: expr, right, loc: this.loc(op) };
    }
    return expr;
  }

  private parseTerm(): Expr {
    let expr = this.parseFactor();
    while (this.check('plus') || this.check('minus')) {
      const op = this.advance();
      const right = this.parseFactor();
      expr = { kind: 'binary', op: op.lexeme, left: expr, right, loc: this.loc(op) };
    }
    return expr;
  }

  private parseFactor(): Expr {
    let expr = this.parseUnary();
    while (this.check('star') || this.check('slash') || this.check('percent')) {
      const op = this.advance();
      const right = this.parseUnary();
      expr = { kind: 'binary', op: op.lexeme, left: expr, right, loc: this.loc(op) };
    }
    return expr;
  }

  private parseUnary(): Expr {
    if (this.check('minus') || this.check('bang')) {
      const op = this.advance();
      const operand = this.parseUnary();
      return { kind: 'unary', op: op.lexeme as '-' | '!', operand, loc: this.loc(op) };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (this.match('dot')) {
      const field = this.expect('ident', undefined, 'field name').lexeme;
      expr = { kind: 'member', object: expr, field, loc: expr.loc };
    }
    return expr;
  }

  private parseArgList(): Expr[] {
    this.expect('lparen');
    const args: Expr[] = [];
    while (!this.check('rparen') && !this.check('eof')) {
      args.push(this.parseExpr());
      if (!this.match('comma')) break;
    }
    this.expect('rparen');
    return args;
  }

  private parsePrimary(): Expr {
    const tok = this.peek();

    if (this.match('number')) {
      return { kind: 'number', value: parseFloat(tok.lexeme), loc: this.loc(tok) };
    }
    if (this.match('string')) {
      return { kind: 'string', value: tok.lexeme, loc: this.loc(tok) };
    }
    if (this.match('keyword', 'true')) {
      return { kind: 'bool', value: true, loc: this.loc(tok) };
    }
    if (this.match('keyword', 'false')) {
      return { kind: 'bool', value: false, loc: this.loc(tok) };
    }

    if (this.match('keyword', 'perform')) {
      const effectName = this.expect('ident', undefined, 'effect name').lexeme;
      this.expect('dot');
      const opName = this.expect('ident', undefined, 'operation name').lexeme;
      const args = this.parseArgList();
      return { kind: 'perform', effectName, opName, args, loc: this.loc(tok) };
    }

    if (this.match('keyword', 'resume')) {
      this.expect('lparen');
      const value: Expr = this.check('rparen')
        ? { kind: 'unit', loc: this.loc(tok) }
        : this.parseExpr();
      this.expect('rparen');
      return { kind: 'resume', value, loc: this.loc(tok) };
    }

    if (this.match('keyword', 'if')) {
      const cond = this.parseExpr();
      const thenBlock = this.parseBlock();
      let elseBlock: Block | undefined;
      if (this.match('keyword', 'else')) {
        if (this.check('keyword', 'if')) {
          const nestedIf = this.parsePrimary();
          elseBlock = { stmts: [], tail: nestedIf, loc: nestedIf.loc };
        } else {
          elseBlock = this.parseBlock();
        }
      }
      return { kind: 'if', cond, thenBlock, elseBlock, loc: this.loc(tok) };
    }

    if (this.check('lbrace')) {
      const block = this.parseBlock();
      return { kind: 'block', block, loc: block.loc };
    }

    if (this.match('lparen')) {
      if (this.match('rparen')) {
        return { kind: 'unit', loc: this.loc(tok) };
      }
      const inner = this.parseExpr();
      this.expect('rparen');
      return inner;
    }

    if (this.match('ident')) {
      if (this.check('lparen')) {
        const args = this.parseArgList();
        return { kind: 'call', callee: tok.lexeme, args, loc: this.loc(tok) };
      }
      // Struct literal: CapitalizedIdent { field: expr, ... }
      if (/^[A-Z]/.test(tok.lexeme) && this.check('lbrace') && this.looksLikeStructLiteral()) {
        this.advance(); // consume '{'
        const fields: { name: string; value: Expr }[] = [];
        while (!this.check('rbrace') && !this.check('eof')) {
          const fname = this.expect('ident', undefined, 'field name').lexeme;
          this.expect('colon');
          const value = this.parseExpr();
          fields.push({ name: fname, value });
          if (!this.match('comma')) break;
        }
        this.expect('rbrace');
        return { kind: 'structLit', typeName: tok.lexeme, fields, loc: this.loc(tok) };
      }
      return { kind: 'ident', name: tok.lexeme, loc: this.loc(tok) };
    }

    throw new BloodError(
      `Unexpected token '${tok.lexeme || 'EOF'}'`,
      tok.line,
      tok.col,
      'parse',
    );
  }

  private looksLikeStructLiteral(): boolean {
    const next1 = this.peek(1);
    const next2 = this.peek(2);
    if (next1.kind === 'rbrace') return true;
    return next1.kind === 'ident' && next2.kind === 'colon';
  }
}

export function parseBlood(source: string): ProgramAst {
  const tokens = tokenizeBlood(source);
  const parser = new Parser(tokens);
  return parser.parseProgram();
}
