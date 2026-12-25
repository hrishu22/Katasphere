"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from "react";
import { apiClient, ApiError, invalidateApiCache } from "@/lib/api-client";
import { getSupabaseClient } from "@/lib/supabase";

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
  role: string;
  isPremium?: boolean;
  isCollegeAdmin?: boolean;
  isPowerUser?: boolean;
  collegeId?: string | null;
  collegeRollNumber?: string | null;
  tenureStartYear?: number | null;
  tenureEndYear?: number | null;
  isTenureExpired?: boolean;
  createdAt?: string;
}

export interface RegisterOptions {
  name: string;
  email: string;
  password: string;
  otp: string;
  accountType?: "USER" | "COLLEGE_STUDENT" | "COLLEGE_ADMIN";
  collegeName?: string;
  officialCollegeEmail?: string;
  expectedStudents?: number;
  department?: string;
  collegeCode?: string;
  rollNumber?: string;
  tenureStartYear?: number;
  tenureEndYear?: number;
}

export interface SendOtpResponse {
  email: string;
  purpose: string;
  expiresInSeconds: number;
  deliveryChannel: string;
  notice: string;
  devOtp?: string | null;
}

export interface GoogleAuthPayload {
  supabaseAccessToken?: string;
  idToken?: string;
  googleAccessToken?: string;
}

interface AuthResponse {
  user: User;
  message: string;
  token?: string;
}

interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  canUseStudentMode: boolean;
  isStudentMode: boolean;
  setStudentMode: (enabled: boolean) => void;
  toggleStudentMode: () => void;
  login: (
    email: string,
    password: string,
    rememberMe?: boolean,
    loginAs?: "USER" | "COLLEGE_ADMIN"
  ) => Promise<User>;
  sendOtp: (email: string, purpose: "REGISTER" | "LOGIN") => Promise<SendOtpResponse>;
  loginWithOtp: (email: string, otp: string, rememberMe?: boolean) => Promise<User>;
  loginWithGoogle: (redirectAfter?: string) => Promise<void>;
  completeGoogleAuth: (payload: GoogleAuthPayload) => Promise<User>;
  register: (
    nameOrOptions: string | RegisterOptions,
    email?: string,
    password?: string,
    otp?: string
  ) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  upgradeToPremium: () => Promise<User>;
  togglePremium: () => Promise<User>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [studentModeState, setStudentModeState] = useState<boolean>(true);

  const canUseStudentMode = Boolean(
    user &&
      user.collegeId &&
      !user.isTenureExpired &&
      !user.isCollegeAdmin &&
      !user.isPowerUser &&
      user.role !== "COLLEGE_ADMIN" &&
      user.role !== "ADMIN" &&
      user.role !== "POWER_USER"
  );
  const isStudentMode = Boolean(canUseStudentMode && studentModeState);

  const setStudentMode = useCallback((enabled: boolean) => {
    setStudentModeState(enabled);
    try {
      localStorage.setItem("katasphere_student_mode", enabled ? "1" : "0");
    } catch {}
  }, []);

  const toggleStudentMode = useCallback(() => {
    setStudentModeState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("katasphere_student_mode", next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

  const persistAuthenticatedUser = useCallback((authUser: User, token?: string) => {
    invalidateApiCache();
    setUser(authUser);
    const hasStudentCollege = Boolean(
      authUser?.collegeId &&
        !authUser?.isTenureExpired &&
        !authUser?.isCollegeAdmin &&
        !authUser?.isPowerUser
    );
    setStudentModeState(hasStudentCollege);
    try {
      if (token) {
        localStorage.setItem("katasphere_token", token);
      }
      localStorage.setItem("katasphere_user", JSON.stringify(authUser));
      localStorage.setItem("katasphere_student_mode", hasStudentCollege ? "1" : "0");
    } catch {}
  }, []);

  // Initialize cached user and student mode toggle from localStorage immediately on mount
  useEffect(() => {
    try {
      const savedMode = localStorage.getItem("katasphere_student_mode");
      if (savedMode === "0") {
        setStudentModeState(false);
      } else if (savedMode === "1") {
        setStudentModeState(true);
      }
      const cached = localStorage.getItem("katasphere_user");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === "object" && parsed.email) {
          setUser(parsed);
          setIsLoading(false);
        }
      }
    } catch {
      // Ignore parse errors
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const token = typeof window !== "undefined" ? localStorage.getItem("katasphere_token") : null;
    const cachedUser = typeof window !== "undefined" ? localStorage.getItem("katasphere_user") : null;

    try {
      // Always bypass in-memory GET cache for /auth/me so subscription/role state is live
      const response = await apiClient<ApiResponse<User>>("/api/v1/auth/me", {
        timeoutMs: 6000,
        cacheTtlMs: 0,
      });
      if (response && response.data) {
        setUser(response.data);
        try {
          localStorage.setItem("katasphere_user", JSON.stringify(response.data));
        } catch {}
      } else {
        if (!token && !cachedUser) {
          setUser(null);
          try {
            localStorage.removeItem("katasphere_user");
          } catch {}
        }
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        try {
          localStorage.removeItem("katasphere_user");
          localStorage.removeItem("katasphere_token");
        } catch {}
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const postAuthWithRetry = async <T = AuthResponse>(
    endpoint: string,
    body: Record<string, unknown>
  ): Promise<ApiResponse<T>> => {
    const maxAttempts = 2;
    let lastError: any;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await apiClient<ApiResponse<T>>(endpoint, {
          method: "POST",
          body: JSON.stringify(body),
          timeoutMs: 120000,
        });
      } catch (err: any) {
        lastError = err;
        const isTransient =
          (err instanceof ApiError && (err.status === 502 || err.status === 503 || err.status === 504)) ||
          err?.name === "TypeError" ||
          err?.name === "AbortError";

        if (!isTransient || attempt === maxAttempts) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }

    throw lastError;
  };

  const login = async (
    email: string,
    password: string,
    rememberMe = false,
    loginAs?: "USER" | "COLLEGE_ADMIN"
  ): Promise<User> => {
    const response = await postAuthWithRetry<AuthResponse>("/api/v1/auth/login", {
      email,
      password,
      rememberMe,
      loginAs,
    });

    persistAuthenticatedUser(response.data.user, response.data.token);
    return response.data.user;
  };

  const sendOtp = async (
    email: string,
    purpose: "REGISTER" | "LOGIN"
  ): Promise<SendOtpResponse> => {
    const response = await postAuthWithRetry<SendOtpResponse>("/api/v1/auth/otp/send", {
      email: email.trim(),
      purpose,
    });
    return response.data;
  };

  const loginWithOtp = async (
    email: string,
    otp: string,
    rememberMe = false
  ): Promise<User> => {
    const response = await postAuthWithRetry<AuthResponse>("/api/v1/auth/login/otp", {
      email: email.trim(),
      otp: otp.trim(),
      rememberMe,
    });

    persistAuthenticatedUser(response.data.user, response.data.token);
    return response.data.user;
  };

  const loginWithGoogle = async (redirectAfter?: string): Promise<void> => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      throw new Error(
        "Google Sign-In is not configured (missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)."
      );
    }

    if (typeof window !== "undefined") {
      try {
        if (redirectAfter) {
          sessionStorage.setItem("katasphere_oauth_redirect", redirectAfter);
        } else {
          sessionStorage.removeItem("katasphere_oauth_redirect");
        }
      } catch {}
    }

    const callbackUrl = `${window.location.origin}/auth/callback`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callbackUrl,
        queryParams: {
          access_type: "offline",
          prompt: "select_account",
        },
      },
    });

    if (error) {
      throw new Error(error.message || "Failed to initiate Google Sign-In.");
    }
  };

  const completeGoogleAuth = async (payload: GoogleAuthPayload): Promise<User> => {
    const response = await postAuthWithRetry<AuthResponse>(
      "/api/v1/auth/google",
      payload as unknown as Record<string, unknown>
    );
    persistAuthenticatedUser(response.data.user, response.data.token);
    return response.data.user;
  };

  const register = async (
    nameOrOptions: string | RegisterOptions,
    email?: string,
    password?: string,
    otp?: string
  ): Promise<User> => {
    const payload: RegisterOptions =
      typeof nameOrOptions === "string"
        ? {
            name: nameOrOptions,
            email: email || "",
            password: password || "",
            otp: otp || "",
            accountType: "USER",
          }
        : nameOrOptions;

    const response = await postAuthWithRetry<AuthResponse>(
      "/api/v1/auth/register",
      payload as unknown as Record<string, unknown>
    );

    persistAuthenticatedUser(response.data.user, response.data.token);
    return response.data.user;
  };

  const logout = async (): Promise<void> => {
    try {
      await apiClient("/api/v1/auth/logout", { method: "POST" });
      const supabase = getSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut().catch(() => {});
      }
    } catch {
      // Ignore network errors on logout
    } finally {
      invalidateApiCache();
      setUser(null);
      setStudentModeState(false);
      try {
        localStorage.removeItem("katasphere_token");
        localStorage.removeItem("katasphere_user");
        localStorage.removeItem("katasphere_student_mode");
      } catch {}
    }
  };

  const upgradeToPremium = async (): Promise<User> => {
    const response = await apiClient<ApiResponse<User>>("/api/v1/users/upgrade-premium", {
      method: "POST",
    });
    const updatedUser = response.data;
    invalidateApiCache();
    setUser(updatedUser);
    try {
      localStorage.setItem("katasphere_user", JSON.stringify(updatedUser));
    } catch {}
    return updatedUser;
  };

  const togglePremium = async (): Promise<User> => {
    const response = await apiClient<ApiResponse<User>>("/api/v1/users/toggle-premium", {
      method: "POST",
    });
    const updatedUser = response.data;
    invalidateApiCache();
    setUser(updatedUser);
    try {
      localStorage.setItem("katasphere_user", JSON.stringify(updatedUser));
    } catch {}
    return updatedUser;
  };

  const contextValue = useMemo(
    () => ({
      user,
      isLoading,
      canUseStudentMode,
      isStudentMode,
      setStudentMode,
      toggleStudentMode,
      login,
      sendOtp,
      loginWithOtp,
      loginWithGoogle,
      completeGoogleAuth,
      register,
      logout,
      refreshUser,
      upgradeToPremium,
      togglePremium,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, isLoading, canUseStudentMode, isStudentMode, setStudentMode, toggleStudentMode, refreshUser]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
