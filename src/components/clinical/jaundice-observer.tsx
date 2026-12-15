"use client";

// JaundiceObserver · 黄疸观察控件（巩膜／皮肤切换 + 四级状态）
import { Eye, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

export type JaundiceState = "unobserved" | "none" | "suspected" | "obvious";

export const JAUNDICE_STATE_META: Record<JaundiceState, { label: string; cls: string; dot: string }> = {
  unobserved: { label: "未观察", cls: "text-text-secondary border-border bg-surface", dot: "bg-slate-300" },
  none: { label: "无明显黄染", cls: "text-success border-success/40 bg-success/5", dot: "bg-success" },
  suspected: { label: "可疑黄染", cls: "text-warning border-warning/40 bg-warning/5", dot: "bg-warning" },
  obvious: { label: "明显黄染", cls: "text-warning border-warning/50 bg-warning/10", dot: "bg-warning" },
};

export function JaundiceObserver({
  site,
  onSiteChange,
  scleraState,
  skinState,
  action,
}: {
  site: "sclera" | "skin";
  onSiteChange: (s: "sclera" | "skin") => void;
  scleraState: JaundiceState;
  skinState: JaundiceState;
  /** 观察操作入口（执行真实查体项目） */
  action?: { label: string; onClick: () => void; disabled?: boolean; hint?: string };
}) {
  const state = site === "sclera" ? scleraState : skinState;
  const meta = JAUNDICE_STATE_META[state];
  return (
    <div>
      {/* 巩膜／皮肤切换 */}
      <div className="flex rounded-md border border-border p-0.5" role="tablist" aria-label="黄疸观察部位">
        {([
          ["sclera", "巩膜", Eye],
          ["skin", "皮肤", UserRound],
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={site === key}
            onClick={() => onSiteChange(key)}
            className={cn(
              "hover-lift flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded px-2 text-xs",
              site === key ? "bg-navy-900 text-white" : "text-text-secondary hover:text-text-primary",
            )}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>
      {/* 状态：图标 + 文字 + 颜色 */}
      <div className={cn("mt-2 flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs font-medium", meta.cls)}>
        <span className={cn("h-2 w-2 rounded-full", meta.dot)} />
        {meta.label}
        {action && state === "unobserved" && (
          <button
            type="button"
            onClick={action.onClick}
            disabled={action.disabled}
            className="hover-lift btn-press ml-auto rounded border border-teal-600/40 bg-teal-050 px-2 py-0.5 text-[11px] text-teal-600 hover:bg-teal-600/10 disabled:opacity-50"
          >
            {action.label}
          </button>
        )}
      </div>
      {action?.hint && state === "unobserved" && (
        <p className="mt-1 text-[10px] leading-4 text-text-secondary">{action.hint}</p>
      )}
    </div>
  );
}
