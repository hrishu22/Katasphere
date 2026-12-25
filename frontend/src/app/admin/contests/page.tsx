"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { useAuth } from "@/contexts/AuthContext";
import {
  getFacultyContests,
  createFacultyContest,
  updateFacultyContest,
  getContestDetail,
  getAdminParticipants,
  getAdminSubmissions,
  downloadGradebookCsv,
  getMyCollegeContext,
  registerCollege,
  updateMyCollege,
  getCollegePlans,
  selectOrExtendCollegePlan,
  purchaseAdditionalContests,
} from "@/lib/contest-api";
import { apiClient, ApiResponse } from "@/lib/api-client";
import {
  ContestDto,
  ContestProblemDto,
  ContestParticipantDto,
  ContestSubmissionDto,
  CreateContestPayload,
  CollegeAdminDto,
  CollegePlanOptionDto,
} from "@/types/contest";
import {
  ShieldCheck,
  ShieldAlert,
  Building2,
  Users,
  Trophy,
  Calendar,
  Clock,
  Plus,
  Search,
  Download,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Loader2,
  KeyRound,
  FileCode2,
  Copy,
  Check,
  Eye,
  X,
  Sparkles,
  ArrowRight,
  GraduationCap,
  Edit3,
  RefreshCw,
} from "lucide-react";

interface CatalogProblemSummary {
  id: string;
  slug: string;
  title: string;
  difficulty: "EASY" | "MEDIUM" | "HARD";
}

