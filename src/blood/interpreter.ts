import { BloodError } from './lexer';
import { parseBlood } from './parser';
import {
  DEFAULT_VEHICLE_OUTPUT,
  type BloodDiagnostic,
  type BloodValue,
  type BloodVehicleOutput,
  type Block,
  type EffectDecl,
  type EffectTraceEntry,
  type Expr,
  type FnDecl,
  type HandlerDecl,
  type ProgramAst,
  type Stmt,
  type StructDecl,
} from './types';

interface Scope {
  vars: Map<string, { value: BloodValue; mutable: boolean }>;
  parent: Scope | null;
}

class ReturnSignal {
  readonly value: BloodValue;
  constructor(value: BloodValue) {
    this.value = value;
  }
}

class ResumeSignal {
  readonly value: BloodValue;
  constructor(value: BloodValue) {
    this.value = value;
  }
}

interface ActiveHandler {
  decl: HandlerDecl;
  scope: Scope;
  stateKey: string;
}

function makeScope(parent: Scope | null): Scope {
  return { vars: new Map(), parent };
}

function lookupVar(scope: Scope, name: string): { value: BloodValue; mutable: boolean } | null {
  let cur: Scope | null = scope;
  while (cur) {
    const entry = cur.vars.get(name);
    if (entry) return entry;
    cur = cur.parent;
  }
  return null;
}

function asNumber(v: BloodValue, locLine: number, locCol: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  throw new BloodError(`Expected number, got ${formatValue(v)}`, locLine, locCol, 'runtime');
}

function asBool(v: BloodValue): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v.length > 0;
  return false;
}

function isStruct(v: BloodValue): v is { __struct: string; fields: Record<string, BloodValue> } {
  return v !== null && typeof v === 'object' && '__struct' in v;
}

function formatValue(v: BloodValue): string {
  if (v === null) return '()';
  if (typeof v === 'number') {
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  }
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return `"${v}"`;
  return `${v.__struct}{...}`;
}

const MATH_BUILTINS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  abs: (x) => Math.abs(x),
  sqrt: (x) => Math.sqrt(Math.max(0, x)),
  pow: (x, y) => Math.pow(x, y),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  min: (a, b) => Math.min(a, b),
  max: (a, b) => Math.max(a, b),
  clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  lerp: (a, b, t) => a + (b - a) * t,
  smoothstep: (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1)));
    return t * t * (3 - 2 * t);
  },
  sign: (x) => (x > 0 ? 1 : x < 0 ? -1 : 0),
  exp: (x) => Math.exp(x),
  atan2: (y, x) => Math.atan2(y, x),
  pi: () => Math.PI,
};

export interface ExecutionFrameResult {
  output: BloodVehicleOutput;
  trace: EffectTraceEntry[];
  error?: BloodDiagnostic;
}

export class BloodRuntime {
  readonly ast: ProgramAst;
  readonly structs = new Map<string, StructDecl>();
  readonly effects = new Map<string, EffectDecl>();
  readonly handlers = new Map<string, HandlerDecl>();
  readonly functions = new Map<string, FnDecl>();

  private persistentHandlerScopes = new Map<string, Scope>();
  private handlerStack: ActiveHandler[] = [];
  private trace: EffectTraceEntry[] = [];
  private steps = 0;
  private readonly maxSteps = 25000;
  private lastOutput: BloodVehicleOutput = { ...DEFAULT_VEHICLE_OUTPUT };

  private constructor(ast: ProgramAst) {
    this.ast = ast;
    for (const decl of ast.decls) {
      if (decl.kind === 'struct') this.structs.set(decl.name, decl);
      else if (decl.kind === 'effect') this.effects.set(decl.name, decl);
      else if (decl.kind === 'handler') this.handlers.set(decl.name, decl);
      else if (decl.kind === 'fn') this.functions.set(decl.name, decl);
    }
  }

