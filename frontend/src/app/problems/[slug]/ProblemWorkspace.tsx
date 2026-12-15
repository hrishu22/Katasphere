"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { AlgorithmVisualizer } from "@/components/visualizer/AlgorithmVisualizer";
import { ProblemHintsModal } from "@/components/hints/ProblemHintsModal";
import { SubmissionSuccessModal } from "@/components/submission/SubmissionSuccessModal";
import { SubmissionVisualizerModal } from "@/components/submission/SubmissionVisualizerModal";
import { apiClient } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { getLocalProblemDetail } from "@/lib/problem-catalog-data";
import {
  ArrowLeft,
  Play,
  Send,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Loader2,
  Code2,
  GripVertical,
  GripHorizontal,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Terminal,
  Lock,
  X,
  LogIn,
  UserPlus,
  Sparkles,
  Lightbulb,
} from "lucide-react";

export interface TagDto {
  id: string;
  name: string;
  slug: string;
}

export interface ExampleDto {
  position: number;
  input: string;
  expectedOutput: string;
  explanation?: string;
}

export interface ProblemDetail {
  id: string;
  slug: string;
  title: string;
  description: string;
  difficulty: "EASY" | "MEDIUM" | "HARD";
  constraintsText: string;
  starterCode: string | Record<string, string>;
  inputFormat?: string;
  outputFormat?: string;
  tags: TagDto[];
  examples: ExampleDto[];
  acceptanceRate?: string;
}

interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

interface TestCaseResult {
  caseNumber: number;
  passed: boolean;
  input: string;
  expectedOutput: string;
  actualOutput: string;
  error?: string;
  executionTimeMs?: number;
  memoryKb?: number;
  status: string;
  stdout?: string | null;
}

interface ExecutionResult {
  verdict: string;
  totalTestCases: number;
  passedTestCases: number;
  runtimeMs: number;
  memoryKb: number;
  compileOutput?: string;
  errorMessage?: string;
  testCases: TestCaseResult[];
  timestamp: string;
}

interface SubmissionResult {
  id: string;
  problemSlug: string;
  problemTitle: string;
  language: string;
  verdict: string;
  passedTestCases: number;
  totalTestCases: number;
  executionTimeMs?: number;
  memoryKb?: number;
  errorMessage?: string;
  createdAt: string;
  failedTestCase?: {
    caseNumber: number;
    passed: boolean;
    input: string;
    expectedOutput: string;
    actualOutput: string;
    error?: string;
    executionTimeMs?: number;
    memoryKb?: number;
    status: string;
    stdout?: string;
  };
}

type Language = "PYTHON" | "JAVA" | "CPP" | "JAVASCRIPT";

interface ProblemWorkspaceProps {
  slug: string;
  initialProblem?: ProblemDetail | null;
}

