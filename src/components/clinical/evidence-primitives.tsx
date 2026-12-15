"use client";

// 证据体系基础组件：EvidenceSourceTag / SeverityBadge / ClinicalConflictAlert
import {
  Activity, Bookmark, FlaskConical, Hand, MessageSquareHeart, MessageSquareQuote,
  Scan, ScrollText, Syringe, TriangleAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ---------- EvidenceSourceTag · 证据来源标签 ----------
export type EvidenceSource =
  | "患者陈述" | "家属陈述" | "查体" | "检验" | "影像" | "治疗" | "告知" | "记录" | "病程变化" | "学生标记";

const SOURCE_ICON: Record<EvidenceSource, typeof FlaskConical> = {
  患者陈述: MessageSquareQuote,
  家属陈述: MessageSquareQuote,
  查体: Hand,
  检验: FlaskConical,
  影像: Scan,
  治疗: Syringe,
  告知: MessageSquareHeart,
  记录: ScrollText,
  病程变化: Activity,
  学生标记: Bookmark,
};

export function EvidenceSourceTag({ source, className }: { source: EvidenceSource; className?: string }) {
  const Icon = SOURCE_ICON[source];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded border border-border bg-bg-page px-1 py-px text-[9px] leading-3.5 text-text-secondary",
        className,
      )}
    >
      <Icon className="h-2.5 w-2.5" />
      {source}
    </span>
  );
}

// ---------- SeverityBadge · AOSC 严重度等级标签（TG18） ----------
export type SeverityGrade = "I" | "II" | "III";

const SEVERITY_META: Record<SeverityGrade, { label: string; cls: string; dot: string }> = {
  I: { label: "轻度（Grade I）", cls: "border-success/40 bg-success/5 text-success", dot: "bg-success" },
  II: { label: "中度（Grade II）", cls: "border-warning/40 bg-warning/5 text-warning", dot: "bg-warning" },
  III: { label: "重度（Grade III）", cls: "border-danger/40 bg-danger/5 text-danger", dot: "bg-danger" },
};

export function SeverityBadge({ grade, source }: { grade: SeverityGrade | null; source?: string }) {
  if (!grade) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-border px-2 py-1 text-[11px] text-text-secondary">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
        严重度未分级
      </span>
    );
  }
  const meta = SEVERITY_META[grade];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold", meta.cls)}
      title={source ? `分级依据：${source}` : "TG18 急性胆管炎严重度分级"}>
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      TG18 {meta.label}
    </span>
  );
}

// ---------- ClinicalConflictAlert · 矛盾证据提示（琥珀，非安全事件） ----------
export function ClinicalConflictAlert({
  title, items, action,
}: {
  title: string;
  items: string[];
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="rounded-md border border-warning/30 border-l-[3px] border-l-warning bg-warning/5 px-3 py-2.5" role="alert">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-warning">
        <TriangleAlert className="h-3.5 w-3.5" />
        {title}
      </p>
      <ul className="mt-1.5 space-y-1">
        {items.map((it) => (
          <li key={it} className="text-[11px] leading-4 text-text-primary/80">{it}</li>
        ))}
      </ul>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="hover-lift btn-press mt-2 rounded border border-warning/40 bg-surface px-2 py-0.5 text-[10px] font-medium text-warning hover:bg-warning/10"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
