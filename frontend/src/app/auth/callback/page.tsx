"use client";

import React, { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2, AlertCircle, CheckCircle2, ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { getSupabaseClient } from "@/lib/supabase";
import { sanitizeRedirectPath } from "@/lib/security";
import { useAuth } from "@/contexts/AuthContext";

function GoogleCallbackInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { completeGoogleAuth } = useAuth();

  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Completing Google sign-in with Katasphere...");

  useEffect(() => {
    let cancelled = false;

    async function handleOAuthCallback() {
      try {
        const oauthError =
          searchParams?.get("error_description") || searchParams?.get("error");
        if (oauthError) {
          throw new Error(oauthError);
        }

        const supabase = getSupabaseClient();
        if (!supabase) {
          throw new Error("Supabase OAuth client is not configured.");
        }

        // Handle PKCE ?code= exchange if present
        const code = searchParams?.get("code");
        let accessToken: string | null = null;

        if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            throw new Error(error.message || "Failed to exchange Google OAuth code.");
          }
          accessToken = data?.session?.access_token ?? null;
        }

        // Also check active session (handles implicit #access_token hash flow)
        if (!accessToken) {
          const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
          if (sessionErr) {
            throw new Error(sessionErr.message);
          }
          accessToken = sessionData?.session?.access_token ?? null;
        }

        // Fallback: parse access_token directly from URL hash if present
        if (!accessToken && typeof window !== "undefined" && window.location.hash) {
          const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
          accessToken = hashParams.get("access_token");
        }

        if (!accessToken) {
          throw new Error(
            "No Google authentication session was returned. Please ensure Google OAuth is enabled in your Supabase Auth Providers."
          );
        }

        if (!cancelled) {
          setMessage("Verifying your Google account and creating your Katasphere session...");
        }

        const user = await completeGoogleAuth({ supabaseAccessToken: accessToken });

        if (cancelled) return;
        setStatus("success");
        setMessage(`Welcome, ${user.name}! Redirecting...`);

        let savedRedirect: string | null = null;
        try {
          savedRedirect = sanitizeRedirectPath(sessionStorage.getItem("katasphere_oauth_redirect"));
          sessionStorage.removeItem("katasphere_oauth_redirect");
        } catch {}

        const isPowerUser =
          user.isPowerUser ||
          user.role === "POWER_USER" ||
          user.email?.toLowerCase() === "hrishu22@gmail.com";
        const isAdmin =
          user.role === "COLLEGE_ADMIN" ||
          user.role === "ADMIN" ||
          Boolean(user.isCollegeAdmin);
        const isCollegeStudent =
          user.role === "COLLEGE_STUDENT" ||
          Boolean(user.collegeId && !isAdmin && !isPowerUser);

        setTimeout(() => {
          if (isPowerUser) {
            router.replace("/power-admin");
          } else if (savedRedirect) {
            router.replace(savedRedirect);
          } else if (isAdmin) {
            router.replace("/admin/contests");
          } else if (isCollegeStudent && !user.isTenureExpired) {
            router.replace("/contests");
          } else {
            router.replace("/dashboard");
          }
        }, 500);
      } catch (err: any) {
        if (!cancelled) {
          setStatus("error");
          setMessage(err?.message || "Google sign-in failed. Please try again.");
        }
      }
    }

    handleOAuthCallback();
    return () => {
      cancelled = true;
    };
  }, [searchParams, completeGoogleAuth, router]);

  return (
    <div className="max-w-md w-full p-8 rounded-2xl bg-surface border border-surface-border shadow-2xl text-center space-y-5">
      {status === "loading" && (
        <>
          <Loader2 className="h-10 w-10 animate-spin text-brand-500 mx-auto" />
          <h2 className="text-xl font-bold text-foreground">Signing in with Google</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">{message}</p>
        </>
      )}

      {status === "success" && (
        <>
          <div className="h-12 w-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 mx-auto">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-foreground">Signed in with Google</h2>
          <p className="text-sm text-emerald-500 font-medium">{message}</p>
        </>
      )}

      {status === "error" && (
        <>
          <div className="h-12 w-12 rounded-full bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 mx-auto">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-foreground">Google Sign-In Failed</h2>
          <p className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/20 rounded-lg p-3 text-left">
            {message}
          </p>
          <div className="pt-2 flex flex-col gap-2">
            <Link
              href="/login"
              className="w-full py-2.5 px-4 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-semibold text-sm transition inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Sign In</span>
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <AppShell>
      <div className="flex-1 flex items-center justify-center py-16 px-4">
        <Suspense
          fallback={
            <div className="flex items-center justify-center p-8">
              <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
            </div>
          }
        >
          <GoogleCallbackInner />
        </Suspense>
      </div>
    </AppShell>
  );
}