  static compile(
    source: string,
  ): { ok: true; runtime: BloodRuntime } | { ok: false; diagnostic: BloodDiagnostic } {
    try {
      const ast = parseBlood(source);
      const runtime = new BloodRuntime(ast);
      if (!runtime.functions.has('run_frame') && !runtime.functions.has('main')) {
        return {
          ok: false,
          diagnostic: {
            message: 'Missing entry function: define `fn run_frame(t: f64, dt: f64) -> Telemetry`',
            line: 1,
            col: 1,
            phase: 'parse',
          },
        };
      }
      // Dry-run one tiny frame to validate handler bindings and effect operations early
      const test = runtime.stepFrame(0.01, 0.016);
      if (test.error) {
        return { ok: false, diagnostic: test.error };
      }
      runtime.reset();
      return { ok: true, runtime };
    } catch (err) {
      if (err instanceof BloodError) {
        return { ok: false, diagnostic: err.diagnostic };
      }
      return {
        ok: false,
        diagnostic: {
          message: err instanceof Error ? err.message : String(err),
          line: 1,
          col: 1,
          phase: 'parse',
        },
      };
    }
  }

  reset(): void {
    this.persistentHandlerScopes.clear();
    this.handlerStack = [];
    this.trace = [];
    this.lastOutput = { ...DEFAULT_VEHICLE_OUTPUT };
  }

  getSummary() {
    return {
      structs: Array.from(this.structs.keys()),
      effects: Array.from(this.effects.values()).map((e) => ({
        name: e.name,
        ops: e.ops.map((o) => o.name),
      })),
      handlers: Array.from(this.handlers.values()).map((h) => ({
        name: h.name,
        effectName: h.effectName,
        isDeep: h.isDeep,
      })),
      functions: Array.from(this.functions.keys()),
    };
  }

  stepFrame(t: number, dt: number): ExecutionFrameResult {
    this.steps = 0;
    this.handlerStack = [];
    this.trace = [];
    const safeDt = Math.max(0.001, Math.min(0.05, Number.isFinite(dt) ? dt : 0.016));
    const safeT = Number.isFinite(t) ? t : 0;

    try {
      const entry = this.functions.get('run_frame') ?? this.functions.get('main')!;
      const args: BloodValue[] = entry.params.length >= 2 ? [safeT, safeDt] : entry.params.length === 1 ? [safeT] : [];
      const result = this.callFn(entry, args, { line: entry.loc.line, col: entry.loc.col });
      const output = this.extractVehicleOutput(result);
      this.lastOutput = output;
      return { output, trace: this.trace.slice(0, 16) };
    } catch (err) {
      if (err instanceof BloodError) {
        return { output: this.lastOutput, trace: this.trace, error: err.diagnostic };
      }
      return {
        output: this.lastOutput,
        trace: this.trace,
        error: {
          message: err instanceof Error ? err.message : String(err),
          line: 1,
          col: 1,
          phase: 'runtime',
        },
      };
    }
  }

  private bumpStep(line: number, col: number): void {
    this.steps++;
    if (this.steps > this.maxSteps) {
      throw new BloodError('Execution step limit exceeded (possible infinite loop)', line, col, 'runtime');
    }
  }

  private callFn(fn: FnDecl, args: BloodValue[], loc: { line: number; col: number }): BloodValue {
    const scope = makeScope(null);
    for (let i = 0; i < fn.params.length; i++) {
      scope.vars.set(fn.params[i].name, {
        value: i < args.length ? args[i] : null,
        mutable: false,
      });
    }
    try {
      return this.evalBlock(fn.body, scope);
    } catch (sig) {
      if (sig instanceof ReturnSignal) {
        return sig.value;
      }
      if (sig instanceof ResumeSignal) {
        throw new BloodError('`resume` can only be called inside an effect handler operation', loc.line, loc.col, 'runtime');
      }
      throw sig;
    }
  }

  private evalBlock(block: Block, parentScope: Scope): BloodValue {
    const scope = makeScope(parentScope);
    for (const stmt of block.stmts) {
      this.execStmt(stmt, scope);
    }
    if (block.tail) {
      return this.evalExpr(block.tail, scope);
    }
    return null;
  }

