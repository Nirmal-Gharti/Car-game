export type TokenKind =
  | 'ident'
  | 'number'
  | 'string'
  | 'keyword'
  | 'lbrace'
  | 'rbrace'
  | 'lparen'
  | 'rparen'
  | 'lbracket'
  | 'rbracket'
  | 'comma'
  | 'colon'
  | 'semi'
  | 'dot'
  | 'arrow'
  | 'fatArrow'
  | 'plus'
  | 'minus'
  | 'star'
  | 'slash'
  | 'percent'
  | 'eq'
  | 'eqeq'
  | 'neq'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'and'
  | 'or'
  | 'bang'
  | 'plusEq'
  | 'minusEq'
  | 'starEq'
  | 'slashEq'
  | 'eof';

export interface Token {
  kind: TokenKind;
  lexeme: string;
  line: number;
  col: number;
}

export interface SourceLoc {
  line: number;
  col: number;
}

export type Stmt =
  | { kind: 'let'; name: string; mutable: boolean; typeName?: string; value: Expr; loc: SourceLoc }
  | { kind: 'assign'; target: string | { object: Expr; field: string }; op: '=' | '+=' | '-=' | '*=' | '/='; value: Expr; loc: SourceLoc }
  | { kind: 'while'; cond: Expr; body: Block; loc: SourceLoc }
  | { kind: 'return'; value?: Expr; loc: SourceLoc }
  | { kind: 'expr'; expr: Expr; loc: SourceLoc };

export interface Block {
  stmts: Stmt[];
  tail?: Expr;
  loc: SourceLoc;
}

export type Expr =
  | { kind: 'number'; value: number; loc: SourceLoc }
  | { kind: 'bool'; value: boolean; loc: SourceLoc }
  | { kind: 'string'; value: string; loc: SourceLoc }
  | { kind: 'unit'; loc: SourceLoc }
  | { kind: 'ident'; name: string; loc: SourceLoc }
  | { kind: 'unary'; op: '-' | '!'; operand: Expr; loc: SourceLoc }
  | { kind: 'binary'; op: string; left: Expr; right: Expr; loc: SourceLoc }
  | { kind: 'call'; callee: string; args: Expr[]; loc: SourceLoc }
  | { kind: 'member'; object: Expr; field: string; loc: SourceLoc }
  | { kind: 'structLit'; typeName: string; fields: { name: string; value: Expr }[]; loc: SourceLoc }
  | { kind: 'if'; cond: Expr; thenBlock: Block; elseBlock?: Block; loc: SourceLoc }
  | { kind: 'block'; block: Block; loc: SourceLoc }
  | { kind: 'perform'; effectName: string; opName: string; args: Expr[]; loc: SourceLoc }
  | { kind: 'resume'; value: Expr; loc: SourceLoc }
  | { kind: 'handle'; body: Expr; handlerName: string; initFields: { name: string; value: Expr }[]; loc: SourceLoc };

export interface Param {
  name: string;
  typeName?: string;
}

export interface StructDecl {
  kind: 'struct';
  name: string;
  fields: { name: string; typeName: string }[];
  loc: SourceLoc;
}

export interface EffectOpDecl {
  name: string;
  params: Param[];
  returnType?: string;
}

export interface EffectDecl {
  kind: 'effect';
  name: string;
  ops: EffectOpDecl[];
  loc: SourceLoc;
}

export interface HandlerStateField {
  name: string;
  mutable: boolean;
  typeName?: string;
  defaultExpr?: Expr;
}

export interface HandlerOpImpl {
  name: string;
  params: string[];
  body: Block;
  loc: SourceLoc;
}

export interface HandlerDecl {
  kind: 'handler';
  isDeep: boolean;
  name: string;
  effectName: string;
  stateFields: HandlerStateField[];
  returnClause?: { param: string; body: Block };
  ops: HandlerOpImpl[];
  loc: SourceLoc;
}

export interface FnDecl {
  kind: 'fn';
  name: string;
  params: Param[];
  returnType?: string;
  effects: string[];
  body: Block;
  loc: SourceLoc;
}

export type TopDecl = StructDecl | EffectDecl | HandlerDecl | FnDecl;

export interface ProgramAst {
  decls: TopDecl[];
}

export interface BloodDiagnostic {
  message: string;
  line: number;
  col: number;
  phase: 'lex' | 'parse' | 'runtime';
}

export type BloodValue =
  | number
  | boolean
  | string
  | null
  | { __struct: string; fields: Record<string, BloodValue> };

export interface EffectTraceEntry {
  effectName: string;
  opName: string;
  handlerName: string;
  args: string[];
  resumedWith: string;
}

export interface BloodVehicleOutput {
  speedMs: number;
  speedKmh: number;
  throttle: number;
  brake: number;
  steer: number;
  lateralPos: number;
  yawAngle: number;
  pitchDeg: number;
  rollDeg: number;
  heaveM: number;
  gear: number;
  rpm: number;
  headlights: number;
  highBeam: number;
  brakeLight: number;
  leftSignal: number;
  rightSignal: number;
  wingAngleDeg: number;
  rotorHeat: number;
  turboPsi: number;
  wheelSlip: number;
  phaseLabel: string;
  roadCurve: number;
}

export const DEFAULT_VEHICLE_OUTPUT: BloodVehicleOutput = {
  speedMs: 22,
  speedKmh: 79.2,
  throttle: 0.35,
  brake: 0,
  steer: 0,
  lateralPos: 0,
  yawAngle: 0,
  pitchDeg: 0,
  rollDeg: 0,
  heaveM: 0,
  gear: 3,
  rpm: 3200,
  headlights: 1,
  highBeam: 0,
  brakeLight: 0,
  leftSignal: 0,
  rightSignal: 0,
  wingAngleDeg: 4,
  rotorHeat: 0.05,
  turboPsi: 4,
  wheelSlip: 0,
  phaseLabel: 'Cruising',
  roadCurve: 0,
};