export default function AdminContestsPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const isCollegeAdmin = Boolean(
    user && (user.isCollegeAdmin || user.role === "COLLEGE_ADMIN" || user.role === "ADMIN")
  );
  const [contests, setContests] = useState<ContestDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [catalogProblems, setCatalogProblems] = useState<CatalogProblemSummary[]>([]);
  const [adminCollege, setAdminCollege] = useState<CollegeAdminDto | null>(null);
  const [collegePlans, setCollegePlans] = useState<CollegePlanOptionDto[]>([]);

  // Post-registration setup & plan purchase state (shown right on Admin Portal after registering)
  const [showSetupAndPlans, setShowSetupAndPlans] = useState(false);
  const [setupFullName, setSetupFullName] = useState("");
  const [setupAddress, setSetupAddress] = useState("");
  const [setupCity, setSetupCity] = useState("");
  const [setupExpectedStudents, setSetupExpectedStudents] = useState<number>(100);
  const [selectedPlanCode, setSelectedPlanCode] = useState<string>("STARTER_MONTHLY");
  const [topUpCount, setTopUpCount] = useState<number>(2);
  const [savingSetup, setSavingSetup] = useState(false);
  const [setupMsg, setSetupMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Inline College Registration state (if admin hasn't registered a college yet)
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regExpected, setRegExpected] = useState(100);
  const [regDept, setRegDept] = useState("");
  const [regCity, setRegCity] = useState("");
  const [regWebsite, setRegWebsite] = useState("");
  const [registeringCollege, setRegisteringCollege] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  // Modal: Create or Edit/Reschedule Exam Wizard
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingContestSlug, setEditingContestSlug] = useState<string | null>(null);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Modal: Contest Details View (opened when Admin clicks on the contest name)
  const [selectedContestForDetail, setSelectedContestForDetail] = useState<ContestDto | null>(null);
  const [detailProblems, setDetailProblems] = useState<ContestProblemDto[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  // Form State
  const [formCollege, setFormCollege] = useState("IIT Delhi - Dept. of Computer Science");
  const [formTitle, setFormTitle] = useState("");
  const [formSlug, setFormSlug] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formDuration, setFormDuration] = useState(90);
  const [formStartTime, setFormStartTime] = useState("");
  const [formEndTime, setFormEndTime] = useState("");
  const [formAllowTabSwitch, setFormAllowTabSwitch] = useState(true);
  const [formMaxTabSwitches, setFormMaxTabSwitches] = useState(3);
  const [selectedProblems, setSelectedProblems] = useState<Array<{ id: string; title: string; difficulty: string; points: number }>>([]);
  const [problemSearch, setProblemSearch] = useState("");
  const [targetQuestionCount, setTargetQuestionCount] = useState<number>(3);
  const [problemDifficultyFilter, setProblemDifficultyFilter] = useState<"ALL" | "EASY" | "MEDIUM" | "HARD">("ALL");
  const [easyCountNeeded, setEasyCountNeeded] = useState<number>(1);
  const [mediumCountNeeded, setMediumCountNeeded] = useState<number>(1);
  const [hardCountNeeded, setHardCountNeeded] = useState<number>(1);

  // Drawer / Modal: Live Proctoring Monitor
  const [selectedContestForMonitor, setSelectedContestForMonitor] = useState<ContestDto | null>(null);
  const [monitorParticipants, setMonitorParticipants] = useState<ContestParticipantDto[]>([]);
  const [monitorSubmissions, setMonitorSubmissions] = useState<ContestSubmissionDto[]>([]);
  const [monitorLoading, setMonitorLoading] = useState(false);
  const [monitorRefreshing, setMonitorRefreshing] = useState(false);
  const [monitorLastUpdated, setMonitorLastUpdated] = useState<string>("");
  const [monitorTab, setMonitorTab] = useState<"PARTICIPANTS" | "SUBMISSIONS">("PARTICIPANTS");

  // Copy code feedback
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Initialize dates
  useEffect(() => {
    const now = new Date();
    const end = new Date(now.getTime() + 12 * 60 * 60 * 1000);
    setFormStartTime(now.toISOString().slice(0, 16));
    setFormEndTime(end.toISOString().slice(0, 16));
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [data, ctx, plans] = await Promise.all([
        getFacultyContests(),
        getMyCollegeContext().catch(() => ({ adminCollege: null, studentCollege: null })),
        getCollegePlans().catch(() => []),
      ]);
      setContests(data);
      setCollegePlans(plans);
      if (ctx.adminCollege) {
        const col = ctx.adminCollege;
        setAdminCollege(col);
        setFormCollege(col.name);
        setSetupFullName(col.name || "");
        setSetupAddress(col.address || "");
        setSetupCity(col.city || "");
        setSetupExpectedStudents(col.expectedStudents || 100);
        if (col.planCode === "NONE" || col.contestQuotaTotal === 0 || !col.address) {
          setShowSetupAndPlans(true);
        }
      } else if (user?.email) {
        setRegEmail(user.email);
      }
    } catch (err) {
      console.error("Failed to load faculty contests", err);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveDetailsAndPurchasePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminCollege) return;
    setSetupMsg(null);
    if (!setupFullName.trim()) {
      setSetupMsg({ type: "err", text: "College Full Name is required." });
      return;
    }
    if (!setupAddress.trim()) {
      setSetupMsg({ type: "err", text: "Campus Address is required." });
      return;
    }
    setSavingSetup(true);
    try {
      await updateMyCollege({
        name: setupFullName.trim(),
        officialEmail: adminCollege.officialEmail,
        expectedStudents: setupExpectedStudents ? Number(setupExpectedStudents) : 100,
        address: setupAddress.trim(),
        city: setupCity.trim() || undefined,
        department: adminCollege.department || undefined,
        website: adminCollege.website || undefined,
        phone: adminCollege.phone || undefined,
        state: adminCollege.state || undefined,
        country: adminCollege.country || "India",
      });
      const countToBuy = Math.max(1, Number(topUpCount) || 1);
      const updatedWithContests = await purchaseAdditionalContests(countToBuy);
      setAdminCollege(updatedWithContests);
      setFormCollege(updatedWithContests.name);
      setSetupMsg({
        type: "ok",
        text: `College details saved & +${countToBuy} contest(s) purchased! You now have ${updatedWithContests.contestsLeft} contests available to schedule.`,
      });
    } catch (err: any) {
      setSetupMsg({ type: "err", text: err?.message || "Failed to save college details and purchase contests." });
    } finally {
      setSavingSetup(false);
    }
  };

  const handleQuickPurchasePlan = async (planCode: string) => {
    setSetupMsg(null);
    setSavingSetup(true);
    try {
      const updated = await selectOrExtendCollegePlan(planCode);
      setAdminCollege(updated);
      setSetupMsg({
        type: "ok",
        text: `${updated.planName} purchased! Total available contests: ${updated.contestsLeft}.`,
      });
    } catch (err: any) {
      setSetupMsg({ type: "err", text: err?.message || "Failed to purchase plan." });
    } finally {
      setSavingSetup(false);
    }
  };

  const handleTopUpContests = async (count: number = 2) => {
    setSetupMsg(null);
    setSavingSetup(true);
    try {
      const updated = await purchaseAdditionalContests(count);
      setAdminCollege(updated);
      setSetupMsg({
        type: "ok",
        text: `Added +${count} additional contests! You now have ${updated.contestsLeft} contests left.`,
      });
    } catch (err: any) {
      setSetupMsg({ type: "err", text: err?.message || "Failed to add additional contests." });
    } finally {
      setSavingSetup(false);
    }
  };

  const handleQuickRegisterCollege = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    if (!regName.trim() || !regEmail.trim() || !regExpected || regExpected < 1) {
      setRegError("College Name, Official Email, and Expected Students are required.");
      return;
    }
    setRegisteringCollege(true);
    try {
      const created = await registerCollege({
        name: regName.trim(),
        officialEmail: regEmail.trim(),
        expectedStudents: Number(regExpected),
        department: regDept.trim() || undefined,
        city: regCity.trim() || undefined,
        website: regWebsite.trim() || undefined,
      });
      setAdminCollege(created);
      setFormCollege(created.name);
    } catch (err: any) {
      setRegError(err.message || "Failed to register college.");
    } finally {
      setRegisteringCollege(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    if (!isCollegeAdmin) {
      router.replace("/login?role=admin&redirect=/admin/contests");
      return;
    }
    loadData();
  }, [authLoading, isCollegeAdmin, router]);

  // Load problem catalog for selector (only when signed in as College Admin)
  useEffect(() => {
    if (authLoading || !isCollegeAdmin) return;
    async function fetchCatalog() {
      try {
        const res = await apiClient<ApiResponse<{ content: CatalogProblemSummary[] }>>("/api/v1/problems?size=100");
        if (res.data?.content) {
          setCatalogProblems(res.data.content);
        }
      } catch (err) {
        console.error("Failed to fetch catalog problems", err);
      }
    }
    fetchCatalog();
  }, [authLoading, isCollegeAdmin]);

  // Open Contest Details modal when Admin clicks on the name of a contest
  const openContestDetails = async (c: ContestDto) => {
    setSelectedContestForDetail(c);
    setDetailProblems([]);
    setDetailLoading(true);
    try {
      const detail = await getContestDetail(c.slug);
      if (detail?.contest) {
        setSelectedContestForDetail({
          ...c,
          ...detail.contest,
          accessCode: c.accessCode || detail.contest.accessCode,
        });
      }
      setDetailProblems(detail?.problems || []);
    } catch (err) {
      console.error("Failed to fetch contest details", err);
    } finally {
      setDetailLoading(false);
    }
  };

  const toLocalDateTimeInput = (iso: string) => {
    try {
      const d = new Date(iso);
      const offsetMs = d.getTimezoneOffset() * 60000;
      return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
    } catch {
      return "";
    }
  };

  // Open the Reschedule / Edit modal (only allowed before examination start time)
  const openEditOrRescheduleContest = async (c: ContestDto) => {
    if (new Date(c.startTime).getTime() <= Date.now()) {
      alert("This examination has already started or concluded. Editing and rescheduling are only allowed before the start time of the examination.");
      return;
    }

    setSelectedContestForDetail(null);
    setEditingContestSlug(c.slug);
    setFormCollege(c.collegeName || adminCollege?.name || "");
    setFormTitle(c.title);
    setFormSlug(c.slug);
    setFormDesc(c.description || "");
    setFormCode(c.accessCode || "");
    setFormDuration(c.durationMinutes || 90);
    setFormStartTime(toLocalDateTimeInput(c.startTime));
    setFormEndTime(toLocalDateTimeInput(c.endTime));
    setFormAllowTabSwitch(c.allowTabSwitch ?? true);
    setFormMaxTabSwitches(c.maxTabSwitches ?? 3);
    setWizardStep(1);
    setCreateError(null);
    setShowCreateModal(true);

    try {
      const detail = await getContestDetail(c.slug);
      if (detail?.problems && detail.problems.length > 0) {
        setSelectedProblems(
          detail.problems.map((p) => ({
            id: p.problemId || p.id,
            title: p.title,
            difficulty: p.difficulty,
            points: p.points || 100,
          }))
        );
      }
    } catch (err) {
      console.error("Failed to load problems for editing contest", err);
    }
  };

  // Fetch/Refresh monitor data (used on open, manual Refresh button click, and 10s auto-poll)
  const refreshMonitorData = async (slugToFetch: string, isBackgroundRefresh = false) => {
    if (isBackgroundRefresh) {
      setMonitorRefreshing(true);
    } else {
      setMonitorLoading(true);
    }
    try {
      const [parts, subs] = await Promise.all([
        getAdminParticipants(slugToFetch),
        getAdminSubmissions(slugToFetch),
      ]);
      setMonitorParticipants(parts);
      setMonitorSubmissions(subs);
      setMonitorLastUpdated(new Date().toLocaleTimeString());
    } catch (err) {
      console.error("Failed to fetch monitor data", err);
    } finally {
      setMonitorLoading(false);
      setMonitorRefreshing(false);
    }
  };

  // Open monitor drawer
  const openMonitor = async (c: ContestDto) => {
    setSelectedContestForMonitor(c);
    await refreshMonitorData(c.slug, false);
  };

  // Automatically fetch latest monitor data every 10 seconds while the Monitor sidebar is open
  useEffect(() => {
    if (!selectedContestForMonitor) return;
    const intervalId = setInterval(() => {
      refreshMonitorData(selectedContestForMonitor.slug, true);
    }, 10000);
    return () => clearInterval(intervalId);
  }, [selectedContestForMonitor]);

  const handleAutoSelectQuestions = () => {
    const pickRandom = (list: CatalogProblemSummary[], count: number) => {
      const shuffled = [...list].sort(() => Math.random() - 0.5);
      return shuffled.slice(0, Math.max(0, count));
    };

    const easyPool = catalogProblems.filter((p) => p.difficulty === "EASY");
    const mediumPool = catalogProblems.filter((p) => p.difficulty === "MEDIUM");
    const hardPool = catalogProblems.filter((p) => p.difficulty === "HARD");

    const totalByDifficultyMix = easyCountNeeded + mediumCountNeeded + hardCountNeeded;
    let chosen: CatalogProblemSummary[] = [];

    if (totalByDifficultyMix > 0) {
      chosen = [
        ...pickRandom(easyPool, easyCountNeeded),
        ...pickRandom(mediumPool, mediumCountNeeded),
        ...pickRandom(hardPool, hardCountNeeded),
      ];
      setTargetQuestionCount(chosen.length);
    } else if (targetQuestionCount > 0) {
      const pool =
        problemDifficultyFilter === "ALL"
          ? catalogProblems
          : catalogProblems.filter((p) => p.difficulty === problemDifficultyFilter);
      chosen = pickRandom(pool, targetQuestionCount);
    }

    setSelectedProblems(
      chosen.map((p) => ({
        id: p.id,
        title: p.title,
        difficulty: p.difficulty,
        points: p.difficulty === "EASY" ? 100 : p.difficulty === "MEDIUM" ? 200 : 300,
      }))
    );
  };

  const generateSlugAndCode = () => {
    if (formTitle) {
      const slugVal = formTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");
      setFormSlug(slugVal);
    }
    const randCode = Math.random().toString(36).substring(2, 8).toUpperCase();
    setFormCode(randCode);
  };

  const handleAddProblem = (p: CatalogProblemSummary) => {
    if (selectedProblems.some((x) => x.id === p.id)) return;
    const defaultPts = p.difficulty === "EASY" ? 100 : p.difficulty === "MEDIUM" ? 200 : 300;
    setSelectedProblems([...selectedProblems, { id: p.id, title: p.title, difficulty: p.difficulty, points: defaultPts }]);
  };

  const handleRemoveProblem = (id: string) => {
    setSelectedProblems(selectedProblems.filter((p) => p.id !== id));
  };

  const handlePointChange = (id: string, pts: number) => {
    setSelectedProblems(
      selectedProblems.map((p) => (p.id === id ? { ...p, points: Math.max(10, pts) } : p))
    );
  };

  const handleCreateContest = async () => {
    if (!formTitle || !formCollege || !formSlug || !formCode) {
      setCreateError("Please complete all required fields.");
      return;
    }
    if (selectedProblems.length === 0) {
      setCreateError("Please select at least 1 problem for the examination.");
      return;
    }

    setCreating(true);
    setCreateError(null);

    const payload: CreateContestPayload = {
      collegeName: formCollege,
      title: formTitle,
      slug: formSlug,
      description: formDesc,
      accessCode: formCode,
      startTime: new Date(formStartTime).toISOString(),
      endTime: new Date(formEndTime).toISOString(),
      durationMinutes: formDuration,
      scoringSystem: "POINTS",
      allowTabSwitch: formAllowTabSwitch,
      maxTabSwitches: formMaxTabSwitches,
      isPublished: true,
      problems: selectedProblems.map((p, idx) => ({
        problemId: p.id,
        points: p.points,
        orderIndex: idx,
      })),
    };

    try {
      if (editingContestSlug) {
        await updateFacultyContest(editingContestSlug, payload);
      } else {
        await createFacultyContest(payload);
      }
      setShowCreateModal(false);
      resetForm();
      loadData();
    } catch (err: any) {
      setCreateError(err.message || (editingContestSlug ? "Failed to reschedule/update contest." : "Failed to create contest."));
    } finally {
      setCreating(false);
    }
  };

  const resetForm = () => {
    setEditingContestSlug(null);
    setFormTitle("");
    setFormSlug("");
    setFormDesc("");
    setFormCode("");
    setSelectedProblems([]);
    setWizardStep(1);
    setCreateError(null);
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(text);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  // Compute aggregate stats
  const totalExams = contests.length;
  const activeExams = contests.filter((c) => c.status === "ACTIVE").length;
  const totalUniqueCandidatesEvaluated = adminCollege?.uniqueCandidatesEvaluated ?? 0;

  if (authLoading || !isCollegeAdmin) {
    return (
      <AppShell>
        <div className="max-w-xl mx-auto px-4 py-24 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-brand-500 mx-auto mb-3" />
          <p className="text-sm font-semibold text-foreground">
            Redirecting to College Admin Sign-In...
          </p>
          <p className="text-xs text-slate-400 mt-1">
            The Faculty Examination Console requires a verified College Admin login.
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-brand-400 mb-1">
              <GraduationCap className="h-4 w-4" />
              <span>University Faculty Console</span>
            </div>
            <h1 className="text-3xl font-extrabold text-foreground tracking-tight">
              Institutional Examination Management
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Create proctored coding assessments, enforce access control, and monitor live test-taker violations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-surface hover:bg-surface-subtle border border-surface-border text-foreground font-semibold text-sm transition"
            >
              <ShieldAlert className="h-4 w-4 text-rose-400" />
              <span>Admin Dashboard</span>
            </Link>
            <button
              onClick={() => {
                if (!adminCollege) {
                  alert("Please register your college in the card below first so your exams are linked to your official College ID.");
                  return;
                }
                const hasValidPurchase =
                  adminCollege.planCode &&
                  adminCollege.planCode !== "NONE" &&
                  adminCollege.contestQuotaTotal > 0 &&
                  adminCollege.contestsLeft > 0;
                if (!hasValidPurchase) {
                  setShowSetupAndPlans(true);
                  setSetupMsg({
                    type: "err",
                    text: "Only the Admin of a college with a valid purchased plan and remaining contest quota can create a contest. Please complete your college details and purchase a Contest Plan below.",
                  });
                  return;
                }
                setEditingContestSlug(null);
                resetForm();
                setFormCollege(adminCollege.name);
                generateSlugAndCode();
                const now = new Date();
                const end = new Date(now.getTime() + 12 * 60 * 60 * 1000);
                setFormStartTime(toLocalDateTimeInput(now.toISOString()));
                setFormEndTime(toLocalDateTimeInput(end.toISOString()));
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold text-sm transition shadow-lg shadow-brand-600/20"
            >
              <Plus className="h-4 w-4" />
              <span>Create New Examination</span>
            </button>
          </div>
        </div>

        {/* College Registration / Unique ID Banner */}
        {adminCollege ? (
          <>
            <div className="mb-6 p-6 rounded-3xl bg-gradient-to-r from-brand-600/15 via-purple-600/10 to-surface border border-brand-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-400">
                  <Building2 className="h-4 w-4" />
                  <span>Registered Institution • {adminCollege.officialEmail}</span>
                </div>
                <h2 className="text-xl font-extrabold text-foreground">{adminCollege.name}</h2>
                <p className="text-xs text-slate-400">
                  Expected Capacity: <strong className="text-foreground">{adminCollege.expectedStudents} students</strong> • Verified Linked Students: <strong className="text-emerald-400">{adminCollege.linkedStudents}</strong>
                  {adminCollege.address ? (
                    <> • Address: <strong className="text-slate-300">{adminCollege.address}{adminCollege.city ? `, ${adminCollege.city}` : ""}</strong></>
                  ) : null}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="px-4 py-2.5 rounded-2xl bg-background border border-amber-500/40 flex flex-wrap items-center gap-3">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                      {adminCollege.planName || "Contest Quota"}
                    </span>
                    <span className="text-sm font-extrabold text-amber-400">
                      {adminCollege.contestsLeft} Contest{adminCollege.contestsLeft === 1 ? "" : "s"} Left{" "}
                      <span className="text-[11px] font-normal text-slate-400">
                        ({adminCollege.contestsUsed}/{adminCollege.contestQuotaTotal} used)
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={topUpCount}
                      onChange={(e) => setTopUpCount(Math.max(1, parseInt(e.target.value) || 1))}
                      aria-label="Number of contests to purchase"
                      placeholder="No."
                      className="w-16 px-2.5 py-1.5 rounded-xl bg-surface border border-surface-border text-foreground font-extrabold text-xs text-center focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                    <button
                      type="button"
                      disabled={savingSetup}
                      onClick={() => handleTopUpContests(Math.max(1, Number(topUpCount) || 1))}
                      className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold transition disabled:opacity-50"
                    >
                      Purchase +{Math.max(1, Number(topUpCount) || 1)} Contest
                      {Math.max(1, Number(topUpCount) || 1) === 1 ? "" : "s"}
                    </button>
                  </div>
                </div>

                <div className="px-4 py-2.5 rounded-2xl bg-background border border-brand-500/40 flex items-center gap-3">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                      College Unique ID (Share with Students)
                    </span>
                    <span className="font-mono text-lg font-extrabold text-brand-400 tracking-widest">
                      {adminCollege.collegeCode}
                    </span>
                  </div>
                  <button
                    onClick={() => copyToClipboard(adminCollege.collegeCode)}
                    className="p-2 rounded-xl bg-surface hover:bg-surface-subtle border border-surface-border text-foreground transition"
                    title="Copy College Unique ID"
                  >
                    {copiedCode === adminCollege.collegeCode ? (
                      <Check className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4 text-brand-400" />
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowSetupAndPlans(!showSetupAndPlans)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-surface hover:bg-surface-subtle border border-surface-border text-xs font-bold text-foreground transition"
                >
                  <span>{showSetupAndPlans ? "Hide College Details" : "Edit College Details"}</span>
                </button>
              </div>
            </div>

            {/* Post-Registration Details & Plan Activation Panel on Admin Portal */}
            {(showSetupAndPlans || adminCollege.planCode === "NONE" || adminCollege.contestQuotaTotal === 0) && (
              <div className="mb-8 p-6 sm:p-8 rounded-3xl bg-surface border-2 border-amber-500/40 shadow-xl space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 mb-1">
                      <Sparkles className="h-4 w-4" />
                      <span>
                        {adminCollege.planCode === "NONE" || adminCollege.contestQuotaTotal === 0
                          ? "Step 2: Complete College Details & Activate Contest Plan"
                          : "Manage College Details & Contest Quota"}
                      </span>
                    </div>
                    <h3 className="text-lg font-extrabold text-foreground">
                      Complete Institution Details &amp; Activate Contest Quota
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Your Unique College ID is <strong className="font-mono text-brand-400">{adminCollege.collegeCode}</strong>. Complete your campus details or click <strong>Purchase +2 Contests</strong> to add contest quota.
                    </p>
                  </div>
                </div>

                {setupMsg && (
                  <div
                    className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                      setupMsg.type === "ok"
                        ? "bg-emerald-500/10 border border-emerald-500/30 text-emerald-400"
                        : "bg-rose-500/10 border border-rose-500/30 text-rose-400"
                    }`}
                  >
                    {setupMsg.type === "ok" ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                    )}
                    <span>{setupMsg.text}</span>
                  </div>
                )}

                <form onSubmit={handleSaveDetailsAndPurchasePlan} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">
                        College Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={setupFullName}
                        onChange={(e) => setSetupFullName(e.target.value)}
                        placeholder="e.g. Indian Institute of Technology Delhi"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">
                        Campus Address *
                      </label>
                      <input
                        type="text"
                        required
                        value={setupAddress}
                        onChange={(e) => setSetupAddress(e.target.value)}
                        placeholder="e.g. Hauz Khas, Main Campus"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">
                        City
                      </label>
                      <input
                        type="text"
                        value={setupCity}
                        onChange={(e) => setSetupCity(e.target.value)}
                        placeholder="e.g. New Delhi"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">
                        No. of Students (Optional)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100000}
                        value={setupExpectedStudents}
                        onChange={(e) => setSetupExpectedStudents(parseInt(e.target.value) || 100)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                      />
                    </div>
                  </div>

                  {/* Input to enter the exact number of contests to purchase */}
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <label className="block text-xs font-extrabold text-amber-300">
                        How many contests do you want to purchase? *
                      </label>
                      <p className="text-[11px] text-slate-400">
                        Enter the exact number of contests you need for your college. You can purchase only the contests you require without a fixed recurring plan.
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={200}
                        required
                        value={topUpCount}
                        onChange={(e) => setTopUpCount(Math.max(1, parseInt(e.target.value) || 1))}
                        className="w-24 px-3.5 py-2 rounded-xl bg-background border border-amber-500/40 text-foreground font-extrabold text-sm text-center focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <button
                        type="button"
                        disabled={savingSetup}
                        onClick={() => handleTopUpContests(Math.max(1, Number(topUpCount) || 1))}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs transition shadow-md disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" />
                        <span>
                          Purchase +{Math.max(1, Number(topUpCount) || 1)} Contest
                          {Math.max(1, Number(topUpCount) || 1) === 1 ? "" : "s"}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-surface-border">
                    <button
                      type="submit"
                      disabled={savingSetup}
                      className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white text-xs font-bold transition shadow-lg shadow-brand-600/20"
                    >
                      {savingSetup
                        ? "Saving..."
                        : `Save College Details & Purchase +${Math.max(1, Number(topUpCount) || 1)} Contest${Math.max(1, Number(topUpCount) || 1) === 1 ? "" : "s"}`}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </>
        ) : !loading && user ? (
          <div className="mb-8 p-6 sm:p-8 rounded-3xl bg-surface border-2 border-brand-500/40 shadow-xl">
            <div className="flex items-center gap-2 text-brand-400 text-xs font-bold mb-1">
              <Building2 className="h-4 w-4" />
              <span>Step 1: Register Your College / University</span>
            </div>
            <h2 className="text-xl font-extrabold text-foreground">
              Register Your Institution to Receive a Unique College ID
            </h2>
            <p className="text-xs text-slate-400 mt-1 mb-5">
              Enter your college name, official email ID, and expected number of students. You can modify or add more campus details anytime from your Profile.
            </p>

            {regError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-400 text-xs flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{regError}</span>
              </div>
            )}

            <form onSubmit={handleQuickRegisterCollege} className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-300 mb-1">College Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. IIT Delhi"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Official College Email ID *</label>
                <input
                  type="email"
                  required
                  placeholder="e.g. exams@iitd.ac.in"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">No. of Expected Students *</label>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  required
                  value={regExpected}
                  onChange={(e) => setRegExpected(parseInt(e.target.value) || 100)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Department</label>
                <input
                  type="text"
                  placeholder="e.g. Dept. of CSE"
                  value={regDept}
                  onChange={(e) => setRegDept(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-300 mb-1">City</label>
                <input
                  type="text"
                  placeholder="e.g. New Delhi"
                  value={regCity}
                  onChange={(e) => setRegCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={registeringCollege}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold transition shadow-lg shadow-brand-600/25 disabled:opacity-50"
                >
                  {registeringCollege ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  <span>Register College &amp; Get ID</span>
                </button>
              </div>
            </form>
          </div>
        ) : null}

        {/* Stats Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-10">
          <div className="p-6 rounded-2xl bg-surface border border-surface-border">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Total Exams Scheduled</span>
              <Trophy className="h-4 w-4 text-brand-400" />
            </div>
            <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-foreground">{totalExams}</div>
            <span className="text-[11px] text-slate-500">Across department sessions</span>
          </div>

          <div className="p-6 rounded-2xl bg-surface border border-surface-border">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Active Sessions</span>
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            </div>
            <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-emerald-400">{activeExams}</div>
            <span className="text-[11px] text-slate-500">Live test-taking windows</span>
          </div>

          <div className="p-6 rounded-2xl bg-surface border border-surface-border">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Total Candidates Evaluated</span>
              <Users className="h-4 w-4 text-purple-400" />
            </div>
            <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-foreground">
              {totalUniqueCandidatesEvaluated}
            </div>
            <span className="text-[11px] text-slate-500">Unique students evaluated across contests</span>
          </div>
        </div>

        {/* Contests Table */}
        <div className="rounded-2xl bg-surface border border-surface-border overflow-hidden shadow-sm">
          <div className="p-5 border-b border-surface-border flex items-center justify-between">
            <h3 className="text-base font-bold text-foreground">Examination Schedule & Roster</h3>
            <span className="text-xs text-slate-400">{contests.length} examinations</span>
          </div>

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center">
              <Loader2 className="h-8 w-8 text-brand-500 animate-spin mb-3" />
              <p className="text-xs text-slate-400">Loading examinations...</p>
            </div>
          ) : contests.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-500">
              No examinations created yet. Click &ldquo;Create New Examination&rdquo; to launch your first exam.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-subtle text-slate-400 uppercase tracking-wider font-semibold border-b border-surface-border">
                  <tr>
                    <th className="px-6 py-3.5">Examination & College</th>
                    <th className="px-6 py-3.5">Access Code</th>
                    <th className="px-6 py-3.5">Window & Duration</th>
                    <th className="px-6 py-3.5">Challenges</th>
                    <th className="px-6 py-3.5">Enrolled</th>
                    <th className="px-6 py-3.5">Status</th>
                    <th className="px-6 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {contests.map((c) => {
                    const isCopied = copiedCode === c.accessCode;
                    const isBeforeStartTime = new Date(c.startTime).getTime() > Date.now();
                    return (
                      <tr key={c.id} className="hover:bg-surface-subtle/50 transition">
                        {/* Title & College (Clickable Contest Name to open Contest Details) */}
                        <td className="px-6 py-4">
                          <button
                            type="button"
                            onClick={() => openContestDetails(c)}
                            className="font-bold text-foreground hover:text-brand-400 text-sm text-left underline-offset-2 hover:underline transition flex items-center gap-1.5"
                            title="Click to view full contest details and reschedule/edit options"
                          >
                            <span>{c.title}</span>
                          </button>
                          <div className="flex items-center gap-1.5 text-slate-400 text-[11px] mt-0.5">
                            <Building2 className="h-3 w-3 text-brand-400" />
                            <span>{c.collegeName}</span>
                            <span>•</span>
                            <span className="font-mono text-slate-500">/{c.slug}</span>
                          </div>
                        </td>

                        {/* Access Code */}
                        <td className="px-6 py-4">
                          <button
                            onClick={() => copyToClipboard(c.accessCode || "")}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background border border-surface-border font-mono font-bold text-foreground hover:border-brand-500 transition"
                            title="Click to copy access code"
                          >
                            <span>{c.accessCode}</span>
                            {isCopied ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3 text-slate-400" />
                            )}
                          </button>
                        </td>

                        {/* Window */}
                        <td className="px-6 py-4 text-slate-300">
                          <div>{c.durationMinutes} minutes</div>
                          <div className="text-[11px] text-slate-500">
                            {new Date(c.startTime).toLocaleString([], {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </div>
                        </td>

                        {/* Challenges */}
                        <td className="px-6 py-4 font-semibold text-foreground">
                          {c.totalProblems} problems
                        </td>

                        {/* Enrolled */}
                        <td className="px-6 py-4">
                          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                            <Users className="h-3.5 w-3.5 text-slate-400" />
                            <span>{c.totalParticipants}</span>
                          </span>
                        </td>

                        {/* Status */}
                        <td className="px-6 py-4">
                          {c.status === "ACTIVE" && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              ACTIVE
                            </span>
                          )}
                          {c.status === "UPCOMING" && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-400 border border-blue-500/30">
                              UPCOMING
                            </span>
                          )}
                          {c.status === "CONCLUDED" && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-500/15 text-slate-400 border border-slate-500/30">
                              CONCLUDED
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="px-6 py-4 text-right space-x-2">
                          {isBeforeStartTime && (
                            <button
                              type="button"
                              onClick={() => openEditOrRescheduleContest(c)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-bold transition"
                              title="Reschedule or Edit Examination (available before start time)"
                            >
                              <Edit3 className="h-3.5 w-3.5 text-amber-400" />
                              <span>Edit / Reschedule</span>
                            </button>
                          )}

                          <button
                            onClick={() => openMonitor(c)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-border text-foreground font-semibold transition"
                          >
                            <Eye className="h-3.5 w-3.5 text-brand-400" />
                            <span>Monitor</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => downloadGradebookCsv(c.slug).catch((e) => console.error(e))}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-border text-foreground font-semibold transition"
                          >
                            <Download className="h-3.5 w-3.5 text-emerald-400" />
                            <span>CSV</span>
                          </button>

                          <Link
                            href={`/contests/${c.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center p-1.5 rounded-lg text-slate-400 hover:text-foreground transition"
                            title="Open Student Waiting Room"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Live Proctoring Monitor Drawer */}
        {selectedContestForMonitor && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Live proctoring monitor for ${selectedContestForMonitor.title}`}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex justify-end animate-in fade-in"
          >
            <div className="w-full max-w-2xl bg-surface border-l border-surface-border h-full flex flex-col shadow-2xl">
              {/* Drawer Header */}
              <div className="p-6 border-b border-surface-border flex items-center justify-between shrink-0 gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-brand-400">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Live Proctoring Monitor</span>
                    <span className="text-[10px] font-normal text-slate-400">
                      • Auto-updates every 10s{monitorLastUpdated ? ` (Last: ${monitorLastUpdated})` : ""}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-foreground mt-0.5">
                    {selectedContestForMonitor.title}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Max permitted tab switches: {selectedContestForMonitor.maxTabSwitches}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={monitorRefreshing || monitorLoading}
                    onClick={() => refreshMonitorData(selectedContestForMonitor.slug, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-subtle hover:bg-surface-border border border-surface-border text-foreground font-semibold text-xs transition disabled:opacity-50"
                    title="Refresh live monitor data now"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 text-brand-400 ${monitorRefreshing ? "animate-spin" : ""}`} />
                    <span>{monitorRefreshing ? "Refreshing..." : "Refresh"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadGradebookCsv(selectedContestForMonitor.slug).catch((e) => console.error(e))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold text-xs transition"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export Gradebook CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedContestForMonitor(null)}
                    aria-label="Close proctoring monitor"
                    className="p-1.5 rounded-xl text-slate-400 hover:text-foreground hover:bg-surface-subtle"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Tabs */}
              <div className="flex items-center gap-4 px-6 border-b border-surface-border bg-surface-subtle text-xs font-semibold">
                <button
                  onClick={() => setMonitorTab("PARTICIPANTS")}
                  className={`py-3 border-b-2 transition ${
                    monitorTab === "PARTICIPANTS"
                      ? "border-brand-500 text-foreground"
                      : "border-transparent text-slate-400"
                  }`}
                >
                  Candidate Proctoring Feed ({monitorParticipants.length})
                </button>
                <button
                  onClick={() => setMonitorTab("SUBMISSIONS")}
                  className={`py-3 border-b-2 transition ${
                    monitorTab === "SUBMISSIONS"
                      ? "border-brand-500 text-foreground"
                      : "border-transparent text-slate-400"
                  }`}
                >
                  Live Submissions Log ({monitorSubmissions.length})
                </button>
              </div>

              {/* Drawer Content */}
              <div className="flex-1 overflow-y-auto p-6">
                {monitorLoading ? (
                  <div className="py-16 flex flex-col items-center justify-center">
                    <Loader2 className="h-8 w-8 text-brand-500 animate-spin mb-3" />
                    <p className="text-xs text-slate-400">Streaming proctoring data...</p>
                  </div>
                ) : monitorTab === "PARTICIPANTS" ? (
                  <div className="space-y-3">
                    {monitorParticipants.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-8">
                        No students have entered this examination room yet.
                      </p>
                    ) : (
                      monitorParticipants.map((p, idx) => {
                        const hasViolation = p.tabSwitchCount > selectedContestForMonitor.maxTabSwitches;
                        return (
                          <div
                            key={p.id}
                            className={`p-4 rounded-xl border transition ${
                              hasViolation
                                ? "bg-rose-500/10 border-rose-500/30"
                                : "bg-background border-surface-border"
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-foreground text-xs">
                                  #{idx + 1} {p.studentName}
                                </span>
                                <span className="text-[11px] text-slate-500 font-mono">
                                  ({p.studentEmail})
                                </span>
                              </div>

                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  hasViolation || p.status === "FLAGGED_VIOLATION"
                                    ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                                    : p.status === "SUBMITTED"
                                    ? "bg-blue-500/15 text-blue-400"
                                    : "bg-emerald-500/15 text-emerald-400"
                                }`}
                              >
                                {p.status}
                              </span>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-xs text-slate-400 pt-2 border-t border-surface-border/50">
                              <div>
                                <span className="text-[10px] text-slate-500 block">Score:</span>
                                <strong className="text-emerald-400 font-bold text-sm">
                                  {p.totalScore} pts
                                </strong>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-500 block">Tab Violations:</span>
                                <strong
                                  className={`text-sm ${
                                    hasViolation ? "text-rose-400 font-extrabold" : "text-foreground font-bold"
                                  }`}
                                >
                                  {p.tabSwitchCount} / {selectedContestForMonitor.maxTabSwitches}
                                </strong>
                              </div>
                              <div>
                                <span className="text-[10px] text-slate-500 block">Time Left:</span>
                                <span className="font-mono text-foreground">
                                  {Math.floor(p.timeRemainingSeconds / 60)}m {p.timeRemainingSeconds % 60}s
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {monitorSubmissions.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-8">
                        No submissions recorded yet.
                      </p>
                    ) : (
                      monitorSubmissions.map((s) => (
                        <div
                          key={s.id}
                          className="p-3.5 rounded-xl bg-background border border-surface-border text-xs flex items-center justify-between"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-foreground">{s.studentName}</span>
                              <span className="text-slate-500">•</span>
                              <span className="text-slate-300 font-semibold">{s.problemTitle}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {s.language} • {s.runtimeMs}ms • {new Date(s.createdAt).toLocaleTimeString()}
                            </div>
                          </div>

                          <div className="text-right">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                s.verdict === "ACCEPTED"
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : "bg-rose-500/15 text-rose-400"
                              }`}
                            >
                              {s.verdict}
                            </span>
                            <div className="text-[11px] font-semibold text-emerald-400 mt-0.5">
                              +{s.scoreAwarded} pts
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Modal: Contest Details View (Opened when Admin clicks on the name of a contest) */}
        {selectedContestForDetail && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
            <div className="max-w-2xl w-full bg-surface border border-surface-border rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col max-h-[90vh]">
              {/* Header */}
              <div className="flex items-start justify-between border-b border-surface-border pb-4 mb-5 shrink-0 gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-400">
                      <Trophy className="h-3.5 w-3.5" />
                      <span>Examination Details</span>
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        selectedContestForDetail.status === "ACTIVE"
                          ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                          : selectedContestForDetail.status === "UPCOMING"
                          ? "bg-blue-500/15 text-blue-400 border-blue-500/30"
                          : "bg-slate-500/15 text-slate-300 border-slate-500/30"
                      }`}
                    >
                      {selectedContestForDetail.status}
                    </span>
                  </div>
                  <h3 className="text-xl font-extrabold text-foreground">
                    {selectedContestForDetail.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {selectedContestForDetail.collegeName} •{" "}
                    <span className="font-mono text-slate-500">/{selectedContestForDetail.slug}</span>
                  </p>
                </div>

                <button
                  onClick={() => setSelectedContestForDetail(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-foreground hover:bg-surface-subtle transition"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto space-y-5 pr-1 text-xs">
                {/* Key Schedule & Access Info Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="p-4 rounded-2xl bg-background border border-surface-border space-y-1">
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-brand-400" />
                      <span>Student Access Code</span>
                    </span>
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="font-mono text-base font-extrabold text-emerald-400 tracking-wider">
                        {selectedContestForDetail.accessCode || "—"}
                      </span>
                      {selectedContestForDetail.accessCode && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(selectedContestForDetail.accessCode || "")}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-subtle border border-surface-border text-[11px] font-semibold text-foreground transition"
                        >
                          {copiedCode === selectedContestForDetail.accessCode ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3 text-brand-400" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-background border border-surface-border space-y-1">
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-amber-400" />
                      <span>Duration &amp; Anti-Cheat Proctoring</span>
                    </span>
                    <div className="text-sm font-extrabold text-foreground pt-0.5">
                      {selectedContestForDetail.durationMinutes} Minutes
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Max Tab Switches Allowed:{" "}
                      <strong className="text-foreground">
                        {selectedContestForDetail.maxTabSwitches ?? 3}
                      </strong>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-background border border-surface-border space-y-1">
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-blue-400" />
                      <span>Scheduled Start Time</span>
                    </span>
                    <div className="text-sm font-bold text-foreground pt-0.5">
                      {new Date(selectedContestForDetail.startTime).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-background border border-surface-border space-y-1">
                    <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-purple-400" />
                      <span>Scheduled End Time</span>
                    </span>
                    <div className="text-sm font-bold text-foreground pt-0.5">
                      {new Date(selectedContestForDetail.endTime).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </div>
                  </div>
                </div>

                {/* Assigned Challenges List */}
                <div className="rounded-2xl bg-background border border-surface-border p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground flex items-center gap-1.5">
                      <FileCode2 className="h-4 w-4 text-brand-400" />
                      <span>
                        Assigned Examination Problems ({detailProblems.length || selectedContestForDetail.totalProblems})
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {selectedContestForDetail.totalParticipants} Enrolled Students
                    </span>
                  </div>

                  {detailLoading ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
                      <span>Loading assigned problems...</span>
                    </div>
                  ) : detailProblems.length === 0 ? (
                    <div className="py-4 text-center text-slate-500">
                      {selectedContestForDetail.totalProblems} challenge(s) configured for this examination.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {detailProblems.map((prob, idx) => (
                        <div
                          key={prob.id || idx}
                          className="p-3 rounded-xl bg-surface border border-surface-border flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="h-6 w-6 rounded-lg bg-brand-500/15 border border-brand-500/30 text-brand-400 font-extrabold flex items-center justify-center shrink-0">
                              {String.fromCharCode(65 + idx)}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-foreground truncate">{prob.title}</div>
                              <div className="text-[10px] font-mono text-slate-400">{prob.difficulty}</div>
                            </div>
                          </div>
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 font-extrabold shrink-0">
                            {prob.points} pts
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer: Edit / Reschedule button shown ONLY before the start time of the examination */}
              <div className="border-t border-surface-border pt-4 mt-5 flex flex-wrap items-center justify-between gap-3 shrink-0">
                {new Date(selectedContestForDetail.startTime).getTime() > Date.now() ? (
                  <button
                    type="button"
                    onClick={() => openEditOrRescheduleContest(selectedContestForDetail)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold transition shadow-lg shadow-amber-500/20"
                  >
                    <Edit3 className="h-4 w-4" />
                    <span>Reschedule / Edit Examination</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    Editing &amp; rescheduling are locked once the examination start time has passed.
                  </span>
                )}

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      const c = selectedContestForDetail;
                      setSelectedContestForDetail(null);
                      openMonitor(c);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-surface-subtle hover:bg-surface-border border border-surface-border text-xs font-bold text-foreground transition"
                  >
                    <Eye className="h-3.5 w-3.5 text-brand-400" />
                    <span>Open Proctoring Monitor</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedContestForDetail(null)}
                    className="px-4 py-2 rounded-xl bg-surface-subtle hover:bg-surface-border text-xs font-semibold text-slate-300 transition"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Create or Reschedule/Edit Examination Wizard */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="max-w-2xl w-full bg-surface border border-surface-border rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col max-h-[90vh]">
              {/* Wizard Header */}
              <div className="flex items-center justify-between border-b border-surface-border pb-4 mb-6 shrink-0">
                <div>
                  <h3 className="text-lg font-bold text-foreground">
                    {editingContestSlug ? "Reschedule / Edit Examination" : "Create New Examination"}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Step {wizardStep} of 3{editingContestSlug ? ` • Editing /${editingContestSlug}` : ""}
                  </p>
                </div>
                <button
                  onClick={() => {
                    setShowCreateModal(false);
                    setEditingContestSlug(null);
                  }}
                  className="p-1 rounded-lg text-slate-400 hover:text-foreground"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {createError && (
                <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center gap-2 shrink-0">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              {/* Wizard Steps */}
              <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                {wizardStep === 1 && (
                  <div className="space-y-4 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">
                        College / Department Name *
                      </label>
                      <input
                        type="text"
                        value={formCollege}
                        onChange={(e) => setFormCollege(e.target.value)}
                        placeholder="e.g. IIT Delhi - Dept. of Computer Science"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">
                        Examination Title *
                      </label>
                      <input
                        type="text"
                        value={formTitle}
                        onChange={(e) => {
                          setFormTitle(e.target.value);
                          if (!formSlug) {
                            setFormSlug(
                              e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, "-")
                                .replace(/(^-|-$)/g, "")
                            );
                          }
                        }}
                        placeholder="e.g. CS201 Data Structures Mid-Semester Examination"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block font-semibold text-slate-300 mb-1">
                          Unique URL Slug *
                        </label>
                        <input
                          type="text"
                          value={formSlug}
                          disabled={Boolean(editingContestSlug)}
                          onChange={(e) => setFormSlug(e.target.value)}
                          placeholder="e.g. iitd-cs201-midsem-2026"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-brand-500 disabled:opacity-60"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-300 mb-1">
                          Student Access Code *
                        </label>
                        <input
                          type="text"
                          value={formCode}
                          onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                          placeholder="e.g. IITD2026"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground font-mono uppercase font-bold focus:outline-none focus:ring-1 focus:ring-brand-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-300 mb-1">
                        Examination Duration (Minutes) *
                      </label>
                      <input
                        type="number"
                        min="15"
                        max="300"
                        value={formDuration}
                        onChange={(e) => setFormDuration(parseInt(e.target.value) || 90)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground focus:outline-none focus:ring-1 focus:ring-brand-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block font-semibold text-slate-300 mb-1">
                          Window Start Time
                        </label>
                        <input
                          type="datetime-local"
                          value={formStartTime}
                          onChange={(e) => setFormStartTime(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground focus:outline-none focus:ring-1 focus:ring-brand-500"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-300 mb-1">
                          Window End Time
                        </label>
                        <input
                          type="datetime-local"
                          value={formEndTime}
                          onChange={(e) => setFormEndTime(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-surface-border text-foreground focus:outline-none focus:ring-1 focus:ring-brand-500"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {wizardStep === 2 && (
                  <div className="space-y-4 text-xs">
                    {/* Question Selection Options: Total Questions Needed + Easy / Medium / Hard */}
                    <div className="p-4 rounded-2xl bg-background border border-brand-500/30 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-foreground">
                            Question Selection &amp; Difficulty Configuration
                          </div>
                          <p className="text-[11px] text-slate-400">
                            Set how many questions are needed and configure Easy, Medium, and Hard counts (or pick manually below).
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-brand-500/15 border border-brand-500/30 text-brand-300 font-extrabold text-[11px]">
                          Selected: {selectedProblems.length} / {targetQuestionCount} Questions
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                            Total Questions Needed
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={30}
                            value={targetQuestionCount}
                            onChange={(e) => {
                              const val = Math.max(1, parseInt(e.target.value) || 1);
                              setTargetQuestionCount(val);
                            }}
                            className="w-full px-3 py-1.5 rounded-xl bg-surface border border-surface-border text-foreground font-extrabold text-center"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-emerald-400 mb-1">
                            Easy Questions
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={20}
                            value={easyCountNeeded}
                            onChange={(e) => {
                              const val = Math.max(0, parseInt(e.target.value) || 0);
                              setEasyCountNeeded(val);
                              setTargetQuestionCount(Math.max(1, val + mediumCountNeeded + hardCountNeeded));
                            }}
                            className="w-full px-3 py-1.5 rounded-xl bg-surface border border-emerald-500/30 text-emerald-400 font-extrabold text-center"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-amber-400 mb-1">
                            Medium Questions
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={20}
                            value={mediumCountNeeded}
                            onChange={(e) => {
                              const val = Math.max(0, parseInt(e.target.value) || 0);
                              setMediumCountNeeded(val);
                              setTargetQuestionCount(Math.max(1, easyCountNeeded + val + hardCountNeeded));
                            }}
                            className="w-full px-3 py-1.5 rounded-xl bg-surface border border-amber-500/30 text-amber-400 font-extrabold text-center"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-rose-400 mb-1">
                            Hard Questions
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={20}
                            value={hardCountNeeded}
                            onChange={(e) => {
                              const val = Math.max(0, parseInt(e.target.value) || 0);
                              setHardCountNeeded(val);
                              setTargetQuestionCount(Math.max(1, easyCountNeeded + mediumCountNeeded + val));
                            }}
                            className="w-full px-3 py-1.5 rounded-xl bg-surface border border-rose-500/30 text-rose-400 font-extrabold text-center"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-surface-border">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <span>Current Mix:</span>
                          <span className="text-emerald-400 font-bold">
                            Easy: {selectedProblems.filter((p) => p.difficulty === "EASY").length}
                          </span>
                          <span>•</span>
                          <span className="text-amber-400 font-bold">
                            Medium: {selectedProblems.filter((p) => p.difficulty === "MEDIUM").length}
                          </span>
                          <span>•</span>
                          <span className="text-rose-400 font-bold">
                            Hard: {selectedProblems.filter((p) => p.difficulty === "HARD").length}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          {selectedProblems.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedProblems([])}
                              className="px-2.5 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle border border-surface-border text-slate-400 hover:text-foreground font-semibold text-[11px] transition"
                            >
                              Clear Selected
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleAutoSelectQuestions}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold text-[11px] transition shadow-sm"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>
                              Auto-Select ({easyCountNeeded} Easy, {mediumCountNeeded} Medium, {hardCountNeeded} Hard)
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Selected Problems List */}
                    {selectedProblems.length > 0 && (
                      <div className="space-y-2 p-3 rounded-2xl bg-background border border-surface-border">
                        <div className="font-semibold text-foreground">
                          Chosen Challenges ({selectedProblems.length} of {targetQuestionCount} needed):
                        </div>
                        {selectedProblems.map((p, idx) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between p-2 rounded-xl bg-surface border border-surface-border"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-400">
                                {String.fromCharCode(65 + idx)}.
                              </span>
                              <span className="font-semibold text-foreground">{p.title}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  p.difficulty === "EASY"
                                    ? "bg-emerald-500/10 text-emerald-400"
                                    : p.difficulty === "MEDIUM"
                                    ? "bg-amber-500/10 text-amber-400"
                                    : "bg-rose-500/10 text-rose-400"
                                }`}
                              >
                                {p.difficulty}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="10"
                                max="1000"
                                value={p.points}
                                onChange={(e) => handlePointChange(p.id, parseInt(e.target.value) || 100)}
                                className="w-16 px-2 py-1 rounded bg-background border border-surface-border text-center font-bold text-foreground"
                              />
                              <span className="text-slate-500 text-[11px]">pts</span>
                              <button
                                onClick={() => handleRemoveProblem(p.id)}
                                className="text-rose-400 hover:text-rose-300 p-1"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Problem Catalog Picker with Difficulty Filter Tabs */}
                    <div className="space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-1 p-1 rounded-xl bg-background border border-surface-border w-fit">
                          {(["ALL", "EASY", "MEDIUM", "HARD"] as const).map((diff) => (
                            <button
                              key={diff}
                              type="button"
                              onClick={() => setProblemDifficultyFilter(diff)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                                problemDifficultyFilter === diff
                                  ? diff === "EASY"
                                    ? "bg-emerald-600 text-white"
                                    : diff === "MEDIUM"
                                    ? "bg-amber-500 text-slate-950"
                                    : diff === "HARD"
                                    ? "bg-rose-600 text-white"
                                    : "bg-brand-600 text-white"
                                  : "text-slate-400 hover:text-foreground"
                              }`}
                            >
                              {diff === "ALL" ? "All Difficulties" : diff}
                            </button>
                          ))}
                        </div>

                        <div className="relative flex-1">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                          <input
                            type="text"
                            placeholder="Search available catalog problems..."
                            value={problemSearch}
                            onChange={(e) => setProblemSearch(e.target.value)}
                            className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-background border border-surface-border text-foreground"
                          />
                        </div>
                      </div>

                      <div className="max-h-52 overflow-y-auto space-y-1 divide-y divide-surface-border rounded-xl border border-surface-border bg-background p-2">
                        {catalogProblems
                          .filter((p) => {
                            if (problemDifficultyFilter !== "ALL" && p.difficulty !== problemDifficultyFilter) {
                              return false;
                            }
                            return p.title.toLowerCase().includes(problemSearch.toLowerCase());
                          })
                          .map((p) => {
                            const isAdded = selectedProblems.some((x) => x.id === p.id);
                            return (
                              <div
                                key={p.id}
                                className="pt-1.5 pb-1.5 flex items-center justify-between text-xs hover:bg-surface-subtle px-2 rounded"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-foreground">{p.title}</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                                      p.difficulty === "EASY"
                                        ? "bg-emerald-500/10 text-emerald-400"
                                        : p.difficulty === "MEDIUM"
                                        ? "bg-amber-500/10 text-amber-400"
                                        : "bg-rose-500/10 text-rose-400"
                                    }`}
                                  >
                                    {p.difficulty}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={isAdded}
                                  onClick={() => handleAddProblem(p)}
                                  className="px-2.5 py-1 rounded-lg bg-surface border border-surface-border font-semibold text-brand-400 hover:text-white hover:bg-brand-600 disabled:opacity-40 transition"
                                >
                                  {isAdded ? "Added" : "+ Add"}
                                </button>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  </div>
                )}

                {wizardStep === 3 && (
                  <div className="space-y-4 text-xs">
                    <div className="p-4 rounded-2xl bg-background border border-surface-border space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-bold text-foreground">Anti-Cheat Tab Proctoring</div>
                          <p className="text-slate-400 text-[11px]">
                            Track candidate tab switches and window blur events in real-time.
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={formAllowTabSwitch}
                          onChange={(e) => setFormAllowTabSwitch(e.target.checked)}
                          className="h-4 w-4 rounded accent-brand-500"
                        />
                      </div>

                      {formAllowTabSwitch && (
                        <div>
                          <label className="block font-semibold text-slate-300 mb-1">
                            Maximum Permitted Tab Switches Before Flagging
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="10"
                            value={formMaxTabSwitches}
                            onChange={(e) => setFormMaxTabSwitches(parseInt(e.target.value) || 0)}
                            className="w-32 px-3 py-1.5 rounded-lg bg-surface border border-surface-border text-foreground font-bold"
                          />
                          <p className="text-[10px] text-slate-500 mt-1">
                            Exceeding this threshold marks the candidate as &ldquo;FLAGGED_VIOLATION&rdquo;.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Summary confirmation */}
                    <div className="p-4 rounded-2xl bg-brand-500/10 border border-brand-500/20 space-y-1.5 text-xs text-slate-300">
                      <div className="font-bold text-brand-300">Ready to Publish Examination</div>
                      <div>
                        Title: <strong className="text-foreground">{formTitle}</strong>
                      </div>
                      <div>
                        Access Code: <strong className="font-mono text-emerald-400">{formCode}</strong>
                      </div>
                      <div>
                        Problems: <strong className="text-foreground">{selectedProblems.length} challenges</strong>
                      </div>
                      <div>
                        Duration: <strong className="text-foreground">{formDuration} minutes</strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Wizard Footer Navigation */}
              <div className="border-t border-surface-border pt-4 mt-6 flex items-center justify-between shrink-0">
                {wizardStep > 1 ? (
                  <button
                    type="button"
                    onClick={() => setWizardStep((prev) => (prev - 1) as any)}
                    className="px-4 py-2 rounded-xl bg-surface-subtle text-foreground text-xs font-semibold hover:bg-surface-border transition"
                  >
                    Back
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  {editingContestSlug && wizardStep < 3 && (
                    <button
                      type="button"
                      disabled={creating}
                      onClick={handleCreateContest}
                      className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold transition shadow-sm disabled:opacity-50"
                    >
                      {creating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Check className="h-4 w-4" />
                      )}
                      <span>Save &amp; Reschedule Now</span>
                    </button>
                  )}

                  {wizardStep < 3 ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (wizardStep === 1 && (!formTitle || !formSlug || !formCode)) {
                          setCreateError("Please complete the required details.");
                          return;
                        }
                        if (wizardStep === 2 && selectedProblems.length === 0) {
                          setCreateError("Please pick at least 1 problem.");
                          return;
                        }
                        setCreateError(null);
                        setWizardStep((prev) => (prev + 1) as any);
                      }}
                      className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold transition shadow-sm"
                    >
                      <span>Next</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={creating}
                      onClick={handleCreateContest}
                      className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold transition shadow-lg shadow-brand-600/25 disabled:opacity-50"
                    >
                      {creating ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>{editingContestSlug ? "Saving Changes..." : "Publishing Examination..."}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          <span>{editingContestSlug ? "Save & Reschedule Examination" : "Publish & Launch Exam"}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
