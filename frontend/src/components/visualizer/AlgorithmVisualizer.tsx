"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Cpu,
  Code2,
  X,
  Clock,
  Database,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Terminal,
  Sparkles,
  RefreshCw,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { apiClient, ApiResponse } from "@/lib/api-client";
import { analyzeComplexity } from "./algorithm-tracer";

export interface BackendTraceStep {
  stepIndex: number;
  lineNumber: number;
  codeLine: string;
  event: "CALL" | "LINE" | "RETURN" | "ERROR" | string;
  description: string;
  variables: Record<string, any>;
  changedVariables: string[];
  returnValue: any;
  stdout?: string;
}

export interface BackendTraceResponse {
  tracedFromUserCode: boolean;
  executionMode: string;
  language: string;
  codeLines: string[];
  actualOutput: string;
  userStdout: string;
  runtimeMs: number;
  error: string | null;
  steps: BackendTraceStep[];
}

export interface AlgorithmVisualizerProps {
  problemSlug: string;
  problemTitle: string;
  code: string;
  language: string;
  examples: {
    position: number;
    input: string;
    expectedOutput: string;
    explanation?: string;
  }[];
  onClose?: () => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

const POINTER_NAMES = new Set([
  "i",
  "j",
  "k",
  "l",
  "r",
  "left",
  "right",
  "mid",
  "low",
  "high",
  "lo",
  "hi",
  "slow",
  "fast",
  "start",
  "end",
  "idx",
  "index",
  "pos",
  "p",
  "q",
  "ptr",
  "p1",
  "p2",
  "cur",
  "curr",
]);

const POINTER_COLORS = [
  "bg-brand-500 text-white",
  "bg-amber-500 text-white",
  "bg-emerald-500 text-white",
  "bg-purple-500 text-white",
  "bg-rose-500 text-white",
  "bg-cyan-500 text-white",
];

function isPlainObject(val: any): val is Record<string, any> {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

function formatScalarValue(val: any): string {
  if (val === null) return "null";
  if (val === undefined) return "undefined";
  if (typeof val === "string") return `"${val}"`;
  if (typeof val === "object") {
    try {
      const s = JSON.stringify(val);
      return s.length > 60 ? s.slice(0, 57) + "..." : s;
    } catch {
      return String(val);
    }
  }
  return String(val);
}

function buildOfflineUserCodeFallback(code: string, language: string, rawInput: string): BackendTraceResponse {
  const codeLines = (code || "").replace(/\r\n/g, "\n").split("\n");
  const vars: Record<string, any> = {};
  if (rawInput) {
    rawInput.split(/,\s*(?=[a-zA-Z_][a-zA-Z0-9_]*\s*=)/).forEach((part) => {
      const eq = part.indexOf("=");
      if (eq > 0) {
        const k = part.slice(0, eq).trim();
        const v = part.slice(eq + 1).trim();
        try {
          vars[k] = JSON.parse(v.replace(/'/g, '"'));
        } catch {
          vars[k] = v;
        }
      }
    });
  }

  const steps: BackendTraceStep[] = [];
  codeLines.forEach((line, idx) => {
    const t = line.trim();
    if (!t || t.startsWith("//") || t.startsWith("#") || t === "{" || t === "}") return;
    if (steps.length >= 25) return;
    steps.push({
      stepIndex: steps.length,
      lineNumber: idx + 1,
      codeLine: line,
      event: steps.length === 0 ? "CALL" : t.startsWith("return") ? "RETURN" : "LINE",
      description: `Executing line ${idx + 1}: ${t}`,
      variables: vars,
      changedVariables: [],
      returnValue: null,
      stdout: "",
    });
  });

  return {
    tracedFromUserCode: true,
    executionMode: "OFFLINE_CODE_WALKTHROUGH",
    language,
    codeLines,
    actualOutput: "",
    userStdout: "",
    runtimeMs: 0,
    error: null,
    steps,
  };
}

export function AlgorithmVisualizer({
  problemSlug,
  problemTitle,
  code,
  language,
  examples = [],
  onClose,
  isMaximized,
  onToggleMaximize,
}: AlgorithmVisualizerProps) {
  const initialInput = examples[0]?.input || "";
  const [selectedExampleIdx, setSelectedExampleIdx] = useState<number>(0);
  const [customInput, setCustomInput] = useState<string>(initialInput);
  const [activeInput, setActiveInput] = useState<string>(initialInput);

  const [traceData, setTraceData] = useState<BackendTraceResponse | null>(null);
  const [loadingTrace, setLoadingTrace] = useState<boolean>(true);
  const [traceError, setTraceError] = useState<string | null>(null);

  const [currentStepIdx, setCurrentStepIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeedMs, setPlaybackSpeedMs] = useState<number>(750);
  const [activeTab, setActiveTab] = useState<"trace" | "complexity">("trace");

  const activeLineRef = useRef<HTMLDivElement | null>(null);

  const complexity = useMemo(
    () => analyzeComplexity(code, problemSlug),
    [code, problemSlug]
  );

  // Sync example list changes if examples arrive asynchronously
  useEffect(() => {
    if (!activeInput && examples.length > 0 && examples[0]?.input) {
      setCustomInput(examples[0].input);
      setActiveInput(examples[0].input);
      setSelectedExampleIdx(0);
    }
  }, [examples, activeInput]);

  const fetchUserCodeTrace = useCallback(
    async (inputToRun: string) => {
      setLoadingTrace(true);
      setTraceError(null);
      setIsPlaying(false);
      setCurrentStepIdx(0);

      try {
        const res = await apiClient<ApiResponse<BackendTraceResponse>>("/api/v1/submissions/trace", {
          method: "POST",
          body: JSON.stringify({
            code,
            language: language.toUpperCase(),
            input: inputToRun,
            problemSlug,
          }),
          timeoutMs: 25000,
        });

        if (res?.data) {
          setTraceData(res.data);
          if (res.data.error) {
            setTraceError(res.data.error);
          }
        } else {
          setTraceData(buildOfflineUserCodeFallback(code, language, inputToRun));
        }
      } catch (err: any) {
        setTraceError(err?.message || "Live execution trace unavailable — showing code walkthrough.");
        setTraceData(buildOfflineUserCodeFallback(code, language, inputToRun));
      } finally {
        setLoadingTrace(false);
      }
    },
    [code, language, problemSlug]
  );

  // Trigger live trace of the user's submitted code whenever code, language, or activeInput changes
  useEffect(() => {
    if (!code || !code.trim()) return;
    fetchUserCodeTrace(activeInput);
  }, [code, language, activeInput, fetchUserCodeTrace]);

  const steps = traceData?.steps || [];
  const totalSteps = steps.length;
  const currentStep: BackendTraceStep | null = steps[currentStepIdx] || steps[0] || null;
  const codeLines = useMemo(
    () =>
      traceData?.codeLines && traceData.codeLines.length > 0
        ? traceData.codeLines
        : (code || "").replace(/\r\n/g, "\n").split("\n"),
    [traceData?.codeLines, code]
  );

  // Scroll active line into view inside the submitted code pane
  useEffect(() => {
    if (activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [currentStep?.lineNumber]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || totalSteps <= 1) return;
    const timer = setInterval(() => {
      setCurrentStepIdx((prev) => {
        if (prev >= totalSteps - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, playbackSpeedMs);
    return () => clearInterval(timer);
  }, [isPlaying, totalSteps, playbackSpeedMs]);

  const handleSelectExample = (idx: number) => {
    setSelectedExampleIdx(idx);
    const inp = examples[idx]?.input || "";
    setCustomInput(inp);
    setActiveInput(inp);
  };

  const handleRunCustomTrace = (e: React.FormEvent) => {
    e.preventDefault();
    setSelectedExampleIdx(-1);
    setActiveInput(customInput);
    if (customInput === activeInput) {
      fetchUserCodeTrace(customInput);
    }
  };

  // Categorize live runtime variables from the user's submitted code into Arrays, Maps/Objects, and Scalars
  const { arrayEntries, mapEntries, scalarEntries, integerPointers } = useMemo(() => {
    const vars = currentStep?.variables || {};
    const arrays: [string, any[]][] = [];
    const maps: [string, Record<string, any>][] = [];
    const scalars: [string, any][] = [];
    const pointers: { name: string; index: number; color: string }[] = [];

    let ptrColorIdx = 0;
    Object.entries(vars).forEach(([k, v]) => {
      if (Array.isArray(v)) {
        arrays.push([k, v]);
      } else if (isPlainObject(v)) {
        maps.push([k, v]);
      } else {
        scalars.push([k, v]);
        if (
          typeof v === "number" &&
          Number.isInteger(v) &&
          v >= 0 &&
          (POINTER_NAMES.has(k.toLowerCase()) || k.toLowerCase().endsWith("idx") || k.toLowerCase().endsWith("index"))
        ) {
          pointers.push({
            name: k,
            index: v,
            color: POINTER_COLORS[ptrColorIdx++ % POINTER_COLORS.length],
          });
        }
      }
    });

    return {
      arrayEntries: arrays,
      mapEntries: maps,
      scalarEntries: scalars,
      integerPointers: pointers,
    };
  }, [currentStep]);

  const changedSet = useMemo(
    () => new Set(currentStep?.changedVariables || []),
    [currentStep?.changedVariables]
  );

  const selectedExpectedOutput =
    selectedExampleIdx >= 0 && examples[selectedExampleIdx]
      ? examples[selectedExampleIdx].expectedOutput
      : null;

  return (
    <div className="flex flex-col h-full bg-surface text-foreground rounded-xl border border-surface-border overflow-hidden select-none">
      {/* Top Toolbar: Mode Switcher + Input Selector */}
      <div className="px-3.5 py-2.5 border-b border-surface-border bg-surface-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 text-[11px] font-bold">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Your Submitted {language} Code Trace</span>
          </span>

          {traceData && !loadingTrace && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              {totalSteps} steps &bull; {traceData.runtimeMs}ms
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center p-0.5 rounded-lg bg-background border border-surface-border text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setActiveTab("trace")}
              className={`px-2.5 py-1 rounded-md transition flex items-center gap-1 ${
                activeTab === "trace"
                  ? "bg-brand-600 text-white"
                  : "text-slate-500 hover:text-foreground"
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Execution Trace</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("complexity")}
              className={`px-2.5 py-1 rounded-md transition flex items-center gap-1 ${
                activeTab === "complexity"
                  ? "bg-brand-600 text-white"
                  : "text-slate-500 hover:text-foreground"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>Complexity</span>
            </button>
          </div>

          {onToggleMaximize && (
            <button
              type="button"
              onClick={onToggleMaximize}
              className="p-1.5 rounded-lg text-slate-400 hover:text-foreground hover:bg-surface transition"
              aria-label={isMaximized ? "Restore visualizer size" : "Maximize visualizer"}
              title={isMaximized ? "Restore size" : "Maximize"}
            >
              {isMaximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-foreground hover:bg-surface transition"
              aria-label="Close visualizer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Test Case Selector + Custom Input Bar */}
      <form
        onSubmit={handleRunCustomTrace}
        className="px-3.5 py-2 border-b border-surface-border bg-background/60 flex flex-wrap items-center gap-2 shrink-0"
      >
        <div className="flex items-center gap-1 flex-wrap">
          {examples.map((ex, idx) => (
            <button
              key={ex.position ?? idx}
              type="button"
              onClick={() => handleSelectExample(idx)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition ${
                selectedExampleIdx === idx
                  ? "bg-brand-500/15 border-brand-500/50 text-brand-400"
                  : "bg-surface border-surface-border text-slate-500 hover:text-foreground"
              }`}
            >
              Case {idx + 1}
            </button>
          ))}
        </div>

        <div className="flex-1 min-w-[200px] flex items-center gap-1.5">
          <input
            type="text"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            placeholder="Custom input e.g. nums = [3,2,4], target = 6"
            className="flex-1 px-2.5 py-1 rounded-md bg-surface border border-surface-border text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-brand-500"
          />
          <button
            type="submit"
            disabled={loadingTrace}
            className="px-3 py-1 rounded-md bg-brand-600 hover:bg-brand-500 text-white text-[11px] font-bold transition flex items-center gap-1 disabled:opacity-50 shrink-0"
          >
            {loadingTrace ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            <span>Trace My Code</span>
          </button>
        </div>
      </form>

      {activeTab === "complexity" ? (
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-surface-subtle border border-surface-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-emerald-500" />
                  Estimated Time Complexity
                </span>
                <span className="font-mono font-extrabold text-sm px-2.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  {complexity.timeComplexity}
                </span>
              </div>
              <div className="text-sm font-bold text-foreground">{complexity.timeComplexityName}</div>
              <p className="text-xs text-slate-400 leading-relaxed">{complexity.timeExplanation}</p>
            </div>

            <div className="p-4 rounded-xl bg-surface-subtle border border-surface-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                  <Database className="h-4 w-4 text-purple-500" />
                  Estimated Space Complexity
                </span>
                <span className="font-mono font-extrabold text-sm px-2.5 py-0.5 rounded bg-purple-500/15 text-purple-400 border border-purple-500/30">
                  {complexity.spaceComplexity}
                </span>
              </div>
              <div className="text-sm font-bold text-foreground">{complexity.spaceComplexityName}</div>
              <p className="text-xs text-slate-400 leading-relaxed">{complexity.spaceExplanation}</p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-surface-subtle border border-surface-border space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Detected Implementation Pattern ({problemTitle})
            </h4>
            <p className="text-xs text-foreground">
              Approach: <strong>{complexity.approach}</strong> &bull; Executed Steps on Current Input:{" "}
              <strong className="font-mono">{totalSteps}</strong>
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Main Split Body: Left = User's Exact Submitted Code | Right = Live Memory & Data Structures */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-surface-border overflow-hidden">
            {/* LEFT PANE: User's Submitted Code with Active Executing Line Highlight */}
            <div className="flex flex-col min-h-0 bg-slate-950 text-slate-200 overflow-hidden">
              <div className="px-3.5 py-2 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between text-[11px] shrink-0">
                <span className="font-bold text-slate-300 flex items-center gap-1.5">
                  <Code2 className="h-3.5 w-3.5 text-brand-400" />
                  <span>Your Submitted Code ({language})</span>
                </span>
                {currentStep && (
                  <span className="px-2 py-0.5 rounded bg-brand-500/20 text-brand-300 font-mono text-[10px] font-bold">
                    Line {currentStep.lineNumber} &bull; {currentStep.event}
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-auto p-2 font-mono text-xs leading-relaxed">
                {codeLines.map((lineText, idx) => {
                  const lineNo = idx + 1;
                  const isActive = currentStep?.lineNumber === lineNo;
                  return (
                    <div
                      key={lineNo}
                      ref={isActive ? activeLineRef : undefined}
                      className={`flex items-start px-2 py-0.5 rounded transition-colors ${
                        isActive
                          ? currentStep?.event === "RETURN"
                            ? "bg-emerald-500/25 border-l-2 border-emerald-400 text-white font-semibold"
                            : "bg-brand-500/25 border-l-2 border-brand-400 text-white font-semibold"
                          : "border-l-2 border-transparent text-slate-400 hover:bg-slate-900/60"
                      }`}
                    >
                      <span
                        className={`w-8 shrink-0 text-right pr-3 select-none ${
                          isActive ? "text-brand-300 font-bold" : "text-slate-600"
                        }`}
                      >
                        {lineNo}
                      </span>
                      <pre className="whitespace-pre-wrap break-all flex-1 m-0">{lineText || " "}</pre>
                    </div>
                  );
                })}
              </div>

              {/* Active Step Narration Footer */}
              {currentStep && (
                <div className="px-3.5 py-2.5 border-t border-slate-800 bg-slate-900/95 text-xs shrink-0 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-brand-400">
                      Step {currentStepIdx + 1} of {totalSteps}
                    </span>
                    {currentStep.changedVariables.length > 0 && (
                      <span className="text-[10px] font-mono text-emerald-400">
                        Changed: {currentStep.changedVariables.join(", ")}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-200 font-medium leading-snug">{currentStep.description}</p>
                </div>
              )}
            </div>

            {/* RIGHT PANE: Real Runtime Data Structures, Arrays, Maps, Variables & Output */}
            <div className="flex flex-col min-h-0 bg-surface overflow-y-auto p-4 space-y-4">
              {loadingTrace ? (
                <div className="flex-1 flex flex-col items-center justify-center py-12 text-center space-y-3">
                  <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      Executing &amp; Tracing Your Submitted {language} Code...
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Capturing line-by-line execution steps and live variable memory states
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {traceError && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2 text-xs text-amber-500">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{traceError}</span>
                    </div>
                  )}

                  {/* Actual Return Output Summary */}
                  {traceData?.actualOutput && (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                        <span className="font-semibold text-foreground">Your Code Output:</span>
                        <code className="px-2 py-0.5 rounded bg-background border border-emerald-500/30 font-mono font-bold text-emerald-500">
                          {traceData.actualOutput}
                        </code>
                      </div>
                      {selectedExpectedOutput && (
                        <span className="text-[11px] text-slate-400 font-mono">
                          Expected: <strong className="text-foreground">{selectedExpectedOutput}</strong>
                        </span>
                      )}
                    </div>
                  )}

                  {/* Return Value Callout on RETURN step */}
                  {currentStep?.event === "RETURN" &&
                    (currentStep.returnValue !== null && currentStep.returnValue !== undefined) && (
                      <div className="p-3 rounded-xl bg-brand-500/15 border border-brand-500/40 text-xs flex items-center justify-between">
                        <span className="font-bold text-brand-400 uppercase tracking-wider text-[11px]">
                          Returning Value
                        </span>
                        <code className="font-mono font-extrabold text-sm text-foreground">
                          {JSON.stringify(currentStep.returnValue)}
                        </code>
                      </div>
                    )}

                  {/* Live Arrays & Pointers */}
                  {arrayEntries.length > 0 && (
                    <div className="space-y-3">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Arrays &amp; Lists in Memory
                      </h4>
                      {arrayEntries.map(([varName, arr]) => {
                        const isChanged = changedSet.has(varName);
                        return (
                          <div
                            key={varName}
                            className={`p-3 rounded-xl border transition ${
                              isChanged
                                ? "bg-emerald-500/5 border-emerald-500/40"
                                : "bg-surface-subtle border-surface-border"
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <span className="font-mono text-xs font-bold text-foreground">
                                {varName}{" "}
                                <span className="text-[10px] font-normal text-slate-400">
                                  (len={arr.length})
                                </span>
                              </span>
                              {isChanged && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-bold">
                                  UPDATED
                                </span>
                              )}
                            </div>

                            {arr.length === 0 ? (
                              <div className="text-xs font-mono text-slate-400 italic">[ ] (empty)</div>
                            ) : (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {arr.slice(0, 24).map((cell, idx) => {
                                  const matchingPtrs = integerPointers.filter((p) => p.index === idx);
                                  const hasPtr = matchingPtrs.length > 0;
                                  return (
                                    <div key={idx} className="flex flex-col items-center gap-1">
                                      <div className="min-h-[18px] flex items-center gap-0.5">
                                        {matchingPtrs.map((p) => (
                                          <span
                                            key={p.name}
                                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold shadow-xs ${p.color}`}
                                          >
                                            {p.name}
                                          </span>
                                        ))}
                                      </div>
                                      <div
                                        className={`min-w-[40px] px-2.5 py-2 rounded-lg border font-mono text-xs font-bold text-center transition ${
                                          hasPtr
                                            ? "bg-brand-500/15 border-brand-500 text-foreground ring-1 ring-brand-500/40"
                                            : "bg-background border-surface-border text-foreground"
                                        }`}
                                      >
                                        {typeof cell === "object" ? JSON.stringify(cell) : String(cell)}
                                      </div>
                                      <span className="text-[10px] font-mono text-slate-400">{idx}</span>
                                    </div>
                                  );
                                })}
                                {arr.length > 24 && (
                                  <span className="self-center text-xs text-slate-400 font-mono">
                                    ...+{arr.length - 24} more
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Live HashMaps / Dictionaries / Objects */}
                  {mapEntries.length > 0 && (
                    <div className="space-y-2.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        HashMaps / Dictionaries
                      </h4>
                      {mapEntries.map(([varName, obj]) => {
                        const entries = Object.entries(obj);
                        const isChanged = changedSet.has(varName);
                        return (
                          <div
                            key={varName}
                            className={`p-3 rounded-xl border ${
                              isChanged
                                ? "bg-emerald-500/5 border-emerald-500/40"
                                : "bg-surface-subtle border-surface-border"
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <span className="font-mono text-xs font-bold text-foreground">
                                {varName}{" "}
                                <span className="text-[10px] font-normal text-slate-400">
                                  ({entries.length} entries)
                                </span>
                              </span>
                              {isChanged && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-bold">
                                  UPDATED
                                </span>
                              )}
                            </div>
                            {entries.length === 0 ? (
                              <div className="text-xs font-mono text-slate-400 italic">{"{ }"} (empty)</div>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {entries.map(([k, v]) => (
                                  <div
                                    key={k}
                                    className="px-2.5 py-1 rounded-lg bg-background border border-surface-border font-mono text-xs flex items-center gap-1.5"
                                  >
                                    <span className="text-amber-500 font-bold">{k}</span>
                                    <span className="text-slate-500">&rarr;</span>
                                    <span className="text-emerald-500 font-bold">
                                      {formatScalarValue(v)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Scalar Variables Watch Table */}
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Local Variables &amp; Pointers
                    </h4>
                    {scalarEntries.length === 0 ? (
                      <div className="p-3 rounded-xl bg-surface-subtle border border-surface-border text-xs text-slate-500">
                        {arrayEntries.length === 0 && mapEntries.length === 0
                          ? "Step forward to watch local variables appear as your code executes."
                          : "No additional scalar local variables at this line."}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {scalarEntries.map(([k, v]) => {
                          const isChanged = changedSet.has(k);
                          return (
                            <div
                              key={k}
                              className={`p-2.5 rounded-xl border transition ${
                                isChanged
                                  ? "bg-emerald-500/10 border-emerald-500/50 shadow-xs"
                                  : "bg-surface-subtle border-surface-border"
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-[11px] font-semibold text-slate-400 truncate">
                                  {k}
                                </span>
                                {isChanged && (
                                  <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                                )}
                              </div>
                              <div className="font-mono text-sm font-extrabold text-foreground mt-0.5 truncate">
                                {formatScalarValue(v)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Stdout Console (if any) */}
                  {(currentStep?.stdout || traceData?.userStdout) && (
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <Terminal className="h-3 w-3 text-emerald-400" />
                        <span>Console Output (stdout)</span>
                      </div>
                      <pre className="text-xs font-mono text-emerald-300 whitespace-pre-wrap m-0">
                        {currentStep?.stdout || traceData?.userStdout}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Bottom Playback Scrubber Bar */}
          <div className="px-4 py-2.5 border-t border-surface-border bg-surface-subtle flex flex-wrap items-center gap-3 shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentStepIdx(0);
                }}
                disabled={currentStepIdx === 0 || totalSteps === 0}
                className="p-1.5 rounded-lg bg-surface border border-surface-border hover:bg-surface-muted disabled:opacity-40 transition"
                title="Reset to start"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentStepIdx((prev) => Math.max(0, prev - 1));
                }}
                disabled={currentStepIdx === 0 || totalSteps === 0}
                className="p-1.5 rounded-lg bg-surface border border-surface-border hover:bg-surface-muted disabled:opacity-40 transition"
                title="Previous step"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (currentStepIdx >= totalSteps - 1) {
                    setCurrentStepIdx(0);
                  }
                  setIsPlaying((prev) => !prev);
                }}
                disabled={totalSteps <= 1}
                className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-40"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{isPlaying ? "Pause" : "Play"}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentStepIdx((prev) => Math.min(totalSteps - 1, prev + 1));
                }}
                disabled={currentStepIdx >= totalSteps - 1 || totalSteps === 0}
                className="p-1.5 rounded-lg bg-surface border border-surface-border hover:bg-surface-muted disabled:opacity-40 transition"
                title="Next step"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 min-w-[140px] flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={Math.max(0, totalSteps - 1)}
                value={Math.min(currentStepIdx, Math.max(0, totalSteps - 1))}
                onChange={(e) => {
                  setIsPlaying(false);
                  setCurrentStepIdx(Number(e.target.value));
                }}
                disabled={totalSteps <= 1}
                className="flex-1 accent-brand-500 cursor-pointer"
              />
              <span className="text-[11px] font-mono text-slate-400 shrink-0 w-16 text-right">
                {totalSteps > 0 ? `${currentStepIdx + 1} / ${totalSteps}` : "0 / 0"}
              </span>
            </div>

            <div className="flex items-center gap-1 text-[11px]">
              {[
                { label: "0.5x", ms: 1400 },
                { label: "1x", ms: 750 },
                { label: "2x", ms: 380 },
                { label: "3x", ms: 180 },
              ].map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => setPlaybackSpeedMs(s.ms)}
                  className={`px-2 py-1 rounded font-mono font-bold transition ${
                    playbackSpeedMs === s.ms
                      ? "bg-brand-600 text-white"
                      : "bg-surface border border-surface-border text-slate-400 hover:text-foreground"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
