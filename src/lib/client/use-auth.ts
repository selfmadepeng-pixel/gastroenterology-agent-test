"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { authHeaders } from "./api";

export interface AuthUser {
  id: string;
  name: string;
  role: string;
  className?: string;
}

/**
 * 页面级角色守卫：仅认证失败（未登录/角色不符）才跳回登录页；
 * 网络异常返回 authError，由页面展示错误态而不是把用户踢出。
 */
export function useRequireRole(role: "student" | "teacher") {
  const router = useRouter();
  const [me, setMe] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // 不用 apiFetch：/api/auth/me 未登录返回 401，必须按状态码区分「未登录」与「网络异常」
        const res = await fetch("/api/auth/me", { headers: authHeaders() });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          router.replace("/");
          return;
        }
        if (!res.ok) {
          setAuthError(`登录状态校验失败（${res.status}）。请稍后重试。`);
          return;
        }
        const data = (await res.json()) as { user: AuthUser | null };
        if (!data.user || data.user.role !== role) {
          router.replace("/");
          return;
        }
        setMe(data.user);
      } catch {
        if (!cancelled) setAuthError("网络异常，无法验证登录状态。请检查网络后重试。");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [role, router]);

  return { me, authError };
}
