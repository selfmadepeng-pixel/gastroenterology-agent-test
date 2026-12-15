// 学生端"进入模拟诊疗"统一入口：处理同病例恢复 / 跨病例 409 冲突 / 放弃旧会话重试
"use client";

import { authHeaders } from "./api";

export interface SessionConflict {
  /** 学生想进入的目标病例 */
  caseId: string;
  /** 正在进行中的旧会话 */
  activeSessionId: string;
  activeCaseTitle: string;
  simMinute: number;
}

export type StartSessionResult =
  | { kind: "ok"; sessionId: string }
  | { kind: "conflict"; conflict: SessionConflict }
  | { kind: "error"; message: string };

/**
 * 创建/恢复推演会话。
 * - 同病例已有进行中会话 → 服务端恢复，kind="ok"
 * - 跨病例有进行中会话 → kind="conflict"（前端弹确认框，学生选择"结束旧推演"后带 abandonActive 重试）
 * - 其他失败（未过前置测试 403 等）→ kind="error"，message 为服务端文案
 */
export async function requestStartSession(caseId: string, abandonActive = false): Promise<StartSessionResult> {
  try {
    const res = await fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ caseId, abandonActive }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      snapshot?: { id?: string };
      error?: string;
      code?: string;
      activeSessionId?: string;
      activeCaseTitle?: string;
      simMinute?: number;
    };
    if (res.ok) {
      const sid = json.snapshot?.id;
      return sid ? { kind: "ok", sessionId: sid } : { kind: "error", message: "创建会话失败：响应缺少会话 ID" };
    }
    if (res.status === 409 && json.code === "ACTIVE_SESSION_EXISTS" && json.activeSessionId) {
      return {
        kind: "conflict",
        conflict: {
          caseId,
          activeSessionId: json.activeSessionId,
          activeCaseTitle: json.activeCaseTitle ?? "另一病例",
          simMinute: json.simMinute ?? 0,
        },
      };
    }
    return { kind: "error", message: json.error ?? `创建会话失败（${res.status}）` };
  } catch {
    return { kind: "error", message: "网络异常，请稍后重试" };
  }
}