export function ProblemWorkspace({ slug, initialProblem }: ProblemWorkspaceProps) {
  // Resolve initial data: prefer server initialProblem, otherwise instant local catalog
  const resolvedProblem = initialProblem || getLocalProblemDetail(slug);

  // Parse initial starter code
  let initialStarters: Record<string, string> = {};
  if (resolvedProblem?.starterCode) {
    try {
      initialStarters =
        typeof resolvedProblem.starterCode === "string"
          ? JSON.parse(resolvedProblem.starterCode)
          : resolvedProblem.starterCode;
    } catch {
      initialStarters = {};
    }
  }

  const { user } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authAction, setAuthAction] = useState<"run" | "submit" | "hint" | "visualize">("run");

  const [problem, setProblem] = useState<ProblemDetail | null>(resolvedProblem || null);
  const [loading, setLoading] = useState(!resolvedProblem);
  const [error, setError] = useState<string | null>(null);

  const [selectedLanguage, setSelectedLanguage] = useState<Language>("JAVA");
  const [code, setCode] = useState<string>(
    initialStarters["JAVA"] || initialStarters["PYTHON"] || "// Write your code here"
  );
  const [starterCodes, setStarterCodes] =
    useState<Record<string, string>>(initialStarters);

  const [activeTab, setActiveTab] = useState<"testcases" | "result">("testcases");
  const [selectedExampleIdx, setSelectedExampleIdx] = useState(0);

  // Execution & Submission state
  const [isRunning, setIsRunning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [executionResult, setExecutionResult] = useState<ExecutionResult | null>(null);
  const [submissionResult, setSubmissionResult] = useState<SubmissionResult | null>(null);
  const [selectedResultCaseIdx, setSelectedResultCaseIdx] = useState(0);

  // Horizontal split-pane resize state
  const [leftWidth, setLeftWidth] = useState<number>(50); // percentage 20% to 80%
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Dragging event listeners for horizontal resizing
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const rawPercent = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(Math.max(rawPercent, 20), 80);
      setLeftWidth(clamped);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isDragging || !containerRef.current || e.touches.length === 0) return;
      const rect = containerRef.current.getBoundingClientRect();
      const rawPercent = ((e.touches[0].clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(Math.max(rawPercent, 20), 80);
      setLeftWidth(clamped);
    };

    if (isDragging) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      window.addEventListener("touchmove", handleTouchMove);
      window.addEventListener("touchend", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isDragging]);

  // Vertical split-pane resize state (Code Editor vs Test Cases)
  const [bottomHeight, setBottomHeight] = useState<number>(170); // default compact height in px
  const [isDraggingVertical, setIsDraggingVertical] = useState<boolean>(false);
  const [isBottomCollapsed, setIsBottomCollapsed] = useState<boolean>(false);
  const rightPaneRef = useRef<HTMLDivElement>(null);

  // Vertical dragging event listeners
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingVertical || !rightPaneRef.current) return;
      const rect = rightPaneRef.current.getBoundingClientRect();
      const newHeight = rect.bottom - e.clientY;
      const maxAllowed = Math.min(rect.height * 0.75, 550);
      const clamped = Math.min(Math.max(newHeight, 80), maxAllowed);
      setBottomHeight(clamped);
      if (isBottomCollapsed) setIsBottomCollapsed(false);
    };

    const handleMouseUp = () => {
      setIsDraggingVertical(false);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isDraggingVertical || !rightPaneRef.current || e.touches.length === 0) return;
      const rect = rightPaneRef.current.getBoundingClientRect();
      const newHeight = rect.bottom - e.touches[0].clientY;
      const maxAllowed = Math.min(rect.height * 0.75, 550);
      const clamped = Math.min(Math.max(newHeight, 80), maxAllowed);
      setBottomHeight(clamped);
      if (isBottomCollapsed) setIsBottomCollapsed(false);
    };

    if (isDraggingVertical) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      window.addEventListener("touchmove", handleTouchMove);
      window.addEventListener("touchend", handleMouseUp);
      document.body.style.cursor = "row-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isDraggingVertical, isBottomCollapsed]);

  // Code Execution Visualizer pane state
  const [showVisualizer, setShowVisualizer] = useState<boolean>(false);
  const [isVisualizerMaximized, setIsVisualizerMaximized] = useState<boolean>(false);
  const [editorVisualizerSplit, setEditorVisualizerSplit] = useState<number>(50); // percentage 25% to 75%
  const [isDraggingEditorSplit, setIsDraggingEditorSplit] = useState<boolean>(false);

  // Progressive Hints Modal state (3 steps + 4th visualization step)
  const [showHintsModal, setShowHintsModal] = useState<boolean>(false);

  // Post-Submission Success Dialog & Visualization Modal state
  const [showSubmissionSuccessModal, setShowSubmissionSuccessModal] = useState<boolean>(false);
  const [showSubmissionVisualizerModal, setShowSubmissionVisualizerModal] = useState<boolean>(false);
  const [submittedCodeSnapshot, setSubmittedCodeSnapshot] = useState<string>("");
  const [submittedLanguageSnapshot, setSubmittedLanguageSnapshot] = useState<string>("JAVA");

  // Dragging event listeners for editor vs visualizer split
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingEditorSplit || !rightPaneRef.current) return;
      const rect = rightPaneRef.current.getBoundingClientRect();
      const rawPercent = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(Math.max(rawPercent, 25), 75);
      setEditorVisualizerSplit(clamped);
    };

    const handleMouseUp = () => {
      setIsDraggingEditorSplit(false);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isDraggingEditorSplit || !rightPaneRef.current || e.touches.length === 0) return;
      const rect = rightPaneRef.current.getBoundingClientRect();
      const rawPercent = ((e.touches[0].clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(Math.max(rawPercent, 25), 75);
      setEditorVisualizerSplit(clamped);
    };

    if (isDraggingEditorSplit) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      window.addEventListener("touchmove", handleTouchMove);
      window.addEventListener("touchend", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isDraggingEditorSplit]);

  // Fetch Problem Details if not provided via initialProblem or if slug changes
  useEffect(() => {
    async function fetchProblem() {
      if (!slug) return;
      // If we already have the matching problem from resolvedProblem, skip fetching
      if (problem && problem.slug === slug) return;

      const local = getLocalProblemDetail(slug);
      if (local) {
        setProblem(local);
        let parsedStarters: Record<string, string> = {};
        try {
          parsedStarters =
            typeof local.starterCode === "string"
              ? JSON.parse(local.starterCode)
              : local.starterCode;
        } catch {
          parsedStarters = {};
        }
        setStarterCodes(parsedStarters);
        setCode(parsedStarters["JAVA"] || parsedStarters["PYTHON"] || "// Write your code here");
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const res = await apiClient<ApiResponse<ProblemDetail>>(`/api/v1/problems/${slug}`);
        if (res && res.data) {
          setProblem(res.data);

          let parsedStarters: Record<string, string> = {};
          try {
            parsedStarters =
              typeof res.data.starterCode === "string"
                ? JSON.parse(res.data.starterCode)
                : res.data.starterCode;
          } catch {
            parsedStarters = {};
          }
          setStarterCodes(parsedStarters);
          setCode(parsedStarters["JAVA"] || parsedStarters["PYTHON"] || "// Write your code here");
        }
      } catch (err: any) {
        setError("Problem not found or could not be loaded.");
      } finally {
        setLoading(false);
      }
    }
    fetchProblem();
  }, [slug]);

  const handleLanguageChange = (lang: Language) => {
    setSelectedLanguage(lang);
    if (starterCodes[lang]) {
      setCode(starterCodes[lang]);
    }
  };

  const handleReset = () => {
    if (starterCodes[selectedLanguage]) {
      setCode(starterCodes[selectedLanguage]);
    }
  };

  const handleRunCode = async () => {
    if (!user) {
      setAuthAction("run");
      setShowAuthModal(true);
      return;
    }

    if (!slug || isRunning || isSubmitting) return;
    setIsRunning(true);
    setSubmissionResult(null);
    setActiveTab("result");
    if (isBottomCollapsed) setIsBottomCollapsed(false);

    try {
      const res = await apiClient<ApiResponse<ExecutionResult>>("/api/v1/submissions/run", {
        method: "POST",
        timeoutMs: 60000,
        body: JSON.stringify({
          problemSlug: slug,
          language: selectedLanguage,
          sourceCode: code,
        }),
      });

      if (res && res.data) {
        setExecutionResult(res.data);
        setSelectedResultCaseIdx(0);
      }
    } catch (err: any) {
      if (err?.status === 401) {
        setAuthAction("run");
        setShowAuthModal(true);
        return;
      }
      setExecutionResult({
        verdict: "INTERNAL_ERROR",
        totalTestCases: 0,
        passedTestCases: 0,
        runtimeMs: 0,
        memoryKb: 0,
        errorMessage: err?.message || "Execution failed",
        testCases: [],
        timestamp: new Date().toISOString(),
      });
    } finally {
      setIsRunning(false);
    }
  };

  const handleSubmit = async () => {
    if (!user) {
      setAuthAction("submit");
      setShowAuthModal(true);
      return;
    }

    if (!slug || isRunning || isSubmitting) return;
    setIsSubmitting(true);
    setExecutionResult(null);
    setActiveTab("result");
    if (isBottomCollapsed) setIsBottomCollapsed(false);

    try {
      const res = await apiClient<ApiResponse<SubmissionResult>>("/api/v1/submissions", {
        method: "POST",
        timeoutMs: 90000,
        body: JSON.stringify({
          problemSlug: slug,
          language: selectedLanguage,
          sourceCode: code,
        }),
      });

      if (res && res.data) {
        setSubmissionResult(res.data);
        setSubmittedCodeSnapshot(code);
        setSubmittedLanguageSnapshot(selectedLanguage);
        // When all test cases pass, trigger celebration success dialog
        if (
          res.data.verdict === "ACCEPTED" ||
          (res.data.passedTestCases > 0 && res.data.passedTestCases === res.data.totalTestCases)
        ) {
          setShowSubmissionSuccessModal(true);
        }
      }
    } catch (err: any) {
      if (err?.status === 401) {
        setAuthAction("submit");
        setShowAuthModal(true);
        return;
      }
      setSubmissionResult({
        id: "",
        problemSlug: slug,
        problemTitle: problem?.title || "",
        language: selectedLanguage,
        verdict: "INTERNAL_ERROR",
        passedTestCases: 0,
        totalTestCases: 0,
        errorMessage: err?.message || "Submission failed",
        createdAt: new Date().toISOString(),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const difficultyColors = {
    EASY: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
    MEDIUM: "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30",
    HARD: "text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/30",
  };

  if (loading) {
    return (
      <AppShell>
        <div className="flex-1 flex flex-col items-center justify-center py-24">
          <Loader2 className="h-8 w-8 animate-spin text-brand-500 mb-3" />
          <p className="text-sm text-slate-500">Loading problem workspace...</p>
        </div>
      </AppShell>
    );
  }

  if (error || !problem) {
    return (
      <AppShell>
        <div className="max-w-2xl mx-auto px-4 py-20 text-center space-y-4">
          <h2 className="text-2xl font-bold text-foreground">Problem Not Found</h2>
          <p className="text-sm text-slate-500">{error || "Could not locate this challenge."}</p>
          <Link
            href="/problems"
            className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-lg bg-brand-600 text-white text-sm font-medium"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Return to Problem Catalog</span>
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-background text-foreground overflow-hidden">
      {/* Top Problem Navigation Bar */}
      <header className="h-14 border-b border-surface-border bg-surface px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center space-x-4">
          <Link
            href="/problems"
            className="p-1.5 rounded-lg text-slate-400 hover:text-foreground hover:bg-surface-subtle transition"
            title="Back to problems"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <span className="font-bold text-sm text-foreground flex items-center gap-2">
            {problem.title}
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${
                difficultyColors[problem.difficulty]
              }`}
            >
              {problem.difficulty}
            </span>
          </span>
        </div>

        <div className="flex items-center space-x-2">
          {/* Split Ratio Presets */}
          <div className="hidden sm:flex items-center space-x-0.5 p-0.5 bg-surface-subtle rounded-lg border border-surface-border text-xs font-mono">
            <button
              type="button"
              onClick={() => setLeftWidth(35)}
              title="Code focus (35% question / 65% editor)"
              className={`px-2 py-1 rounded transition ${
                leftWidth <= 40
                  ? "bg-brand-600 text-white font-semibold shadow-xs"
                  : "text-slate-500 dark:text-slate-400 hover:text-foreground"
              }`}
            >
              35%
            </button>
            <button
              type="button"
              onClick={() => setLeftWidth(50)}
              title="Balanced split (50% question / 50% editor)"
              className={`px-2 py-1 rounded transition ${
                leftWidth > 40 && leftWidth < 60
                  ? "bg-brand-600 text-white font-semibold shadow-xs"
                  : "text-slate-500 dark:text-slate-400 hover:text-foreground"
              }`}
            >
              50%
            </button>
            <button
              type="button"
              onClick={() => setLeftWidth(65)}
              title="Reading focus (65% question / 35% editor)"
              className={`px-2 py-1 rounded transition ${
                leftWidth >= 60
                  ? "bg-brand-600 text-white font-semibold shadow-xs"
                  : "text-slate-500 dark:text-slate-400 hover:text-foreground"
              }`}
            >
              65%
            </button>
          </div>

          {/* Language Selector (Default: Java) */}
          <select
            value={selectedLanguage}
            onChange={(e) => handleLanguageChange(e.target.value as Language)}
            className="px-3 py-1.5 rounded-lg bg-surface-subtle border border-surface-border text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-brand-500"
          >
            <option value="JAVA">Java 21</option>
            <option value="PYTHON">Python 3</option>
            <option value="CPP">C++ 20</option>
            <option value="JAVASCRIPT">JavaScript</option>
          </select>

          {/* Progressive Hint Button */}
          <button
            type="button"
            onClick={() => {
              if (!user) {
                setAuthAction("hint");
                setShowAuthModal(true);
                return;
              }
              setShowHintsModal(true);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-semibold transition flex items-center space-x-1.5 shadow-xs"
            title={!user ? "Sign in required to view hints" : "Open 4-step progressive hints: Hint 1 -> Hint 2 -> Blueprint -> Visualization"}
          >
            {!user ? (
              <Lock className="h-3 w-3 text-amber-500" />
            ) : (
              <Lightbulb className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
            )}
            <span className="hidden sm:inline">Hints</span>
          </button>

          <button
            onClick={handleReset}
            className="p-1.5 rounded-lg text-slate-400 hover:text-foreground hover:bg-surface-subtle transition"
            title="Reset to starter code"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          {/* Execution Visualizer Toggle Button */}
          <button
            type="button"
            onClick={() => {
              if (!user) {
                setAuthAction("visualize");
                setShowAuthModal(true);
                return;
              }
              setShowVisualizer(!showVisualizer);
            }}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition flex items-center space-x-1.5 ${
              showVisualizer
                ? "bg-gradient-to-r from-amber-500 to-brand-600 text-white border-transparent shadow-sm shadow-amber-500/20 font-bold"
                : "bg-surface-subtle hover:bg-surface-muted border-surface-border text-foreground hover:text-amber-500"
            }`}
            title={!user ? "Sign in required to use visualizer" : "Toggle interactive step-by-step code and algorithm visualizer beside editor"}
          >
            {!user ? (
              <Lock className="h-3 w-3 text-amber-500" />
            ) : (
              <Sparkles className={`h-3.5 w-3.5 ${showVisualizer ? "text-white" : "text-amber-400 fill-amber-400"}`} />
            )}
            <span>{showVisualizer ? "Visualizer On" : "Visualize"}</span>
          </button>

          <button
            onClick={handleRunCode}
            disabled={isRunning || isSubmitting}
            className="px-3.5 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-muted border border-surface-border text-xs font-semibold text-foreground transition flex items-center space-x-1.5 disabled:opacity-50"
            title={!user ? "Sign in required to run code" : "Run code against sample test cases"}
          >
            {isRunning ? (
              <Loader2 className="h-3 w-3 animate-spin text-brand-500" />
            ) : !user ? (
              <Lock className="h-3 w-3 text-amber-500" />
            ) : (
              <Play className="h-3 w-3 text-emerald-500 fill-emerald-500" />
            )}
            <span>{isRunning ? "Running..." : "Run Code"}</span>
          </button>

          <button
            onClick={handleSubmit}
            disabled={isRunning || isSubmitting}
            className="px-4 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold shadow-sm transition flex items-center space-x-1.5 disabled:opacity-50"
            title={!user ? "Sign in required to submit code" : "Submit solution for automated grading"}
          >
            {isSubmitting ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : !user ? (
              <Lock className="h-3 w-3 text-white/80" />
            ) : (
              <Send className="h-3 w-3" />
            )}
            <span>{isSubmitting ? "Submitting..." : "Submit"}</span>
          </button>
        </div>
      </header>

      {/* Main Resizable Split-Pane View */}
      <div
        ref={containerRef}
        className="flex-1 flex flex-col lg:flex-row overflow-hidden relative"
      >
        {/* Left Panel: Problem Statement */}
        <div
          className="overflow-y-auto p-6 space-y-6 w-full lg:w-[var(--left-width)] shrink-0 min-w-0 border-b lg:border-b-0 lg:border-r border-surface-border"
          style={{ "--left-width": `${leftWidth}%` } as React.CSSProperties}
        >
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
                {problem.title}
              </h1>
              {/* Progressive Hints Button */}
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    setAuthAction("hint");
                    setShowAuthModal(true);
                    return;
                  }
                  setShowHintsModal(true);
                }}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 transition shadow-xs text-xs font-semibold"
                title={!user ? "Sign in required to view hints" : "Get 4 progressive hints: Hint 1 -> Hint 2 -> Blueprint -> Visual intuition"}
              >
                {!user ? (
                  <Lock className="h-3.5 w-3.5 text-amber-500" />
                ) : (
                  <Lightbulb className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                )}
                <span>Hints (4 Steps)</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {problem.tags.map((t) => (
                <span
                  key={t.id}
                  className="text-xs px-2.5 py-0.5 rounded-md bg-surface-subtle text-slate-600 dark:text-slate-400 border border-surface-border font-mono"
                >
                  {t.name}
                </span>
              ))}
            </div>
          </div>

          {/* Description */}
          <div className="prose dark:prose-invert max-w-none text-sm leading-relaxed whitespace-pre-line text-slate-700 dark:text-slate-300">
            {problem.description}
          </div>

          {/* Examples */}
          {problem.examples && problem.examples.length > 0 && (
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">
                Examples
              </h3>
              <div className="space-y-3">
                {problem.examples.map((ex, i) => (
                  <div
                    key={i}
                    className="p-4 rounded-xl bg-surface-subtle border border-surface-border space-y-2 text-xs"
                  >
                    <span className="font-bold text-foreground">Example {ex.position}:</span>
                    <div className="font-mono bg-surface p-2.5 rounded border border-surface-border space-y-1">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Input: </span>
                        <span className="text-foreground">{ex.input}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">Output: </span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {ex.expectedOutput}
                        </span>
                      </div>
                      {ex.explanation && (
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Explanation: </span>
                          <span className="text-slate-700 dark:text-slate-300">
                            {ex.explanation}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Constraints */}
          {problem.constraintsText && (
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">
                Constraints
              </h3>
              <div className="p-4 rounded-xl bg-surface-subtle border border-surface-border text-xs font-mono whitespace-pre-line text-slate-600 dark:text-slate-300">
                {problem.constraintsText}
              </div>
            </div>
          )}
        </div>

        {/* Draggable & Scrollable Horizontal Divider Gutter */}
        <div
          onMouseDown={() => setIsDragging(true)}
          onTouchStart={() => setIsDragging(true)}
          onDoubleClick={() => setLeftWidth(50)}
          className={`hidden lg:flex items-center justify-center relative z-20 select-none shrink-0 w-3 -mx-1.5 cursor-col-resize group transition-colors ${
            isDragging ? "bg-brand-500/20" : "hover:bg-brand-500/10"
          }`}
          title="Drag horizontally to resize | Double-click to reset (50/50)"
        >
          {/* Central Line Indicator */}
          <div
            className={`w-[2px] h-full transition-colors ${
              isDragging
                ? "bg-brand-500 shadow-sm"
                : "bg-surface-border group-hover:bg-brand-500/60"
            }`}
          />

          {/* Floating Pill Scroll Button with Chevron Nudge + Grip Handle */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 flex items-center shadow-md border rounded-full px-1 py-1.5 bg-surface transition-all duration-150 ${
              isDragging
                ? "border-brand-500 scale-110 shadow-brand-500/30 ring-2 ring-brand-500/20 text-brand-500"
                : "border-surface-border text-slate-500 group-hover:border-brand-500/50 group-hover:text-brand-500 group-hover:scale-105"
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLeftWidth((w) => Math.max(w - 10, 20));
              }}
              title="Shrink problem pane (-10%)"
              className="p-0.5 hover:text-brand-500 text-slate-400 hover:bg-surface-subtle rounded transition"
            >
              <ChevronLeft className="h-3 w-3" />
            </button>

            <div className="flex flex-col items-center justify-center px-0.5 cursor-col-resize">
              <GripVertical className="h-3.5 w-3.5" />
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLeftWidth((w) => Math.min(w + 10, 80));
              }}
              title="Expand problem pane (+10%)"
              className="p-0.5 hover:text-brand-500 text-slate-400 hover:bg-surface-subtle rounded transition"
            >
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Right Panel: Code Workspace & Results */}
        <div
          ref={rightPaneRef}
          className="flex flex-col h-full bg-surface-subtle overflow-hidden w-full lg:flex-1 min-w-0"
        >
          {/* Code Area & Execution Visualizer Section */}
          <div className="flex-1 flex flex-col p-3 pb-1 min-h-0 overflow-hidden">
            {/* Editor Sub-Header Toolbar */}
            <div className="flex items-center justify-between pb-2 text-xs font-mono text-slate-400 shrink-0">
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1.5 text-foreground font-semibold">
                  <Code2 className="h-3.5 w-3.5 text-brand-500" />
                  Solution.
                  {selectedLanguage === "PYTHON"
                    ? "py"
                    : selectedLanguage === "JAVA"
                    ? "java"
                    : selectedLanguage === "CPP"
                    ? "cpp"
                    : "js"}
                </span>
                <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
                  Monaco Editor &bull; Auto-indent &bull; Bracket Pairing
                </span>
              </div>

              {/* Quick Visualizer Toggle Button in Editor Bar */}
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    setAuthAction("visualize");
                    setShowAuthModal(true);
                    return;
                  }
                  setShowVisualizer(!showVisualizer);
                }}
                className={`text-xs px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition ${
                  showVisualizer
                    ? "bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-400 font-bold shadow-xs"
                    : "hover:bg-surface border-surface-border text-slate-500 dark:text-slate-400 hover:text-foreground"
                }`}
                title={
                  !user
                    ? "Sign in required to use visualizer"
                    : showVisualizer
                    ? "Close visualizer pane"
                    : "Open interactive step-by-step visualizer beside editor"
                }
              >
                {!user ? (
                  <Lock className="h-3 w-3 text-amber-500" />
                ) : (
                  <Sparkles
                    className={`h-3 w-3 ${
                      showVisualizer ? "text-amber-500 fill-amber-500" : "text-amber-500"
                    }`}
                  />
                )}
                <span>{showVisualizer ? "Close Visualizer" : "Visualize Execution"}</span>
              </button>
            </div>

            {/* Split View: Code Editor on Left, Execution Visualizer on Right */}
            <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden gap-2 relative">
              {/* Code Editor Pane (hidden only if visualizer is in full maximize mode) */}
              {(!showVisualizer || !isVisualizerMaximized) && (
                <div
                  className="flex flex-col min-h-0 min-w-0 h-full overflow-hidden"
                  style={{
                    width: showVisualizer ? `${editorVisualizerSplit}%` : "100%",
                    flex: showVisualizer ? "none" : "1",
                  }}
                >
                  <CodeEditor
                    value={code}
                    onChange={setCode}
                    language={selectedLanguage}
                    className="flex-1 w-full"
                  />
                </div>
              )}

              {/* Resizable Divider between Code Editor and Visualizer */}
              {showVisualizer && !isVisualizerMaximized && (
                <div
                  onMouseDown={() => setIsDraggingEditorSplit(true)}
                  onTouchStart={() => setIsDraggingEditorSplit(true)}
                  onDoubleClick={() => setEditorVisualizerSplit(50)}
                  className={`hidden md:flex items-center justify-center relative z-20 select-none shrink-0 w-2.5 -mx-1 cursor-col-resize group transition-colors ${
                    isDraggingEditorSplit ? "bg-amber-500/20" : "hover:bg-amber-500/10"
                  }`}
                  title="Drag to resize editor & visualizer | Double-click to reset (50/50)"
                >
                  <div
                    className={`w-[2px] h-full transition-colors ${
                      isDraggingEditorSplit
                        ? "bg-amber-500"
                        : "bg-surface-border group-hover:bg-amber-500/60"
                    }`}
                  />
                  <div className="absolute top-1/2 -translate-y-1/2 p-0.5 rounded bg-surface border border-surface-border text-slate-400 group-hover:text-amber-500 shadow-xs">
                    <GripVertical className="h-3 w-3" />
                  </div>
                </div>
              )}

              {/* Execution Visualizer Pane beside Code Editor */}
              {showVisualizer && (
                <div
                  className="flex flex-col min-h-0 min-w-0 h-full overflow-hidden"
                  style={{
                    width: isVisualizerMaximized ? "100%" : `${100 - editorVisualizerSplit}%`,
                    flex: isVisualizerMaximized ? "1" : "none",
                  }}
                >
                  <AlgorithmVisualizer
                    problemSlug={problem.slug}
                    problemTitle={problem.title}
                    code={code}
                    language={selectedLanguage}
                    examples={problem.examples || []}
                    onClose={() => setShowVisualizer(false)}
                    isMaximized={isVisualizerMaximized}
                    onToggleMaximize={() => setIsVisualizerMaximized(!isVisualizerMaximized)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Vertical Draggable Gutter / Scrollable Split Button */}
          <div
            onMouseDown={() => setIsDraggingVertical(true)}
            onTouchStart={() => setIsDraggingVertical(true)}
            onDoubleClick={() => {
              if (isBottomCollapsed) {
                setIsBottomCollapsed(false);
                setBottomHeight(170);
              } else {
                setBottomHeight(170);
              }
            }}
            className={`w-full h-3 -my-1.5 relative z-20 select-none cursor-row-resize flex items-center justify-center group transition-colors ${
              isDraggingVertical ? "bg-brand-500/20" : "hover:bg-brand-500/10"
            }`}
            title="Drag vertically to resize testcases / editor | Double-click to reset"
          >
            {/* Horizontal line indicator */}
            <div
              className={`h-[2px] w-full transition-colors ${
                isDraggingVertical
                  ? "bg-brand-500 shadow-sm"
                  : "bg-surface-border group-hover:bg-brand-500/60"
              }`}
            />

            {/* Scrollable / Draggable Grip Pill Button */}
            <div
              className={`absolute left-1/2 -translate-x-1/2 flex items-center shadow-md border rounded-full px-2.5 py-0.5 bg-surface transition-all duration-150 ${
                isDraggingVertical
                  ? "border-brand-500 text-brand-500 scale-105 shadow-brand-500/30 ring-2 ring-brand-500/20"
                  : "border-surface-border text-slate-500 dark:text-slate-400 group-hover:border-brand-500/50 group-hover:text-brand-500 group-hover:scale-105"
              }`}
            >
              <GripHorizontal className="h-3.5 w-5" />
            </div>
          </div>

          {/* Bottom Tabs: Test Cases & Execution Verdicts (Scrollable & Collapsible) */}
          <div
            className="border-t border-surface-border bg-surface flex flex-col shrink-0 transition-[height] duration-75"
            style={{ height: isBottomCollapsed ? "38px" : `${bottomHeight}px` }}
          >
            <div className="flex items-center justify-between border-b border-surface-border px-3 text-xs font-semibold shrink-0 h-[38px]">
              <div className="flex items-center space-x-1">
                <button
                  onClick={() => {
                    setActiveTab("testcases");
                    if (isBottomCollapsed) setIsBottomCollapsed(false);
                  }}
                  className={`py-2 px-3 border-b-2 transition ${
                    activeTab === "testcases"
                      ? "border-brand-500 text-brand-500 font-bold"
                      : "border-transparent text-slate-500 dark:text-slate-400 hover:text-foreground"
                  }`}
                >
                  Sample Testcases
                </button>
                <button
                  onClick={() => {
                    setActiveTab("result");
                    if (isBottomCollapsed) setIsBottomCollapsed(false);
                  }}
                  className={`py-2 px-3 border-b-2 transition ${
                    activeTab === "result"
                      ? "border-brand-500 text-brand-500 font-bold"
                      : "border-transparent text-slate-500 dark:text-slate-400 hover:text-foreground"
                  }`}
                >
                  Execution Result
                </button>
              </div>

              {/* Right side controls: Expand/Collapse */}
              <div className="flex items-center space-x-1">
                <button
                  type="button"
                  onClick={() => {
                    if (isBottomCollapsed) {
                      setIsBottomCollapsed(false);
                      setBottomHeight(170);
                    } else {
                      setIsBottomCollapsed(true);
                    }
                  }}
                  className="px-2 py-1 rounded text-slate-500 dark:text-slate-400 hover:text-foreground hover:bg-surface-subtle transition flex items-center space-x-1 text-xs"
                  title={
                    isBottomCollapsed
                      ? "Expand test cases (view test inputs)"
                      : "Collapse test cases (maximize code editor height)"
                  }
                >
                  {isBottomCollapsed ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" />
                      <span className="text-[11px] font-medium hidden sm:inline">Expand</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" />
                      <span className="text-[11px] font-medium hidden sm:inline">Collapse</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Test Cases Scrollable Content */}
            {!isBottomCollapsed && (
              <div className="p-3 flex-1 overflow-y-auto text-xs font-mono space-y-3">
                {activeTab === "testcases" ? (
                  <div className="space-y-3">
                    {/* Horizontal scrollable case pill buttons */}
                    <div className="flex items-center space-x-2 overflow-x-auto pb-1">
                      {problem.examples?.map((ex, idx) => (
                        <button
                          key={idx}
                          onClick={() => setSelectedExampleIdx(idx)}
                          className={`px-3 py-1 rounded-md text-xs font-semibold shrink-0 transition ${
                            selectedExampleIdx === idx
                              ? "bg-brand-600 text-white shadow-xs"
                              : "bg-surface-subtle text-slate-600 dark:text-slate-400 hover:text-foreground border border-surface-border"
                          }`}
                        >
                          Case {idx + 1}
                        </button>
                      ))}
                    </div>

                    {problem.examples && problem.examples[selectedExampleIdx] && (
                      <div className="space-y-2">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Input:</span>
                          <div className="mt-1 p-2 rounded bg-surface-subtle border border-surface-border text-foreground overflow-x-auto">
                            {problem.examples[selectedExampleIdx].input}
                          </div>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">
                            Expected Output:
                          </span>
                          <div className="mt-1 p-2 rounded bg-surface-subtle border border-surface-border text-emerald-600 dark:text-emerald-400 overflow-x-auto">
                            {problem.examples[selectedExampleIdx].expectedOutput}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : isRunning ? (
                  <div className="py-6 flex flex-col items-center justify-center space-y-2 text-slate-500">
                    <Loader2 className="h-6 w-6 animate-spin text-brand-500" />
                    <p className="text-xs font-semibold text-foreground">
                      Running sample test cases in Judge0 sandbox...
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Compiling code and gathering runtime telemetry
                    </p>
                  </div>
                ) : isSubmitting ? (
                  <div className="py-6 flex flex-col items-center justify-center space-y-2 text-slate-500">
                    <Loader2 className="h-6 w-6 animate-spin text-brand-500" />
                    <p className="text-xs font-semibold text-foreground">
                      Evaluating submission against all test suites...
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Running against public & hidden test cases
                    </p>
                  </div>
                ) : submissionResult ? (
                  <div className="space-y-3">
                    <div
                      className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        submissionResult.verdict === "ACCEPTED"
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                          : "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      <div className="flex items-center space-x-2.5">
                        {submissionResult.verdict === "ACCEPTED" ? (
                          <CheckCircle2 className="h-5 w-5 shrink-0" />
                        ) : (
                          <XCircle className="h-5 w-5 shrink-0" />
                        )}
                        <div>
                          <span className="font-bold text-sm tracking-wide">
                            {submissionResult.verdict === "ACCEPTED"
                              ? "Accepted"
                              : submissionResult.verdict.replace(/_/g, " ")}
                          </span>
                          <span className="ml-2 text-xs opacity-80">
                            ({submissionResult.passedTestCases} / {submissionResult.totalTestCases}{" "}
                            test cases passed)
                          </span>
                        </div>
                      </div>
                      <div className="text-xs font-mono space-x-3 opacity-90">
                        {submissionResult.executionTimeMs != null && (
                          <span>
                            Runtime:{" "}
                            <strong className="text-foreground">
                              {submissionResult.executionTimeMs} ms
                            </strong>
                          </span>
                        )}
                        {submissionResult.memoryKb != null && (
                          <span>
                            Memory:{" "}
                            <strong className="text-foreground">
                              {(submissionResult.memoryKb / 1024).toFixed(1)} MB
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>

                    {submissionResult.errorMessage && (
                      <div className="p-3 rounded-lg bg-surface-subtle border border-surface-border text-rose-500 font-mono text-xs whitespace-pre-wrap">
                        {submissionResult.errorMessage}
                      </div>
                    )}

                    {/* LeetCode & GFG Style Failing Test Case Output */}
                    {submissionResult.failedTestCase && (
                      <div className="space-y-3 pt-1 font-mono text-xs">
                        <div className="flex items-center justify-between pb-1 border-b border-surface-border">
                          <span className="font-bold text-rose-500 flex items-center gap-1.5">
                            <XCircle className="h-4 w-4" />
                            Failed Test Case (Case #{submissionResult.failedTestCase.caseNumber})
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 font-sans font-semibold">
                            {submissionResult.failedTestCase.status || "Wrong Answer"}
                          </span>
                        </div>

                        <div>
                          <span className="text-slate-500 dark:text-slate-400 font-sans font-medium">Input:</span>
                          <div className="mt-1 p-2.5 rounded-lg bg-surface-subtle border border-surface-border text-foreground overflow-x-auto whitespace-pre-wrap">
                            {submissionResult.failedTestCase.input}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <span className="text-slate-500 dark:text-slate-400 font-sans font-medium">Expected Output:</span>
                            <div className="mt-1 p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 overflow-x-auto whitespace-pre-wrap">
                              {submissionResult.failedTestCase.expectedOutput}
                            </div>
                          </div>

                          <div>
                            <span className="text-slate-500 dark:text-slate-400 font-sans font-medium">Your Output:</span>
                            <div className="mt-1 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 overflow-x-auto whitespace-pre-wrap">
                              {submissionResult.failedTestCase.actualOutput || "(empty output)"}
                            </div>
                          </div>
                        </div>

                        {submissionResult.failedTestCase.stdout && (
                          <div className="space-y-1 pt-1">
                            <div className="flex items-center space-x-2 text-xs">
                              <Terminal className="h-3.5 w-3.5 text-sky-500" />
                              <span className="font-semibold text-sky-600 dark:text-sky-400 font-sans">
                                Stdout:
                              </span>
                            </div>
                            <div className="p-2.5 rounded-lg bg-slate-950 text-emerald-400 font-mono text-xs whitespace-pre-wrap shadow-inner overflow-x-auto max-h-48 overflow-y-auto">
                              {submissionResult.failedTestCase.stdout}
                            </div>
                          </div>
                        )}

                        {submissionResult.failedTestCase.error && (
                          <div>
                            <span className="text-rose-500 font-sans font-medium">Diagnostics / Error:</span>
                            <div className="mt-1 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-500 whitespace-pre-wrap">
                              {submissionResult.failedTestCase.error}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : executionResult ? (
                  <div className="space-y-3">
                    {/* Overall Verdict Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center space-x-2">
                        <span
                          className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full border ${
                            executionResult.verdict === "ACCEPTED"
                              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                              : "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {executionResult.verdict === "ACCEPTED"
                            ? "Accepted"
                            : executionResult.verdict.replace(/_/g, " ")}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {executionResult.passedTestCases} / {executionResult.totalTestCases} passed
                        </span>
                      </div>

                      <div className="flex items-center space-x-3 text-xs font-mono text-slate-500 dark:text-slate-400">
                        <span>
                          Runtime:{" "}
                          <strong className="text-foreground">{executionResult.runtimeMs} ms</strong>
                        </span>
                        {executionResult.memoryKb > 0 && (
                          <span>
                            Memory:{" "}
                            <strong className="text-foreground">
                              {(executionResult.memoryKb / 1024).toFixed(1)} MB
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Compile Error Output */}
                    {executionResult.compileOutput && (
                      <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 font-mono text-xs whitespace-pre-wrap">
                        <div className="font-bold mb-1">Compilation Output:</div>
                        {executionResult.compileOutput}
                      </div>
                    )}

                    {/* Per-Test Case Tabs */}
                    {executionResult.testCases && executionResult.testCases.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center space-x-2 overflow-x-auto pb-1">
                          {executionResult.testCases.map((tc, idx) => (
                            <button
                              key={idx}
                              onClick={() => setSelectedResultCaseIdx(idx)}
                              className={`px-3 py-1 rounded-md text-xs font-semibold shrink-0 transition flex items-center space-x-1.5 ${
                                selectedResultCaseIdx === idx
                                  ? "bg-surface text-foreground border border-slate-400 dark:border-slate-500 shadow-xs"
                                  : "bg-surface-subtle text-slate-500 hover:text-foreground border border-surface-border"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  tc.passed ? "bg-emerald-500" : "bg-rose-500"
                                }`}
                              />
                              <span>Case {tc.caseNumber}</span>
                            </button>
                          ))}
                        </div>

                        {executionResult.testCases[selectedResultCaseIdx] && (
                          <div className="space-y-2 pt-1 font-mono text-xs">
                            <div>
                              <span className="text-slate-500 dark:text-slate-400">Input:</span>
                              <div className="mt-1 p-2 rounded bg-surface-subtle border border-surface-border text-foreground overflow-x-auto">
                                {executionResult.testCases[selectedResultCaseIdx].input}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <span className="text-slate-500 dark:text-slate-400">
                                  Expected Output:
                                </span>
                                <div className="mt-1 p-2 rounded bg-surface-subtle border border-surface-border text-emerald-600 dark:text-emerald-400 overflow-x-auto">
                                  {executionResult.testCases[selectedResultCaseIdx].expectedOutput}
                                </div>
                              </div>

                              <div>
                                <span className="text-slate-500 dark:text-slate-400">
                                  Your Output:
                                </span>
                                <div
                                  className={`mt-1 p-2 rounded bg-surface-subtle border border-surface-border overflow-x-auto ${
                                    executionResult.testCases[selectedResultCaseIdx].passed
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {executionResult.testCases[selectedResultCaseIdx].actualOutput ||
                                    "(empty output)"}
                                </div>
                              </div>
                            </div>

                            {executionResult.testCases[selectedResultCaseIdx].stdout && (
                              <div className="space-y-1.5 pt-1">
                                <div className="flex items-center space-x-2 text-xs">
                                  <Terminal className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                                  <span className="font-semibold text-sky-700 dark:text-sky-300">
                                    Stdout / Debug Output:
                                  </span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-500 border border-sky-500/20 font-mono">
                                    System.out / print
                                  </span>
                                </div>
                                <div className="p-3 rounded-lg bg-slate-950 dark:bg-black border border-slate-800 text-emerald-400 dark:text-emerald-300 font-mono text-xs whitespace-pre-wrap shadow-inner overflow-x-auto max-h-56 overflow-y-auto">
                                  {executionResult.testCases[selectedResultCaseIdx].stdout}
                                </div>
                              </div>
                            )}

                            {executionResult.testCases[selectedResultCaseIdx].error && (
                              <div>
                                <span className="text-rose-500">Error / Diagnostics:</span>
                                <div className="mt-1 p-2 rounded bg-rose-500/10 border border-rose-500/20 text-rose-500 whitespace-pre-wrap">
                                  {executionResult.testCases[selectedResultCaseIdx].error}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : !user ? (
                  <div className="py-6 text-center space-y-3 text-slate-500 dark:text-slate-400">
                    <div className="h-10 w-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-500 mx-auto">
                      <Lock className="h-5 w-5" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-sm font-bold text-foreground">Sign in to Run & Submit Code</h4>
                      <p className="text-xs max-w-sm mx-auto">
                        Execute against test cases in isolated sandboxes, view real-time diagnostics, and save your submissions.
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        setAuthAction("run");
                        setShowAuthModal(true);
                      }}
                      className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold shadow-sm transition"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      <span>Sign In to Continue</span>
                    </button>
                  </div>
                ) : (
                  <div className="py-6 text-center space-y-2 text-slate-500 dark:text-slate-400">
                    <div className="h-9 w-9 rounded-full bg-brand-500/10 border border-brand-500/20 flex items-center justify-center text-brand-500 mx-auto">
                      <Terminal className="h-4 w-4" />
                    </div>
                    <h4 className="text-sm font-semibold text-foreground">No execution results yet</h4>
                    <p className="text-xs max-w-sm mx-auto">
                      Click <span className="font-semibold text-foreground">Run Code</span> to test
                      against sample cases, or{" "}
                      <span className="font-semibold text-foreground">Submit</span> to evaluate
                      against hidden test suites.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Authentication Required Modal */}
      {showAuthModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-surface border border-surface-border shadow-2xl p-6 space-y-5 animate-in zoom-in-95">
            {/* Close Button */}
            <button
              onClick={() => setShowAuthModal(false)}
              className="absolute right-4 top-4 p-1.5 rounded-lg text-slate-400 hover:text-foreground hover:bg-surface-subtle transition"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Header */}
            <div className="flex items-start space-x-3.5">
              <div className="h-11 w-11 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-foreground">
                  {authAction === "run"
                    ? "Sign in to Run Code"
                    : authAction === "submit"
                    ? "Sign in to Submit Solution"
                    : authAction === "hint"
                    ? "Sign in to View Hints"
                    : "Sign in to Use Visualizer"}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {authAction === "hint"
                    ? "An active account is required to unlock progressive step-by-step problem hints."
                    : authAction === "visualize"
                    ? "An active account is required to access the interactive algorithm execution visualizer."
                    : "An active account is required to execute code in isolated runtime environments."}
                </p>
              </div>
            </div>

            {/* Perks */}
            <div className="p-3.5 rounded-xl bg-surface-subtle border border-surface-border space-y-2 text-xs">
              {authAction === "hint" ? (
                <>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>4-step progressive hints (Hint 1, Key Insight, Blueprint, Visuals)</span>
                  </div>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Multi-language code solutions (Java 21, Python 3, C++, JS)</span>
                  </div>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Track Blind 75 and SDE-1 roadmap progress</span>
                  </div>
                </>
              ) : authAction === "visualize" ? (
                <>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Step-by-step memory, array, hash map & pointer visualizer</span>
                  </div>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Automatic Big-O Time and Space complexity breakdown</span>
                  </div>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Interactive speed controls & custom input animations</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Multi-language sandboxes (Java 21, Python 3, C++, JS)</span>
                  </div>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Runtime & memory consumption benchmarking</span>
                  </div>
                  <div className="flex items-center space-x-2 text-slate-700 dark:text-slate-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    <span>Track Blind 75 and SDE-1 roadmap progress</span>
                  </div>
                </>
              )}
            </div>

            {/* Action buttons */}
            <div className="space-y-2 pt-1">
              <Link
                href={`/login?redirect=${encodeURIComponent(`/problems/${slug}`)}`}
                className="w-full py-2.5 px-4 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-sm font-semibold text-center block transition shadow-sm flex items-center justify-center space-x-2"
              >
                <LogIn className="h-4 w-4" />
                <span>Sign In to Continue</span>
              </Link>

              <Link
                href={`/register?redirect=${encodeURIComponent(`/problems/${slug}`)}`}
                className="w-full py-2.5 px-4 rounded-lg bg-surface-subtle border border-surface-border hover:bg-surface-muted text-foreground text-sm font-semibold text-center block transition flex items-center justify-center space-x-2"
              >
                <UserPlus className="h-4 w-4 text-slate-400" />
                <span>Create Free Account</span>
              </Link>
            </div>

            <div className="text-center">
              <button
                onClick={() => setShowAuthModal(false)}
                className="text-xs text-slate-400 hover:text-foreground transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4-Step Progressive Hints Modal (Little Hint -> More -> Blueprint -> Visualization) */}
      <ProblemHintsModal
        problemSlug={problem.slug}
        problemTitle={problem.title}
        tags={problem.tags?.map((t) => t.name) || []}
        language={selectedLanguage}
        isOpen={showHintsModal}
        onClose={() => setShowHintsModal(false)}
        onOpenVisualizer={() => {
          setShowHintsModal(false);
          if (!user) {
            setAuthAction("visualize");
            setShowAuthModal(true);
            return;
          }
          setShowVisualizer(true);
        }}
      />

      {/* Post-Submission Success Dialog (with Cancel & Visualize Buttons) */}
      <SubmissionSuccessModal
        isOpen={showSubmissionSuccessModal}
        problemTitle={problem.title}
        passedTestCases={submissionResult?.passedTestCases || 0}
        totalTestCases={submissionResult?.totalTestCases || 0}
        runtimeMs={submissionResult?.executionTimeMs}
        memoryKb={submissionResult?.memoryKb}
        language={selectedLanguage}
        onCancel={() => setShowSubmissionSuccessModal(false)}
        onVisualize={() => {
          setShowSubmissionSuccessModal(false);
          setShowSubmissionVisualizerModal(true);
        }}
      />

      {/* Post-Submission Code & Algorithm Visualizer Modal Dialog */}
      <SubmissionVisualizerModal
        isOpen={showSubmissionVisualizerModal}
        problemSlug={problem.slug}
        problemTitle={problem.title}
        code={submittedCodeSnapshot || code}
        language={submittedLanguageSnapshot || selectedLanguage}
        examples={problem.examples || []}
        onClose={() => setShowSubmissionVisualizerModal(false)}
      />
    </div>
  );
}
