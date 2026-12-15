// 前端 API 客户端封装
"use client";

const TOKEN_KEY = "aosc_token";

/** 登录令牌存取（跨站 iframe 中浏览器可能拦截第三方 Cookie，改用 Authorization 头鉴权） */
export function getToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // 隐私模式等场景下 localStorage 不可写，退回 Cookie 通道
  }
}
export function clearToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

/** 供原生 fetch（SSE、文件上传等）使用的鉴权头 */
export function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...authHeaders(), ...(init?.headers ?? {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `请求失败（${res.status}）`);
  }
  return data;
}

export function fmtSimTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.floor(min % 60);
  return `T+${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export const PRIORITY_LABEL: Record<string, { label: string; cls: string }> = {
  essential: { label: "必查", cls: "text-medteal border-medteal/40 bg-medteal-soft/50" },
  reasonable: { label: "合理", cls: "text-slate-600 border-slate-300 bg-slate-50" },
  optional: { label: "可选", cls: "text-slate-500 border-slate-200 bg-slate-50" },
  unreasonable: { label: "不合理", cls: "text-amber-med border-amber-med/40 bg-amber-50" },
  dangerous_delay: { label: "延误风险", cls: "text-danger-med border-danger-med/40 bg-red-50" },
};

export const CONDITION_LABEL: Record<string, { label: string; cls: string }> = {
  baseline: { label: "感染未控", cls: "bg-amber-50 text-amber-med border-amber-med/30" },
  compensated: { label: "初始治疗有效", cls: "bg-medteal-soft/60 text-medteal border-medteal/30" },
  shock: { label: "休克 · 危急", cls: "bg-red-50 text-danger-med border-danger-med/40" },
  resuscitated: { label: "复苏后再评估", cls: "bg-amber-50 text-amber-med border-amber-med/30" },
  recovering: { label: "源控制后好转", cls: "bg-medteal-soft/60 text-medteal border-medteal/30" },
};