  private execStmt(stmt: Stmt, scope: Scope): void {
    this.bumpStep(stmt.loc.line, stmt.loc.col);
    switch (stmt.kind) {
      case 'let': {
        const val = this.evalExpr(stmt.value, scope);
        scope.vars.set(stmt.name, { value: val, mutable: stmt.mutable });
        break;
      }
      case 'assign': {
        const rhs = this.evalExpr(stmt.value, scope);
        if (typeof stmt.target === 'string') {
          const entry = lookupVar(scope, stmt.target);
          if (!entry) {
            throw new BloodError(`Undefined variable '${stmt.target}'`, stmt.loc.line, stmt.loc.col, 'runtime');
          }
          if (!entry.mutable) {
            throw new BloodError(`Cannot mutate immutable variable '${stmt.target}'`, stmt.loc.line, stmt.loc.col, 'runtime');
          }
          entry.value = this.applyCompoundOp(entry.value, stmt.op, rhs, stmt.loc.line, stmt.loc.col);
        } else {
          const obj = this.evalExpr(stmt.target.object, scope);
          if (!isStruct(obj)) {
            throw new BloodError('Cannot assign field on non-struct value', stmt.loc.line, stmt.loc.col, 'runtime');
          }
          const cur = obj.fields[stmt.target.field] ?? 0;
          obj.fields[stmt.target.field] = this.applyCompoundOp(cur, stmt.op, rhs, stmt.loc.line, stmt.loc.col);
        }
        break;
      }
      case 'while': {
        let guard = 0;
        while (asBool(this.evalExpr(stmt.cond, scope))) {
          guard++;
          if (guard > 2000) {
            throw new BloodError('While loop exceeded 2,000 iterations in a single frame', stmt.loc.line, stmt.loc.col, 'runtime');
          }
          this.evalBlock(stmt.body, scope);
        }
        break;
      }
      case 'return': {
        const val = stmt.value ? this.evalExpr(stmt.value, scope) : null;
        throw new ReturnSignal(val);
      }
      case 'expr': {
        this.evalExpr(stmt.expr, scope);
        break;
      }
    }
  }

  private applyCompoundOp(
    lhs: BloodValue,
    op: '=' | '+=' | '-=' | '*=' | '/=',
    rhs: BloodValue,
    line: number,
    col: number,
  ): BloodValue {
    if (op === '=') return rhs;
    const a = asNumber(lhs, line, col);
    const b = asNumber(rhs, line, col);
    if (op === '+=') return a + b;
    if (op === '-=') return a - b;
    if (op === '*=') return a * b;
    if (op === '/=') return b === 0 ? 0 : a / b;
    return rhs;
  }

