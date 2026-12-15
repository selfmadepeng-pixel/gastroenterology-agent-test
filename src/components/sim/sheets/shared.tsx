"use client";

import { AlertTriangle, CheckCircle2, OctagonX } from "lucide-react";
import { authHeaders } from "@/lib/client/api";
import { cn } from "@/lib/utils";

export interface Feedback {
  type: "ok" | "warn" | "danger";
  text: string;
  /** 人文关怀遗漏类别（阶段结束后的类别级反馈；完整标准与得分仅在复盘展示） */
  commGaps?: string[];
}

export function FeedbackBox({ fb }: { fb: Feedback | null }) {
  if (!fb) return null;
  const Icon = fb.type === "ok" ? CheckCircle2 : fb.type === "warn" ? AlertTriangle : OctagonX;
  return (
    <div
      className={cn(
        "rounded-lg border px-3 py-2.5 text-xs leading-5",
        fb.type === "ok" && "border-medteal/30 bg-medteal-soft/40 text-medteal",
        fb.type === "warn" && "border-amber-med/30 bg-amber-50 text-amber-med",
        fb.type === "danger" && "border-danger-med/30 bg-red-50 text-danger-med",
      )}
    >
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="whitespace-pre-wrap">{fb.text}</p>
      </div>
      {fb.commGaps && fb.commGaps.length > 0 && (
        <p className="mt-1.5 border-t border-current/10 pt-1.5 text-[11px] leading-4 opacity-90">
          人文关怀可关注：{fb.commGaps.join("、")}
        </p>
      )}
    </div>
  );
}

/** 工作台 Sheet 模块（类型定义于此，sheet-host 统一 re-export，避免循环依赖） */
export type SheetModule = "order" | "diagnosis" | "treatment" | "comm" | "report" | null;

export interface SheetCtx {
  sessionId: string;
  disabled: boolean;
  applySnapshot: (res: {
    snapshot?: import("@/lib/client/types").Snapshot;
    tutor?: import("@/lib/domain/types").TutorIntervention | null;
  }) => void;
  /** 流程衔接：告知完成等节点自动打开下一操作面板 */
  openSheet?: (mod: SheetModule) => void;
}

export async function postAction<T extends { snapshot?: import("@/lib/client/types").Snapshot }>(
  sessionId: string,
  path: string,
  body: unknown,
): Promise<T> {
  const res = await fetch(`/api/sessions/${sessionId}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "操作失败");
  return data;
}
