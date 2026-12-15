"use client";

import React, { useEffect } from "react";
import { Navbar } from "./Navbar";
import { Footer } from "./Footer";
import { getApiBaseUrl } from "@/lib/api-client";

interface AppShellProps {
  children: React.ReactNode;
}

let hasWarmedUpBackend = false;

export function AppShell({ children }: AppShellProps) {
  useEffect(() => {
    if (hasWarmedUpBackend) return;
    hasWarmedUpBackend = true;
    fetch(`${getApiBaseUrl()}/api/v1/health`, { method: "GET", cache: "no-store" }).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground antialiased selection:bg-brand-500/30 selection:text-white transition-colors duration-200">
      <Navbar />
      <main className="flex-1 flex flex-col">{children}</main>
      <Footer />
    </div>
  );
}
