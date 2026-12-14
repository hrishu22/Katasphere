"use client";

import React from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowRight, LayoutDashboard, Trophy, Crown } from "lucide-react";

export function HeroActions() {
  const { user, isLoading, isStudentMode } = useAuth();

  const isPowerUser = Boolean(
    user &&
      (user.isPowerUser ||
        user.role === "POWER_USER" ||
        user.email?.toLowerCase() === "hrishu22@gmail.com")
  );
  const isCollegeAdmin = Boolean(
    user && !isPowerUser && (user.isCollegeAdmin || user.role === "COLLEGE_ADMIN")
  );

  if (user) {
    const secondaryHref = isPowerUser
      ? "/power-admin"
      : isCollegeAdmin
      ? "/admin/contests"
      : isStudentMode
      ? "/contests"
      : "/dashboard";

    const secondaryLabel = isPowerUser
      ? "Open Power User Console"
      : isCollegeAdmin
      ? "Open Admin Portal"
      : isStudentMode
      ? "Open School Contests"
      : "Go to Dashboard";

    const SecondaryIcon = isPowerUser
      ? Crown
      : isCollegeAdmin || isStudentMode
      ? Trophy
      : LayoutDashboard;

    return (
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
        <Link
          href="/problems"
          className="w-full sm:w-auto px-8 py-3.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-medium shadow-md shadow-brand-500/20 transition flex items-center justify-center space-x-2"
        >
          <span>Explore Problems</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
        <Link
          href={secondaryHref}
          className="w-full sm:w-auto px-8 py-3.5 rounded-lg bg-surface border border-surface-border hover:border-slate-400 dark:hover:border-slate-600 text-slate-800 dark:text-slate-200 font-medium transition flex items-center justify-center space-x-2 shadow-sm"
        >
          <SecondaryIcon className="h-4 w-4 text-brand-500" />
          <span>{secondaryLabel}</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-4">
      <Link
        href="/problems"
        className="w-full sm:w-auto px-8 py-3.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-medium shadow-md shadow-brand-500/20 transition flex items-center justify-center space-x-2"
      >
        <span>Explore Problems</span>
        <ArrowRight className="h-4 w-4" />
      </Link>
      {!isLoading && (
        <Link
          href="/register"
          className="w-full sm:w-auto px-8 py-3.5 rounded-lg bg-surface border border-surface-border hover:border-slate-400 dark:hover:border-slate-600 text-slate-800 dark:text-slate-200 font-medium transition flex items-center justify-center shadow-sm"
        >
          Create Free Account
        </Link>
      )}
    </div>
  );
}