  private evalExpr(expr: Expr, scope: Scope): BloodValue {
    this.bumpStep(expr.loc.line, expr.loc.col);

    switch (expr.kind) {
      case 'number':
        return expr.value;
      case 'bool':
        return expr.value;
      case 'string':
        return expr.value;
      case 'unit':
        return null;
      case 'ident': {
        const found = lookupVar(scope, expr.name);
        if (!found) {
          throw new BloodError(`Undefined identifier '${expr.name}'`, expr.loc.line, expr.loc.col, 'runtime');
        }
        return found.value;
      }
      case 'unary': {
        const v = this.evalExpr(expr.operand, scope);
        if (expr.op === '-') return -asNumber(v, expr.loc.line, expr.loc.col);
        return !asBool(v);
      }
      case 'binary': {
        if (expr.op === '&&') {
          return asBool(this.evalExpr(expr.left, scope)) && asBool(this.evalExpr(expr.right, scope));
        }
        if (expr.op === '||') {
          return asBool(this.evalExpr(expr.left, scope)) || asBool(this.evalExpr(expr.right, scope));
        }
        const left = this.evalExpr(expr.left, scope);
        const right = this.evalExpr(expr.right, scope);
        if (expr.op === '==') return left === right;
        if (expr.op === '!=') return left !== right;
        if (expr.op === '+' && (typeof left === 'string' || typeof right === 'string')) {
          return String(left ?? '') + String(right ?? '');
        }
        const a = asNumber(left, expr.loc.line, expr.loc.col);
        const b = asNumber(right, expr.loc.line, expr.loc.col);
        switch (expr.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return b === 0 ? 0 : a / b;
          case '%': return b === 0 ? 0 : a % b;
          case '<': return a < b;
          case '<=': return a <= b;
          case '>': return a > b;
          case '>=': return a >= b;
          default:
            throw new BloodError(`Unsupported operator '${expr.op}'`, expr.loc.line, expr.loc.col, 'runtime');
        }
      }
      case 'call': {
        const evaluatedArgs = expr.args.map((a) => this.evalExpr(a, scope));
        if (expr.callee in MATH_BUILTINS) {
          const numArgs = evaluatedArgs.map((a) => asNumber(a, expr.loc.line, expr.loc.col));
          const res = MATH_BUILTINS[expr.callee](...numArgs);
          return Number.isFinite(res) ? res : 0;
        }
        const fn = this.functions.get(expr.callee);
        if (!fn) {
          throw new BloodError(`Unknown function '${expr.callee}'`, expr.loc.line, expr.loc.col, 'runtime');
        }
        return this.callFn(fn, evaluatedArgs, expr.loc);
      }
      case 'member': {
        const obj = this.evalExpr(expr.object, scope);
        if (!isStruct(obj)) {
          throw new BloodError(`Cannot read field '.${expr.field}' on ${formatValue(obj)}`, expr.loc.line, expr.loc.col, 'runtime');
        }
        if (!(expr.field in obj.fields)) {
          throw new BloodError(`Struct '${obj.__struct}' has no field '${expr.field}'`, expr.loc.line, expr.loc.col, 'runtime');
        }
        return obj.fields[expr.field];
      }
      case 'structLit': {
        const fields: Record<string, BloodValue> = {};
        for (const f of expr.fields) {
          fields[f.name] = this.evalExpr(f.value, scope);
        }
        return { __struct: expr.typeName, fields };
      }
      case 'if': {
        if (asBool(this.evalExpr(expr.cond, scope))) {
          return this.evalBlock(expr.thenBlock, scope);
        }
        if (expr.elseBlock) {
          return this.evalBlock(expr.elseBlock, scope);
        }
        return null;
      }
      case 'block':
        return this.evalBlock(expr.block, scope);
      case 'handle': {
        const handlerDecl = this.handlers.get(expr.handlerName);
        if (!handlerDecl) {
          throw new BloodError(`Unknown handler '${expr.handlerName}'`, expr.loc.line, expr.loc.col, 'runtime');
        }
        const stateKey = `${handlerDecl.name}@${expr.loc.line}:${expr.loc.col}`;
        let handlerScope = handlerDecl.isDeep ? this.persistentHandlerScopes.get(stateKey) : undefined;
        if (!handlerScope) {
          handlerScope = makeScope(null);
          const initMap = new Map(expr.initFields.map((f) => [f.name, f.value]));
          for (const field of handlerDecl.stateFields) {
            const initExpr = initMap.get(field.name) ?? field.defaultExpr;
            const value = initExpr ? this.evalExpr(initExpr, scope) : 0;
            handlerScope.vars.set(field.name, { value, mutable: field.mutable });
          }
          // Allow init fields even if declared inline
          for (const f of expr.initFields) {
            if (!handlerScope.vars.has(f.name)) {
              handlerScope.vars.set(f.name, { value: this.evalExpr(f.value, scope), mutable: true });
            }
          }
          if (handlerDecl.isDeep) {
            this.persistentHandlerScopes.set(stateKey, handlerScope);
          }
        }

        const active: ActiveHandler = { decl: handlerDecl, scope: handlerScope, stateKey };
        this.handlerStack.push(active);
        let bodyResult: BloodValue;
        try {
          bodyResult = this.evalExpr(expr.body, scope);
        } finally {
          this.handlerStack.pop();
        }

        if (handlerDecl.returnClause) {
          const retScope = makeScope(handlerScope);
          retScope.vars.set(handlerDecl.returnClause.param, { value: bodyResult, mutable: false });
          return this.evalBlock(handlerDecl.returnClause.body, retScope);
        }
        return bodyResult;
      }
      case 'perform': {
        const argVals = expr.args.map((a) => this.evalExpr(a, scope));
        // Search active handler stack from innermost to outermost
        let matchedIdx = -1;
        for (let i = this.handlerStack.length - 1; i >= 0; i--) {
          if (this.handlerStack[i].decl.effectName === expr.effectName) {
            matchedIdx = i;
            break;
          }
        }
        if (matchedIdx < 0) {
          throw new BloodError(
            `Unhandled effect '${expr.effectName}.${expr.opName}' — wrap call in \`handle ... with <Handler>\``,
            expr.loc.line,
            expr.loc.col,
            'runtime',
          );
        }
        const handler = this.handlerStack[matchedIdx];
        const opImpl = handler.decl.ops.find((o) => o.name === expr.opName);
        if (!opImpl) {
          throw new BloodError(
            `Handler '${handler.decl.name}' does not implement op '${expr.opName}' for effect '${expr.effectName}'`,
            expr.loc.line,
            expr.loc.col,
            'runtime',
          );
        }

        const opScope = makeScope(handler.scope);
        for (let i = 0; i < opImpl.params.length; i++) {
          opScope.vars.set(opImpl.params[i], {
            value: i < argVals.length ? argVals[i] : null,
            mutable: false,
          });
        }

        let resumedValue: BloodValue = null;
        // Temporarily expose outer handlers above this handler so an op can perform outer effects
        const savedTail = this.handlerStack.splice(matchedIdx);
        try {
          resumedValue = this.evalBlock(opImpl.body, opScope);
        } catch (sig) {
          if (sig instanceof ResumeSignal) {
            resumedValue = sig.value;
          } else {
            throw sig;
          }
        } finally {
          this.handlerStack.push(...savedTail);
        }

        if (this.trace.length < 16) {
          this.trace.push({
            effectName: expr.effectName,
            opName: expr.opName,
            handlerName: handler.decl.name,
            args: argVals.map((v) => formatValue(v)),
            resumedWith: formatValue(resumedValue),
          });
        }

        return resumedValue;
      }
      case 'resume': {
        const val = this.evalExpr(expr.value, scope);
        throw new ResumeSignal(val);
      }
    }
  }

