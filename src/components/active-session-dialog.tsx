// 跨病例冲突确认弹窗：学生有进行中的其他病例推演时，选择"继续旧推演"或"结束后开始新病例"
"use client";

import { AlertTriangle, Loader2, PlayCircle } from "lucide-react";
import { fmtSimTime } from "@/lib/client/api";
import type { SessionConflict } from "@/lib/client/start-session";

export function ActiveSessionDialog({
  conflict,
  busy,
  onResume,
  onAbandon,
  onClose,
}: {
  conflict: SessionConflict;
  busy: boolean;
  onResume: () => void;
  onAbandon: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/40 p-4" role="dialog" aria-modal="true" aria-labelledby="asd-title">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-float">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50">
            <AlertTriangle className="h-5 w-5 text-amber-med" />
          </span>
          <div>
            <h2 id="asd-title" className="text-base font-semibold text-text-primary">有进行中的推演</h2>
            <p className="mt-1.5 text-sm leading-6 text-text-secondary">
              你正在推演《{conflict.activeCaseTitle}》（进行至 {fmtSimTime(conflict.simMinute)}）。
              同一时间只能进行一个病例的模拟诊疗——开始新病例将<strong className="text-text-primary">结束当前推演且不计入成绩</strong>。
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onResume}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 text-sm font-semibold text-white transition-colors hover:bg-teal-500 disabled:opacity-50"
          >
            <PlayCircle className="h-4 w-4" /> 继续当前推演
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onAbandon}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-danger-med/40 text-sm font-medium text-danger-med transition-colors hover:bg-red-50 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            结束当前推演，开始新病例
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 w-full rounded-lg text-sm text-text-secondary transition-colors hover:bg-muted"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
