"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { getCollegeSuggestions } from "@/lib/contest-api";
import { getApiBaseUrl } from "@/lib/api-client";
import { sanitizeRedirectPath } from "@/lib/security";
import { CollegeSuggestionDto } from "@/types/contest";
import { AppShell } from "@/components/layout/AppShell";
import {
  Code2,
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  GraduationCap,
  Building2,
  KeyRound,
  Check,
  User,
  Mail,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const explicitRedirect = sanitizeRedirectPath(
    searchParams?.get("redirect") || searchParams?.get("returnTo")
  );
  const roleParam = searchParams?.get("role");
  const initialAccountType: "USER" | "COLLEGE_STUDENT" | "COLLEGE_ADMIN" =
    roleParam === "admin"
      ? "COLLEGE_ADMIN"
      : roleParam === "student"
      ? "COLLEGE_STUDENT"
      : "USER";

  const { register, sendOtp, loginWithGoogle } = useAuth();

  const [accountType, setAccountType] = useState<"USER" | "COLLEGE_STUDENT" | "COLLEGE_ADMIN">(
    initialAccountType
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // "Want to create contest?" (COLLEGE_ADMIN) fields
  const [collegeName, setCollegeName] = useState("");

  // "Are you a student?" (COLLEGE_STUDENT) mandatory fields
  const currentYear = new Date().getFullYear();
  const [studentCollegeName, setStudentCollegeName] = useState("");
  const [showStudentCollegeDropdown, setShowStudentCollegeDropdown] = useState(false);
  const [studentCollegeCode, setStudentCollegeCode] = useState("");
  const [studentRollNumber, setStudentRollNumber] = useState("");
  const [tenureStartYear, setTenureStartYear] = useState<number>(currentYear - 2);
  const [tenureEndYear, setTenureEndYear] = useState<number>(currentYear + 2);
  const [collegeSuggestions, setCollegeSuggestions] = useState<CollegeSuggestionDto[]>([]);

  // 2-step Email OTP Verification state
  const [step, setStep] = useState<"FORM" | "OTP">("FORM");
  const [otpCode, setOtpCode] = useState("");
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [devOtpPreview, setDevOtpPreview] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    fetch(`${getApiBaseUrl()}/api/v1/health`, { method: "GET", cache: "no-store" }).catch(() => {});
    getCollegeSuggestions()
      .then(setCollegeSuggestions)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const filteredStudentCollegeSuggestions = collegeSuggestions.filter((c) => {
    const q = studentCollegeName.toLowerCase().trim();
    if (q.length < 3) return false;
    return c.name.toLowerCase().includes(q);
  });

  const matchedCollegeByCode = collegeSuggestions.find(
    (c) => c.collegeCode.toUpperCase() === studentCollegeCode.trim().toUpperCase()
  );

  const validateDetailsBeforeOtp = (): boolean => {
    if (!name.trim() || name.trim().length < 2) {
      setError("Please enter your full name (at least 2 characters).");
      return false;
    }
    if (!email.trim() || !email.includes("@")) {
      setError("Please enter a valid email address.");
      return false;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters long.");
      return false;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match. Please verify.");
      return false;
    }
    if (accountType === "COLLEGE_ADMIN") {
      if (!collegeName.trim()) {
        setError("College Name is mandatory to register and create contests.");
        return false;
      }
    } else if (accountType === "COLLEGE_STUDENT") {
      if (!studentCollegeCode.trim()) {
        setError("College Unique ID is mandatory to register as a student of that college.");
        return false;
      }
      if (!studentRollNumber.trim()) {
        setError("Roll No. / Student ID is mandatory for student registration.");
        return false;
      }
      if (!tenureStartYear || !tenureEndYear || tenureEndYear < tenureStartYear) {
        setError("Graduation / Passing Year must be greater than or equal to Admission Year.");
        return false;
      }
    }
    return true;
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    if (!validateDetailsBeforeOtp()) return;

    setLoading(true);
    try {
      const res = await sendOtp(email.trim(), "REGISTER");
      setStep("OTP");
      setOtpNotice(res.notice);
      setDevOtpPreview(res.devOtp || null);
      setResendCooldown(30);
    } catch (err: any) {
      setError(err?.message || "Failed to send verification OTP. Please check your email.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpAndRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanOtp = otpCode.replace(/\D/g, "");
    if (cleanOtp.length !== 6) {
      setError("Please enter the complete 6-digit verification OTP sent to your email.");
      return;
    }

    setLoading(true);
    try {
      const registeredUser = await register({
        name: name.trim(),
        email: email.trim(),
        password,
        otp: cleanOtp,
        accountType,
        ...(accountType === "COLLEGE_ADMIN"
          ? {
              collegeName: collegeName.trim(),
              officialCollegeEmail: email.trim(),
            }
          : accountType === "COLLEGE_STUDENT"
          ? {
              collegeCode: studentCollegeCode.trim().toUpperCase(),
              collegeName: studentCollegeName.trim() || matchedCollegeByCode?.name || undefined,
              rollNumber: studentRollNumber.trim(),
              tenureStartYear: Number(tenureStartYear),
              tenureEndYear: Number(tenureEndYear),
            }
          : {}),
      });

      if (
        registeredUser.isPowerUser ||
        registeredUser.role === "POWER_USER" ||
        registeredUser.email?.toLowerCase() === "hrishu22@gmail.com"
      ) {
        router.push("/power-admin");
      } else if (explicitRedirect) {
        router.push(explicitRedirect);
      } else if (accountType === "COLLEGE_ADMIN" || registeredUser.role === "COLLEGE_ADMIN") {
        router.push("/admin/contests?onboarding=1");
      } else if (accountType === "COLLEGE_STUDENT" || registeredUser.role === "COLLEGE_STUDENT") {
        router.push("/contests");
      } else {
        router.push("/dashboard");
      }
    } catch (err: any) {
      setError(
        err?.message || "OTP verification failed. Account was not created — please check the 6-digit OTP."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignUp = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      await loginWithGoogle(explicitRedirect || undefined);
    } catch (err: any) {
      setError(err?.message || "Unable to start Google Sign-In. Please try again.");
      setGoogleLoading(false);
    }
  };

  return (
    <div className="max-w-lg w-full space-y-6 p-8 rounded-2xl bg-surface border border-surface-border shadow-2xl">
      <div className="text-center space-y-2">
        <div className="h-11 w-11 rounded-xl bg-brand-500/10 border border-brand-500/30 flex items-center justify-center text-brand-500 mx-auto">
          {step === "OTP" ? <ShieldCheck className="h-6 w-6 text-emerald-500" /> : <Code2 className="h-6 w-6" />}
        </div>
        <h2 className="text-2xl font-bold text-foreground tracking-tight">
          {step === "OTP"
            ? "Verify Your Email OTP"
            : accountType === "COLLEGE_ADMIN"
            ? "Register College to Create Contests"
            : accountType === "COLLEGE_STUDENT"
            ? "Student Registration"
            : "Create your Katasphere Account"}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          {step === "OTP"
            ? `We sent a 6-digit verification code to ${email}. Enter it below to complete your registration.`
            : accountType === "COLLEGE_ADMIN"
            ? "Register with your Name, College Name, and College Email to generate your Unique College ID."
            : accountType === "COLLEGE_STUDENT"
            ? "Register with your Name, Email, College Unique ID, Roll No., Tenure, and Password to attend college examinations."
            : "Practice algorithmic coding challenges and track your engineering progress."}
        </p>
      </div>

      {/* Step Indicator */}
      <div className="flex items-center justify-center gap-2 text-[11px] font-bold">
        <span
          className={`px-2.5 py-1 rounded-full border ${
            step === "FORM"
              ? "bg-brand-500/15 border-brand-500/40 text-brand-400"
              : "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
          }`}
        >
          1. Account Details
        </span>
        <span className="text-slate-500">&rarr;</span>
        <span
          className={`px-2.5 py-1 rounded-full border ${
            step === "OTP"
              ? "bg-brand-500/15 border-brand-500/40 text-brand-400"
              : "bg-surface-subtle border-surface-border text-slate-500"
          }`}
        >
          2. Email OTP Verification
        </span>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-start space-x-2.5 text-rose-500 text-xs">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {step === "FORM" ? (
        <>
          {/* Clear 3-Option Account Type Switcher */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAccountType("USER");
                }}
                className={`p-3 rounded-xl border text-left transition flex flex-col gap-1 ${
                  accountType === "USER"
                    ? "bg-emerald-500/15 border-emerald-500 text-foreground shadow-sm ring-1 ring-emerald-500/40"
                    : "bg-background hover:bg-surface-subtle border-surface-border text-slate-300"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <User
                    className={`h-4 w-4 shrink-0 ${
                      accountType === "USER" ? "text-emerald-400" : "text-slate-400"
                    }`}
                  />
                  <span className="text-xs font-bold text-foreground">Normal User</span>
                </div>
                <div
                  className={`text-[10px] font-semibold ${
                    accountType === "USER" ? "text-emerald-400" : "text-slate-400"
                  }`}
                >
                  {accountType === "USER" ? "✓ Selected" : "Practice & Interview Prep"}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAccountType("COLLEGE_STUDENT");
                }}
                className={`p-3 rounded-xl border text-left transition flex flex-col gap-1 ${
                  accountType === "COLLEGE_STUDENT"
                    ? "bg-brand-500/15 border-brand-500 text-foreground shadow-sm ring-1 ring-brand-500/40"
                    : "bg-background hover:bg-surface-subtle border-surface-border text-slate-300"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <GraduationCap
                    className={`h-4 w-4 shrink-0 ${
                      accountType === "COLLEGE_STUDENT" ? "text-brand-400" : "text-slate-400"
                    }`}
                  />
                  <span className="text-xs font-bold text-foreground">College Student</span>
                </div>
                <div
                  className={`text-[10px] font-semibold ${
                    accountType === "COLLEGE_STUDENT" ? "text-brand-400" : "text-slate-400"
                  }`}
                >
                  {accountType === "COLLEGE_STUDENT" ? "✓ Selected" : "Attend College Contests"}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAccountType("COLLEGE_ADMIN");
                }}
                className={`p-3 rounded-xl border text-left transition flex flex-col gap-1 ${
                  accountType === "COLLEGE_ADMIN"
                    ? "bg-purple-500/15 border-purple-500 text-foreground shadow-sm ring-1 ring-purple-500/40"
                    : "bg-background hover:bg-surface-subtle border-surface-border text-slate-300"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Building2
                    className={`h-4 w-4 shrink-0 ${
                      accountType === "COLLEGE_ADMIN" ? "text-purple-400" : "text-slate-400"
                    }`}
                  />
                  <span className="text-xs font-bold text-foreground">Register College</span>
                </div>
                <div
                  className={`text-[10px] font-semibold ${
                    accountType === "COLLEGE_ADMIN" ? "text-purple-400" : "text-slate-400"
                  }`}
                >
                  {accountType === "COLLEGE_ADMIN" ? "✓ Selected" : "Create Contests"}
                </div>
              </button>
            </div>

            {accountType !== "USER" && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAccountType("USER");
                }}
                className="w-full py-2 px-3 rounded-lg bg-surface-subtle hover:bg-surface-border border border-surface-border text-xs font-semibold text-foreground transition flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-emerald-400" />
                <span>Back to Normal User Registration Form</span>
              </button>
            )}
          </div>

          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  {accountType === "COLLEGE_ADMIN" ? "Your Name *" : "Full Name *"}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={accountType === "COLLEGE_ADMIN" ? "Prof. R. K. Sharma" : "Jane Doe"}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-subtle border border-surface-border text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  {accountType === "COLLEGE_ADMIN" ? "College Email ID *" : "Email ID *"}
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    accountType === "COLLEGE_ADMIN"
                      ? "admin@college.edu.in"
                      : accountType === "COLLEGE_STUDENT"
                      ? "student@college.edu.in"
                      : "you@example.com"
                  }
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-subtle border border-surface-border text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 transition"
                />
              </div>
            </div>

            {accountType === "COLLEGE_ADMIN" && (
              <div className="p-4 rounded-xl bg-purple-500/5 border border-purple-500/25 space-y-3">
                <div className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5" />
                  <span>Institution Registration (Generates Unique College ID)</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    College Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={collegeName}
                    onChange={(e) => setCollegeName(e.target.value)}
                    placeholder="e.g. IIT Delhi"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-background border border-surface-border text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Upon OTP verification & registration, we will generate your{" "}
                  <strong>Unique College ID</strong> on the Admin Portal.
                </p>
              </div>
            )}

            {accountType === "COLLEGE_STUDENT" && (
              <div className="p-4 rounded-xl bg-brand-500/5 border border-brand-500/25 space-y-3">
                <div className="text-xs font-bold text-brand-400 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <GraduationCap className="h-3.5 w-3.5" />
                    <span>Mandatory Student Details (College Unique ID, Roll No. &amp; Tenure)</span>
                  </span>
                  <Link href="/login" className="text-[11px] underline hover:text-brand-300">
                    Already registered? Log in
                  </Link>
                </div>

                <div className="relative">
                  <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                    College / School Name *{" "}
                    <span className="font-normal text-slate-400">
                      (Type at least 3 characters for suggestions)
                    </span>
                  </label>
                  <input
                    type="text"
                    value={studentCollegeName}
                    onFocus={() => setShowStudentCollegeDropdown(true)}
                    onBlur={() => setTimeout(() => setShowStudentCollegeDropdown(false), 180)}
                    onChange={(e) => {
                      setStudentCollegeName(e.target.value);
                      setShowStudentCollegeDropdown(true);
                    }}
                    placeholder="Type your school / college name..."
                    autoComplete="off"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-surface-border text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                  {showStudentCollegeDropdown &&
                    studentCollegeName.trim().length >= 3 &&
                    filteredStudentCollegeSuggestions.length > 0 && (
                      <div className="absolute z-30 left-0 right-0 mt-1 max-h-44 overflow-y-auto rounded-xl bg-surface border border-surface-border shadow-2xl divide-y divide-surface-border">
                        {filteredStudentCollegeSuggestions.slice(0, 8).map((col) => (
                          <button
                            key={col.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setStudentCollegeName(col.name);
                              setShowStudentCollegeDropdown(false);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-surface-subtle transition flex items-center text-xs"
                          >
                            <span className="font-semibold text-foreground truncate">
                              {col.name}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                      College Unique ID *
                    </label>
                    <div className="relative">
                      <KeyRound className="h-3.5 w-3.5 text-brand-400 absolute left-3 top-2.5 pointer-events-none" />
                      <input
                        type="text"
                        required
                        value={studentCollegeCode}
                        onChange={(e) => {
                          const code = e.target.value.toUpperCase();
                          setStudentCollegeCode(code);
                          const found = collegeSuggestions.find(
                            (c) => c.collegeCode.toUpperCase() === code.trim()
                          );
                          if (found && !studentCollegeName.trim()) {
                            setStudentCollegeName(found.name);
                          }
                        }}
                        placeholder="e.g. KS-57BMQ9"
                        autoComplete="off"
                        className="w-full pl-8 pr-3 py-2 rounded-lg bg-background border border-surface-border text-foreground font-mono uppercase text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>
                    {matchedCollegeByCode && (
                      <div className="mt-1 flex items-center gap-1 text-[10px] text-emerald-400 font-semibold">
                        <Check className="h-3 w-3 shrink-0" />
                        <span className="truncate">Verified: {matchedCollegeByCode.name}</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                      Roll No. / Student ID *
                    </label>
                    <input
                      type="text"
                      required
                      value={studentRollNumber}
                      onChange={(e) => setStudentRollNumber(e.target.value)}
                      placeholder="e.g. 23B030014"
                      className="w-full px-3 py-2 rounded-lg bg-background border border-surface-border text-foreground font-mono text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                      Tenure Admission Year *
                    </label>
                    <input
                      type="number"
                      required
                      min={2000}
                      max={2040}
                      value={tenureStartYear}
                      onChange={(e) =>
                        setTenureStartYear(parseInt(e.target.value) || currentYear - 2)
                      }
                      className="w-full px-3 py-2 rounded-lg bg-background border border-surface-border text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-300 mb-1">
                      Tenure Passing / Grad Year *
                    </label>
                    <input
                      type="number"
                      required
                      min={2000}
                      max={2045}
                      value={tenureEndYear}
                      onChange={(e) =>
                        setTenureEndYear(parseInt(e.target.value) || currentYear + 2)
                      }
                      className="w-full px-3 py-2 rounded-lg bg-background border border-surface-border text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  Password *
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-surface-subtle border border-surface-border text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 transition pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  Confirm Password *
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-surface-subtle border border-surface-border text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-semibold shadow-md shadow-brand-500/20 text-sm transition flex items-center justify-center space-x-2 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Sending Verification OTP...</span>
                </>
              ) : (
                <>
                  <Mail className="h-4 w-4" />
                  <span>Send Verification OTP</span>
                </>
              )}
            </button>
          </form>

          {accountType === "USER" && (
            <>
              <div className="relative my-3">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-surface-border" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-surface px-2 text-slate-400">Or continue with</span>
                </div>
              </div>

              <button
                type="button"
                disabled={googleLoading || loading}
                onClick={handleGoogleSignUp}
                className="w-full py-2.5 px-4 rounded-lg bg-surface-subtle border border-surface-border hover:border-slate-500 text-foreground font-medium text-sm transition flex items-center justify-center space-x-2.5 disabled:opacity-50"
              >
                {googleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.14z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.24v3.15C3.26 21.36 7.33 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.24C.45 8.15 0 9.99 0 12s.45 3.85 1.24 5.42l4.04-3.15z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.24 6.58l4.04 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                    />
                  </svg>
                )}
                <span>{googleLoading ? "Redirecting to Google..." : "Continue with Google"}</span>
              </button>
            </>
          )}
        </>
      ) : (
        <form onSubmit={handleVerifyOtpAndRegister} className="space-y-4">
          <div className="p-4 rounded-xl bg-brand-500/5 border border-brand-500/25 space-y-3">
            <div className="text-xs text-slate-300 leading-relaxed">
              {otpNotice || `A 6-digit OTP has been sent to ${email}. Your account will only be created once this code is verified.`}
            </div>

            {devOtpPreview && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs">
                <span className="text-amber-500 font-semibold">
                  Dev Mode OTP: <strong className="font-mono tracking-widest">{devOtpPreview}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setOtpCode(devOtpPreview)}
                  className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 font-bold text-[11px] transition"
                >
                  Auto-Fill
                </button>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                6-Digit Verification Code *
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                autoFocus
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                className="w-full px-4 py-3 rounded-lg bg-background border border-surface-border text-foreground text-center font-mono text-2xl tracking-[0.5em] focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => {
                  setStep("FORM");
                  setOtpCode("");
                  setError(null);
                }}
                className="text-slate-400 hover:text-foreground inline-flex items-center gap-1 transition"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Edit Details</span>
              </button>

              <button
                type="button"
                disabled={resendCooldown > 0 || loading}
                onClick={() => handleRequestOtp()}
                className="text-brand-400 hover:text-brand-300 font-semibold inline-flex items-center gap-1 disabled:opacity-40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend OTP"}</span>
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || otpCode.length !== 6}
            className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow-md shadow-emerald-500/20 text-sm transition flex items-center justify-center space-x-2 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Verifying OTP &amp; Creating Account...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                <span>Verify OTP &amp; Complete Registration</span>
              </>
            )}
          </button>
        </form>
      )}

      <p className="text-center text-xs text-slate-500">
        Already have an account?{" "}
        <Link href="/login" className="text-brand-500 hover:text-brand-400 font-medium">
          Sign in
        </Link>
      </p>

      <div className="text-center text-xs text-slate-400 pt-2 border-t border-surface-border">
        <Link href="/" className="hover:text-foreground inline-flex items-center space-x-1">
          <ArrowLeft className="h-3 w-3" />
          <span>Back to home</span>
        </Link>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <AppShell>
      <div className="flex-1 flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <Suspense
          fallback={
            <div className="flex items-center justify-center p-8">
              <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
            </div>
          }
        >
          <RegisterForm />
        </Suspense>
      </div>
    </AppShell>
  );
}
