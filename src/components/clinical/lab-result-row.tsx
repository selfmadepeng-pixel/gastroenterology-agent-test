"use client";

// 实验室/检查结果结构化展示原语：
// ORDER_GROUP_ORDER 六组分组常量 · LabFlagBadge 五态徽章（图标+文字+颜色）· AnalyteLine 指标行 · LabResultRow 结果行
import { AlertOctagon, ArrowDown, ArrowUp, CheckCheck, CheckCircle2, Clock3 } from "lucide-react";
import { fmtSimTime } from "@/lib/client/api";
import type { AnalyteFlag, OrderAnalyte, OrderGroup, SnapshotOrder } from "@/lib/client/types";
import { cn } from "@/lib/utils";

/** 检查结果分组（固定顺序；肾功能无源数据时由展示层跳过空组） */
export const ORDER_GROUP_ORDER: { key: OrderGroup; label: string }[] = [
  { key: "blood", label: "血常规" },
  { key: "liver", label: "肝功能" },
  { key: "coagulation", label: "凝血功能" },
  { key: "renal", label: "肾功能" },
  { key: "inflammation", label: "炎症与灌注指标" },
  { key: "imaging", label: "影像学检查" },
  { key: "other", label: "其他检查" },
];

const FLAG_META: Record<AnalyteFlag, { label: string; Icon: typeof ArrowUp; cls: string }> = {
  normal: { label: "正常", Icon: CheckCircle2, cls: "border-teal-600/30 bg-teal-050 text-teal-600" },
  high: { label: "升高", Icon: ArrowUp, cls: "border-warning/40 bg-warning/10 text-warning" },
  low: { label: "降低", Icon: ArrowDown, cls: "border-warning/40 bg-warning/10 text-warning" },
  critical: { label: "危急", Icon: AlertOctagon, cls: "border-danger/40 bg-danger/10 text-danger" },
};

/** 五态异常状态徽章：正常/升高/降低/危急/未回报（图标＋文字＋颜色） */
export function LabFlagBadge({ flag, pending = false, size = "md" }: {
  flag?: AnalyteFlag;
  pending?: boolean;
  size?: "sm" | "md";
}) {
  const meta = pending || !flag
    ? { label: "未回报", Icon: Clock3, cls: "border-border bg-bg-page text-text-secondary" }
    : FLAG_META[flag];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded border font-medium",
        size === "sm" ? "px-1 py-px text-[9px]" : "px-1.5 py-0.5 text-[10px]",
        meta.cls,
      )}
      aria-label={`异常状态：${meta.label}`}
    >
      <meta.Icon className={size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3"} aria-hidden />
      {meta.label}
    </span>
  );
}

/** 单项检测指标行：项目名称 | 数值+单位(mono) | 参考范围 | 状态徽章；单位可缺失（如 pH 无量纲） */
export function AnalyteLine({ a, compact = false }: { a: OrderAnalyte; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2", compact ? "text-[10px]" : "text-xs")}>
      <span className={cn("min-w-0 flex-1 truncate text-text-secondary", compact && "basis-2/5")} title={a.name}>
        {a.name}
      </span>
      <span className={cn(
        "shrink-0 font-mono font-semibold tabular-nums",
        a.flag === "critical" ? "text-danger" : a.flag === "high" || a.flag === "low" ? "text-warning" : "text-text-primary",
      )}>
        {a.value === null ? "—" : a.value}
        {a.unit && <span className="ml-0.5 font-normal text-text-secondary">{a.unit}</span>}
      </span>
      <span className="hidden shrink-0 font-mono text-text-secondary/60 sm:inline" title="参考范围">
        {a.refRange ?? "—"}
      </span>
      <LabFlagBadge flag={a.flag} pending={a.value === null} size="sm" />
    </div>
  );
}

/** 结果行（证据栏窄版）：名称/优先级/回报时间与来源 + 结构化指标或描述文本 + 未回报态 + 判读动作 */
export function LabResultRow({
  order, onView, priorityLabel, disabled,
}: {
  order: SnapshotOrder;
  onView?: () => void;
  priorityLabel?: { label: string; cls: string };
  disabled?: boolean;
}) {
  const { name, released, etaMin, viewed, releasedAt, result, source, analytes, secondReleased, secondResult, secondAnalytes } = order;
  return (
    <div className={cn(
      "border-b border-border/70 px-3 py-2.5 last:border-b-0",
      !viewed && released && "bg-teal-050/50",
    )}>
      <div className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
            <span className="truncate">{name}</span>
            {priorityLabel && (
              <span className={cn("shrink-0 rounded border px-1 py-px text-[9px]", priorityLabel.cls)}>
                {priorityLabel.label}
              </span>
            )}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[9px] text-text-secondary/70">
            <span className="truncate">{source}</span>
            {released && releasedAt !== undefined && (
              <span className="shrink-0 font-mono">回报 T+{fmtSimTime(releasedAt)}</span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {!released && <LabFlagBadge pending size="sm" />}
          {released && (
            viewed ? (
              <span className="flex items-center gap-0.5 text-[10px] text-teal-600">
                <CheckCheck className="h-3 w-3" /> 已判读
              </span>
            ) : (
              <button
                type="button"
                onClick={onView}
                disabled={disabled}
                className="hover-lift btn-press rounded border border-teal-600/40 bg-teal-050 px-2 py-0.5 text-[10px] font-medium text-teal-600 hover:bg-teal-600/10 disabled:opacity-50"
              >
                判读
              </button>
            )
          )}
        </div>
      </div>
      {released ? (
        <div className="mt-1.5 space-y-1">
          {analytes && analytes.length > 0 && (
            <div className="space-y-1 rounded-md border border-border/60 bg-bg-page/60 px-2 py-1.5">
              {analytes.map((a) => <AnalyteLine key={a.name} a={a} compact />)}
            </div>
          )}
          {(!analytes || analytes.length === 0) && result && (
            <p className="font-mono text-[11px] leading-4 text-text-secondary">{result}</p>
          )}
          {secondReleased && (secondResult || (secondAnalytes && secondAnalytes.length > 0)) && (
            <div className="rounded-md border border-warning/30 bg-warning/5 px-2 py-1.5">
              <p className="mb-1 text-[9px] font-semibold text-warning">二次回报</p>
              {secondAnalytes && secondAnalytes.length > 0 ? (
                <div className="space-y-1">
                  {secondAnalytes.map((a) => <AnalyteLine key={a.name} a={a} compact />)}
                </div>
              ) : (
                <p className="font-mono text-[11px] leading-4 text-text-secondary">{secondResult}</p>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="mt-1 flex items-center gap-1 text-[11px] text-text-secondary">
          <Clock3 className="h-3 w-3" /> 等待回报{etaMin > 0 ? ` · 约 ${etaMin} 分钟` : ""}
        </p>
      )}
    </div>
  );
}
