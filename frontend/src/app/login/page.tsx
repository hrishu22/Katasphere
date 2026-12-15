"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth, User } from "@/contexts/AuthContext";
import { getApiBaseUrl } from "@/lib/api-client";
import { sanitizeRedirectPath } from "@/lib/security";
import { AppShell } from "@/components/layout/AppShell";
import {
  Code2,
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  ShieldCheck,
  KeyRound,
  Mail,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const explicitRedirect = sanitizeRedirectPath(
    searchParams?.get("redirect") || searchParams?.get("returnTo")
  );
  const isAdminPortalRequested =
    searchParams?.get("role") === "admin" ||
    Boolean(explicitRedirect && explicitRedirect.startsWith("/admin"));

  const { login, sendOtp, loginWithOtp, loginWithGoogle } = useAuth();

  const [authMethod, setAuthMethod] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  // Email OTP state
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [devOtpPreview, setDevOtpPreview] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [slowStartNotice, setSlowStartNotice] = useState(false);

  // Pre-warm backend on mount so Render free-tier instances wake up before user submits login
  useEffect(() => {
    fetch(`${getApiBaseUrl()}/api/v1/health`, { method: "GET", cache: "no-store" }).catch(() => {});
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const routeAfterAuth = (loggedInUser: User) => {
    const isPowerUser =
      loggedInUser.isPowerUser ||
      loggedInUser.role === "POWER_USER" ||
      loggedInUser.email?.toLowerCase() === "hrishu22@gmail.com";
    const isAdmin =
      loggedInUser.role === "COLLEGE_ADMIN" ||
      loggedInUser.role === "ADMIN" ||
      Boolean(loggedInUser.isCollegeAdmin);
    const isCollegeStudent =
      loggedInUser.role === "COLLEGE_STUDENT" ||
      Boolean(loggedInUser.collegeId && !isAdmin && !isPowerUser);

    if (isPowerUser) {
      router.push("/power-admin");
      return;
    }

    if (isAdminPortalRequested && !isAdmin) {
      setError(
        "Faculty Console access requires a registered College Admin account. Please sign in with your College Admin credentials."
      );
      setLoading(false);
      return;
    }

    if (explicitRedirect) {
      router.push(explicitRedirect);
    } else if (isAdmin) {
      router.push("/admin/contests");
    } else if (isCollegeStudent && !loggedInUser.isTenureExpired) {
      router.push("/contests");
    } else {
      router.push("/dashboard");
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setSlowStartNotice(false);

    const slowTimer = setTimeout(() => setSlowStartNotice(true), 4500);

    try {
      const loggedInUser = await login(email, password, rememberMe);
      routeAfterAuth(loggedInUser);
    } catch (err: any) {
      setError(err?.message || "Failed to sign in. Please verify your credentials.");
    } finally {
      clearTimeout(slowTimer);
      setSlowStartNotice(false);
      setLoading(false);
    }
  };

  const handleSendLoginOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    if (!email.trim()) {
      setError("Please enter your registered email address first.");
      return;
    }
    setLoading(true);
    setSlowStartNotice(false);
    const slowTimer = setTimeout(() => setSlowStartNotice(true), 4500);

    try {
      const res = await sendOtp(email.trim(), "LOGIN");
      setOtpSent(true);
      setOtpNotice(res.notice);
      setDevOtpPreview(res.devOtp || null);
      setResendCooldown(30);
    } catch (err: any) {
      setError(err?.message || "Could not send login OTP. Please check your email.");
    } finally {
      clearTimeout(slowTimer);
      setSlowStartNotice(false);
      setLoading(false);
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanOtp = otpCode.replace(/\D/g, "");
    if (cleanOtp.length !== 6) {
      setError("Please enter the complete 6-digit OTP sent to your email.");
      return;
    }
    setLoading(true);
    setSlowStartNotice(false);
    const slowTimer = setTimeout(() => setSlowStartNotice(true), 4500);

    try {
      const loggedInUser = await loginWithOtp(email.trim(), cleanOtp, rememberMe);
      routeAfterAuth(loggedInUser);
    } catch (err: any) {
      setError(err?.message || "Invalid or expired OTP. Please try again.");
    } finally {
      clearTimeout(slowTimer);
      setSlowStartNotice(false);
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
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
    <div className="max-w-md w-full space-y-6 p-8 rounded-2xl bg-surface border border-surface-border shadow-2xl">
      <div className="text-center space-y-2">
        <div className="h-11 w-11 rounded-xl bg-brand-500/10 border border-brand-500/30 flex items-center justify-center text-brand-500 mx-auto">
          <Code2 className="h-6 w-6" />
        </div>
        <h2 className="text-2xl font-bold text-foreground tracking-tight">
          Sign in to Katasphere
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Sign in with your Password, Email OTP, or Google account.
        </p>
      </div>

      {/* Password vs Email OTP Switcher */}
      <div className="grid grid-cols-2 p-1 rounded-xl bg-surface-subtle border border-surface-border gap-1">
        <button
          type="button"
          onClick={() => {
            setAuthMethod("password");
            setError(null);
          }}
          className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
            authMethod === "password"
              ? "bg-brand-600 text-white shadow-xs"
              : "text-slate-500 hover:text-foreground"
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          <span>Password</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setAuthMethod("otp");
            setError(null);
          }}
          className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
            authMethod === "otp"
              ? "bg-brand-600 text-white shadow-xs"
              : "text-slate-500 hover:text-foreground"
          }`}
        >
          <Mail className="h-3.5 w-3.5" />
          <span>Email OTP</span>
        </button>
      </div>

      {isAdminPortalRequested && (
        <div className="p-3.5 rounded-xl bg-brand-500/10 border border-brand-500/30 flex items-start gap-2.5 text-brand-400 text-xs">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-brand-400" />
          <span>
            <strong>Faculty Console Access:</strong> Please sign in with your{" "}
            <strong>College Admin</strong> account to manage examinations and proctoring logs.
          </span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-start space-x-2.5 text-rose-500 text-xs">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {authMethod === "password" ? (
        <form onSubmit={handlePasswordSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-lg bg-surface-subtle border border-surface-border text-foreground placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent text-sm transition"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Password
              </label>
            </div>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-3.5 py-2.5 pr-10 rounded-lg bg-surface-subtle border border-surface-border text-foreground placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent text-sm transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-foreground transition"
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center space-x-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-surface-border text-brand-600 focus:ring-brand-500 h-4 w-4"
              />
              <span>Remember this session</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-semibold shadow-md shadow-brand-500/20 text-sm transition flex items-center justify-center space-x-2 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{slowStartNotice ? "Waking up server... please wait..." : "Signing in..."}</span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </button>
        </form>
      ) : (
        <form onSubmit={otpSent ? handleVerifyLoginOtp : handleSendLoginOtp} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5">
              Registered Email Address
            </label>
            <input
              type="email"
              required
              disabled={otpSent}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-lg bg-surface-subtle border border-surface-border text-foreground placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm transition disabled:opacity-60"
            />
          </div>

          {otpSent && (
            <div className="space-y-3 p-4 rounded-xl bg-brand-500/5 border border-brand-500/25">
              <div className="flex items-start gap-2 text-xs text-emerald-500">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{otpNotice || `6-digit OTP sent to ${email}`}</span>
              </div>

              {devOtpPreview && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs">
                  <span className="text-amber-500 font-semibold">
                    Dev Mode OTP: <strong className="font-mono tracking-widest">{devOtpPreview}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOtpCode(devOtpPreview)}
                    className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 font-bold text-[11px] transition"
                  >
                    Auto-Fill
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Enter 6-Digit Email OTP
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
                  className="w-full px-4 py-3 rounded-lg bg-background border border-surface-border text-foreground text-center font-mono text-xl tracking-[0.45em] focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpCode("");
                    setOtpNotice(null);
                    setDevOtpPreview(null);
                    setError(null);
                  }}
                  className="text-slate-400 hover:text-foreground transition"
                >
                  Change email
                </button>
                <button
                  type="button"
                  disabled={resendCooldown > 0 || loading}
                  onClick={() => handleSendLoginOtp()}
                  className="text-brand-400 hover:text-brand-300 font-semibold inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend OTP"}</span>
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-semibold shadow-md shadow-brand-500/20 text-sm transition flex items-center justify-center space-x-2 disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {slowStartNotice
                    ? "Waking up server... please wait..."
                    : otpSent
                    ? "Verifying OTP..."
                    : "Sending OTP..."}
                </span>
              </>
            ) : (
              <span>{otpSent ? "Verify OTP & Sign In" : "Send 6-Digit Login OTP"}</span>
            )}
          </button>
        </form>
      )}

      {/* Social Sign-in Divider */}
      <div className="relative my-4">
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
        onClick={handleGoogleSignIn}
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

      <p className="text-center text-xs text-slate-500">
        Don&apos;t have an account?{" "}
        <Link
          href={`/register${isAdminPortalRequested ? "?role=admin" : ""}`}
          className="text-brand-500 hover:text-brand-400 font-medium"
        >
          Create an account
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

export default function LoginPage() {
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
          <LoginForm />
        </Suspense>
      </div>
    </AppShell>
  );
}
