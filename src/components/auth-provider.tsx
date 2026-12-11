"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  getAuthHeaders,
  getBrowserAccount,
  isAppwriteClientConfigured,
} from "@/lib/appwrite/client";
import { isMfaRequiredError } from "@/lib/appwrite/mfa";

export interface ConnectedIdentity {
  id: string;
  provider: string;
  providerEmail: string;
  createdAt: string;
}

export interface UserAuthInfo {
  hasPassword: boolean;
  emailVerified: boolean;
  mfaEnabled: boolean;
  totpEnabled: boolean;
  recoveryCodeEnabled: boolean;
  identities: ConnectedIdentity[];
}

export type AuthRefreshResult =
  | "authenticated"
  | "mfa_required"
  | "unauthenticated";

export interface SessionUser {
  userId: string;
  email: string;
  name: string;
  role: "user" | "admin";
  balanceMicroUsd: number;
  maxConcurrentPods: number;
  activePodCount: number;
  burnRateHrMicroUsd: number;
  unreadSupportCount?: number;
  adminUnreadSupportCount?: number;
  approvedGpuNodeIds?: string[];
  pendingGpuRequestNodeIds?: string[];
  adminPendingGpuRequestsCount?: number;
  auth?: UserAuthInfo;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  configured: boolean;
  mfaRequired: boolean;
  refreshProfile: (options?: { force?: boolean }) => Promise<AuthRefreshResult>;
  logout: () => Promise<void>;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const inFlightRefreshRef = useRef<Promise<AuthRefreshResult> | null>(null);
  const refreshSeqRef = useRef(0);
  const configured = isAppwriteClientConfigured();

  const authFetch = useCallback(async (input: string, init?: RequestInit) => {
    const headers = await getAuthHeaders();
    const isFormData =
      typeof FormData !== "undefined" && init?.body instanceof FormData;
    const mergedHeaders: Record<string, string> = {
      ...headers,
    };
    if (isFormData) {
      delete mergedHeaders["Content-Type"];
    }
    return fetch(input, {
      ...init,
      headers: {
        ...mergedHeaders,
        ...(init?.headers || {}),
      },
    });
  }, []);

  const refreshProfile = useCallback(
    (options?: { force?: boolean }): Promise<AuthRefreshResult> => {
      if (!options?.force && inFlightRefreshRef.current) {
        return inFlightRefreshRef.current;
      }

      const seq = ++refreshSeqRef.current;

      const promise = (async (): Promise<AuthRefreshResult> => {
        if (!configured) {
          if (refreshSeqRef.current === seq) {
            setUser(null);
            setMfaRequired(false);
            setLoading(false);
          }
          return "unauthenticated";
        }
        try {
          const account = getBrowserAccount();
          // Enforce 3-day max session lifetime based on session age (without rejecting
          // brand-new sessions if Appwrite's project-level session TTL exceeds 3 days)
          const MAX_SESSION_MS = 3 * 24 * 60 * 60 * 1000;
          const session = await account.getSession("current");
          const createdAtMs = new Date(session.$createdAt).getTime();
          const nowMs = Date.now();
          if (Number.isFinite(createdAtMs) && nowMs - createdAtMs > MAX_SESSION_MS) {
            await account.deleteSession("current");
            if (refreshSeqRef.current === seq) {
              setUser(null);
              setMfaRequired(false);
            }
            return "unauthenticated";
          }

          try {
            await account.get();
          } catch (err) {
            if (isMfaRequiredError(err)) {
              if (refreshSeqRef.current === seq) {
                setUser(null);
                setMfaRequired(true);
              }
              return "mfa_required";
            }
            throw err;
          }

          const res = await authFetch("/api/me");
          if (res.ok) {
            const data = (await res.json()) as { user: SessionUser };
            if (refreshSeqRef.current === seq) {
              setUser(data.user);
              setMfaRequired(false);
            }
            return "authenticated";
          } else {
            if (refreshSeqRef.current === seq) {
              setUser(null);
              setMfaRequired(false);
            }
            return "unauthenticated";
          }
        } catch (err) {
          if (isMfaRequiredError(err)) {
            if (refreshSeqRef.current === seq) {
              setUser(null);
              setMfaRequired(true);
            }
            return "mfa_required";
          }
          if (refreshSeqRef.current === seq) {
            setUser(null);
            setMfaRequired(false);
          }
          return "unauthenticated";
        } finally {
          if (refreshSeqRef.current === seq) {
            setLoading(false);
          }
        }
      })().finally(() => {
        if (inFlightRefreshRef.current === promise) {
          inFlightRefreshRef.current = null;
        }
      });

      inFlightRefreshRef.current = promise;
      return promise;
    },
    [authFetch, configured]
  );

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const logout = useCallback(async () => {
    refreshSeqRef.current++;
    inFlightRefreshRef.current = null;
    try {
      if (configured) {
        await getBrowserAccount().deleteSession("current");
      }
    } finally {
      setUser(null);
      setMfaRequired(false);
    }
  }, [configured]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        configured,
        mfaRequired,
        refreshProfile,
        logout,
        authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