  private extractVehicleOutput(val: BloodValue): BloodVehicleOutput {
    if (!isStruct(val)) {
      return { ...this.lastOutput };
    }
    const f = val.fields;
    const num = (key: string, fallback: number): number => {
      const v = f[key];
      return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    };
    const str = (key: string, fallback: string): string => {
      const v = f[key];
      return typeof v === 'string' ? v : fallback;
    };

    const speedMs = Math.max(0, Math.min(95, num('speed', 22)));
    const speedKmh = speedMs * 3.6;

    return {
      speedMs,
      speedKmh,
      throttle: Math.max(0, Math.min(1, num('throttle', 0.3))),
      brake: Math.max(0, Math.min(1, num('brake', 0))),
      steer: Math.max(-0.55, Math.min(0.55, num('steer', 0))),
      lateralPos: Math.max(-4.2, Math.min(4.2, num('lat_pos', 0))),
      yawAngle: Math.max(-0.45, Math.min(0.45, num('yaw', 0))),
      pitchDeg: Math.max(-6, Math.min(6, num('pitch_deg', 0))),
      rollDeg: Math.max(-8, Math.min(8, num('roll_deg', 0))),
      heaveM: Math.max(-0.08, Math.min(0.08, num('heave', 0))),
      gear: Math.max(1, Math.min(6, Math.round(num('gear', 3)))),
      rpm: Math.max(950, Math.min(8800, num('rpm', 3200))),
      headlights: Math.max(0, Math.min(1, num('headlights', 1))),
      highBeam: Math.max(0, Math.min(1, num('high_beam', 0))),
      brakeLight: Math.max(0, Math.min(1, num('brake_light', 0))),
      leftSignal: Math.max(0, Math.min(1, num('left_signal', 0))),
      rightSignal: Math.max(0, Math.min(1, num('right_signal', 0))),
      wingAngleDeg: Math.max(0, Math.min(34, num('wing_deg', 4))),
      rotorHeat: Math.max(0, Math.min(1, num('rotor_heat', 0))),
      turboPsi: Math.max(0, Math.min(26, num('turbo_psi', 2))),
      wheelSlip: Math.max(0, Math.min(1, num('slip', 0))),
      phaseLabel: str('phase', 'Driving'),
      roadCurve: Math.max(-0.02, Math.min(0.02, num('road_curve', 0))),
    };
  }
}
