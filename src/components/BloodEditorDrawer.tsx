import { useMemo, useRef, useState } from 'react';
import { Play, RotateCcw, X, AlertCircle, Code2, Activity } from 'lucide-react';
import type { BloodDiagnostic, EffectTraceEntry } from '../blood/types';
import { BLOOD_PRESETS } from '../blood/presets';
import { tokenizeForHighlight } from '../blood/highlighter';

interface BloodEditorDrawerProps {
  open: boolean;
  onClose: () => void;
  source: string;
  onSourceChange: (value: string) => void;
  activePresetId: string;
  onSelectPreset: (id: string) => void;
  onRunCode: () => void;
  onResetPreset: () => void;
  diagnostic: BloodDiagnostic | null;
  dirty: boolean;
  trace: EffectTraceEntry[];
  summary: {
    structs: string[];
    effects: { name: string; ops: string[] }[];
    handlers: { name: string; effectName: string; isDeep: boolean }[];
    functions: string[];
  };
}

export function BloodEditorDrawer({
  open,
  onClose,
  source,
  onSourceChange,
  activePresetId,
  onSelectPreset,
  onRunCode,
  onResetPreset,
  diagnostic,
  dirty,
  trace,
  summary,
}: BloodEditorDrawerProps) {
  const [tab, setTab] = useState<'code' | 'effects'>('code');
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const lines = useMemo(() => source.split('\n'), [source]);
  const highlighted = useMemo(() => tokenizeForHighlight(source), [source]);

  if (!open) return null;

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const { scrollTop, scrollLeft } = e.currentTarget;
    if (preRef.current) {
      preRef.current.scrollTop = scrollTop;
      preRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      onRunCode();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = source.slice(0, start) + '    ' + source.slice(end);
      onSourceChange(next);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 4;
      });
    }
  };

  return (
    <aside
      aria-label="Blood programming language studio"
      className="fixed top-0 right-0 z-30 flex h-full w-full flex-col border-l border-white/10 bg-[#0c0e13]/95 text-slate-100 shadow-2xl sm:w-[540px] lg:w-[600px]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold tracking-tight text-white">
            Blood Language Studio
          </h2>
          <p className="mt-0.5 truncate text-xs text-slate-400">
            Algebraic effects · deep handlers · live compilation
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Blood editor"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Program presets & view tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-2.5">
        <div className="flex items-center gap-1 overflow-x-auto">
          {BLOOD_PRESETS.map((preset) => {
            const active = preset.id === activePresetId;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-white/12 text-white'
                    : 'text-slate-400 hover:bg-white/6 hover:text-slate-200'
                }`}
              >
                {preset.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 rounded-md bg-white/5 p-0.5" role="tablist" aria-label="Studio panel view">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'code'}
            onClick={() => setTab('code')}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === 'code' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            Source
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'effects'}
            onClick={() => setTab('effects')}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === 'effects' ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Effects
          </button>
        </div>
      </div>

      {/* Diagnostic Banner */}
      {diagnostic && (
        <div
          role="alert"
          className="flex items-start gap-2.5 border-b border-rose-500/30 bg-rose-950/60 px-5 py-2.5 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div className="min-w-0 font-mono">
            <span className="font-semibold text-rose-300">
              Line {diagnostic.line}:{diagnostic.col} ({diagnostic.phase})
            </span>{' '}
            <span>{diagnostic.message}</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      {tab === 'code' ? (
        <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[#090b0f] font-mono text-[12.5px] leading-[1.65]">
          {/* Line numbers gutter */}
          <div
            ref={gutterRef}
            aria-hidden="true"
            className="w-12 shrink-0 select-none overflow-hidden border-r border-white/8 bg-[#0b0d12] py-4 pr-3 text-right text-slate-600 tabular-nums"
          >
            {lines.map((_, idx) => {
              const isErrLine = diagnostic?.line === idx + 1;
              return (
                <div
                  key={idx}
                  className={isErrLine ? 'font-semibold text-rose-400' : undefined}
                >
                  {idx + 1}
                </div>
              );
            })}
          </div>

          {/* Highlighted underlay + interactive textarea */}
          <div className="relative min-w-0 flex-1 overflow-hidden">
            <pre
              ref={preRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre p-4 font-mono text-[12.5px] leading-[1.65]"
            >
              {highlighted.map((span, idx) => (
                <span key={idx} className={span.className}>
                  {span.text}
                </span>
              ))}
              {'\n'}
            </pre>
            <textarea
              aria-label="Blood programming language source code"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              value={source}
              onChange={(e) => onSourceChange(e.target.value)}
              onScroll={handleScroll}
              onKeyDown={handleKeyDown}
              className="code-editor-textarea studio-scroll absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent p-4 font-mono text-[12.5px] leading-[1.65] text-transparent focus:outline-none"
            />
          </div>
        </div>
      ) : (
        <div className="studio-scroll flex-1 overflow-y-auto bg-[#090b0f] p-5">
          {/* Architecture Summary */}
          <div className="mb-6">
            <h3 className="text-xs font-semibold text-slate-300">
              Active Program Architecture
            </h3>
            <div className="mt-3 divide-y divide-white/8 border-y border-white/8 text-xs">
              <div className="flex items-start justify-between gap-4 py-2.5">
                <span className="text-slate-400">Effects</span>
                <span className="text-right font-mono text-rose-300">
                  {summary.effects.map((e) => e.name).join(' · ') || 'None'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-4 py-2.5">
                <span className="text-slate-400">Deep Handlers</span>
                <span className="text-right font-mono text-amber-200">
                  {summary.handlers.map((h) => `${h.name} for ${h.effectName}`).join(' · ') || 'None'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-4 py-2.5">
                <span className="text-slate-400">Functions</span>
                <span className="text-right font-mono text-sky-300">
                  {summary.functions.join(' · ')}
                </span>
              </div>
            </div>
          </div>

          {/* Live Effect Dispatch Trace */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-300">
                Live Effect Dispatch Trace (latest frame)
              </h3>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {trace.length} performs
              </span>
            </div>
            <div className="divide-y divide-white/8 border-y border-white/8 font-mono text-[11.5px]">
              {trace.length === 0 ? (
                <p className="py-4 text-slate-500">
                  Waiting for Blood frame execution...
                </p>
              ) : (
                trace.map((entry, i) => (
                  <div key={i} className="grid grid-cols-[1fr_auto] items-baseline gap-3 py-2">
                    <div className="min-w-0 truncate">
                      <span className="text-rose-400">perform</span>{' '}
                      <span className="text-slate-100">
                        {entry.effectName}.{entry.opName}
                      </span>
                      <span className="text-slate-500">({entry.args.join(', ')})</span>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        handled by <span className="text-amber-200/90">{entry.handlerName}</span>
                      </div>
                    </div>
                    <div className="whitespace-nowrap text-right text-emerald-300 tabular-nums">
                      resume({entry.resumedWith})
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-3 border-t border-white/10 bg-[#0d1016] px-5 py-3">
        <span className="truncate text-xs text-slate-400">
          {dirty ? 'Unsaved changes · Press Ctrl+Enter to run' : 'Running live in browser'}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetPreset}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-white/12 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={onRunCode}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-md bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Run Code
          </button>
        </div>
      </div>
    </aside>
  );
}
