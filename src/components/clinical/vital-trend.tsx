"use client";

// VitalTrend · 生命体征微型趋势（当前值 + 较上次变化 + 正常范围 + 异常三要素表达）
import { ArrowDownRight, ArrowUpRight, Minus, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export function VitalTrend({
  label, unit, current, prev, range, abnormal, danger, digits = 0,
}: {
  label: string;
  unit: string;
  current: number;
  prev?: number | null;
  /** 正常范围文本，如 "36.3–37.2" */
  range: string;
  /** 异常（琥珀） */
  abnormal?: boolean;
  /** 危急（红，仅真实风险） */
  danger?: boolean;
  digits?: number;
}) {
  const delta = prev !== null && prev !== undefined ? current - prev : null;
  const tone = danger ? "text-danger" : abnormal ? "text-warning" : "text-text-primary";
  return (
    <div
      className={cn(
        "rounded-md border px-2.5 py-2",
        danger ? "border-danger/40 bg-danger/5" : abnormal ? "border-warning/30 bg-warning/5" : "border-border bg-surface",
      )}
      title={`${label} 正常范围 ${range}${unit ? ` ${unit}` : ""}`}
    >
      <p className="flex items-center gap-1 text-[10px] text-text-secondary">
        {label}
        {(abnormal || danger) && (
          <span className={cn("flex items-center gap-0.5 font-medium", tone)}>
            <TriangleAlert className="h-3 w-3" />
            {danger ? "危急" : "异常"}
          </span>
        )}
        <span className="ml-auto font-mono text-[9px] text-text-secondary/70">{range}</span>
      </p>
      <p className={cn("mt-0.5 flex items-baseline gap-1 font-mono", tone)}>
        <span className="text-lg font-semibold tabular-nums">{current.toFixed(digits)}</span>
        <span className="text-[10px] text-text-secondary">{unit}</span>
        {delta !== null && (
          <span
            className={cn(
              "ml-auto flex items-center text-[10px] tabular-nums",
              Math.abs(delta) < 0.01 ? "text-text-secondary" : delta > 0 ? "text-warning" : "text-teal-600",
            )}
            aria-label={`较上次${delta > 0 ? "上升" : delta < 0 ? "下降" : "持平"}`}
          >
            {Math.abs(delta) < 0.01 ? <Minus className="h-3 w-3" /> : delta > 0
              ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {Math.abs(delta) >= 0.01 && Math.abs(delta).toFixed(digits)}
          </span>
        )}
      </p>
    </div>
  );
}
