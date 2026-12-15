"use client";

import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import type { Vitals } from "@/lib/domain/types";
import { fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";

interface VitalItem {
  key: keyof Vitals;
  label: string;
  unit: string;
  tone: "ok" | "warn" | "crit";
  abnormalText: string | null; // 异常文字说明（不能仅靠颜色判断）
  decimals: number;
  /** 趋势方向中"向好"的方向：up=升高好，down=降低好，null=中性 */
  goodDir: "up" | "down" | null;
  format?: (v: Vitals) => string;
  deltaOf?: (cur: Vitals, prev: Vitals) => number;
}

const TONE_TEXT: Record<"ok" | "warn" | "crit", string> = {
  ok: "text-emerald-300",
  warn: "text-amber-300",
  crit: "text-red-400",
};

function buildItems(v: Vitals): VitalItem[] {
  return [
    {
      key: "tempC", label: "体温", unit: "℃", decimals: 1, goodDir: "down",
      tone: v.tempC >= 38 ? "warn" : "ok",
      abnormalText: v.tempC >= 39 ? "高热" : v.tempC >= 38 ? "发热" : null,
    },
    {
      key: "hr", label: "心率", unit: "bpm", decimals: 0, goodDir: "down",
      tone: v.hr >= 120 ? "crit" : v.hr >= 100 ? "warn" : "ok",
      abnormalText: v.hr >= 120 ? "心动过速" : v.hr >= 100 ? "心率偏快" : null,
    },
    {
      key: "sbp", label: "血压", unit: "mmHg", decimals: 0, goodDir: "up",
      tone: v.sbp < 90 ? "crit" : v.sbp < 100 ? "warn" : "ok",
      abnormalText: v.sbp < 90 ? "低血压·休克" : v.sbp < 100 ? "血压偏低" : null,
      format: (x) => `${Math.round(x.sbp)}/${Math.round(x.dbp)}`,
      deltaOf: (cur, prev) => Math.round(cur.sbp - prev.sbp),
    },
    {
      key: "rr", label: "呼吸", unit: "/min", decimals: 0, goodDir: "down",
      tone: v.rr >= 24 ? "warn" : "ok",
      abnormalText: v.rr >= 24 ? "呼吸急促" : null,
    },
    {
      key: "spo2", label: "SpO₂", unit: "%", decimals: 0, goodDir: "up",
      tone: v.spo2 < 93 ? "crit" : v.spo2 < 95 ? "warn" : "ok",
      abnormalText: v.spo2 < 93 ? "低氧血症" : v.spo2 < 95 ? "血氧偏低" : null,
    },
    {
      key: "gcs", label: "GCS", unit: "", decimals: 0, goodDir: "up",
      tone: v.gcs < 13 ? "crit" : v.gcs < 15 ? "warn" : "ok",
      abnormalText: v.gcs < 13 ? "意识障碍" : v.gcs < 15 ? "意识淡漠" : null,
    },
    {
      key: "urineMlH", label: "尿量", unit: "ml/h", decimals: 0, goodDir: "up",
      tone: v.urineMlH < 30 ? "crit" : v.urineMlH < 50 ? "warn" : "ok",
      abnormalText: v.urineMlH < 30 ? "少尿" : v.urineMlH < 50 ? "尿量偏少" : null,
    },
  ];
}

function TrendIndicator({ delta, goodDir, unit }: { delta: number; goodDir: "up" | "down" | null; unit: string }) {
  if (Math.abs(delta) < 0.05) {
    return (
      <span className="flex items-center justify-center gap-0.5 text-[9px] text-white/35">
        <Minus className="h-2.5 w-2.5" /> 持平
      </span>
    );
  }
  const up = delta > 0;
  // 趋势是否向好（决定颜色，方向与好坏都给出）
  const improving = goodDir === null ? null : (up ? goodDir === "up" : goodDir === "down");
  const Icon = up ? ArrowUp : ArrowDown;
  const abs = Math.abs(delta);
  const text = `${up ? "+" : "−"}${abs >= 10 ? Math.round(abs) : abs.toFixed(1)}${unit ? ` ${unit}` : ""}`;
  return (
    <span
      className={cn(
        "flex items-center justify-center gap-0.5 text-[9px]",
        improving === true && "text-emerald-300/90",
        improving === false && "text-red-300/90",
        improving === null && "text-white/45",
      )}
    >
      <Icon className="h-2.5 w-2.5" />
      {text}
    </span>
  );
}

export function VitalsStrip({
  vitals, prevVitals, updatedAt, shock,
}: { vitals: Vitals; prevVitals: Vitals | null; updatedAt: number; shock: boolean }) {
  const items = buildItems(vitals);

  return (
    <div
      className={cn("relative overflow-hidden rounded-xl bg-navy-deep text-white", shock && "ring-2 ring-danger-med/70")}
      aria-live="polite"
      aria-label="生命体征监护"
    >
      <div className="bg-monitor-grid pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative flex items-center justify-between border-b border-white/10 px-4 py-1.5">
        <span className="flex items-center gap-2 text-[11px] tracking-widest text-white/50">
          <span className={cn("h-1.5 w-1.5 rounded-full", shock ? "animate-pulse bg-danger-med" : "bg-medteal-soft")} />
          BEDSIDE MONITOR · BED 03
        </span>
        <span className="flex items-center gap-3">
          <span className="font-mono text-[10px] text-white/40">
            更新于 {fmtSimTime(updatedAt)}
          </span>
          {shock && (
            <span className="animate-pulse text-[11px] font-bold tracking-widest text-red-400">SEPTIC SHOCK</span>
          )}
        </span>
      </div>
      {/* 手机端 4 列两行，平板以上 8 列一行 */}
      <div className="relative grid grid-cols-4 divide-x divide-white/5 sm:grid-cols-8">
        {items.map((it) => {
          const delta = prevVitals ? (it.deltaOf ? it.deltaOf(vitals, prevVitals) : vitals[it.key] - prevVitals[it.key]) : 0;
          return (
            <div key={it.label} className="px-2 py-2 text-center">
              <p className="text-[10px] tracking-wider text-white/45">{it.label}</p>
              <p className={cn("mt-0.5 font-mono text-lg font-semibold leading-none tabular-nums", TONE_TEXT[it.tone], it.tone === "crit" && "animate-pulse")}>
                {it.format ? it.format(vitals) : vitals[it.key].toFixed(it.decimals)}
              </p>
              <p className="mt-0.5 text-[9px] text-white/35">{it.unit || " "}</p>
              {/* 趋势 + 变化值 */}
              {prevVitals
                ? <TrendIndicator delta={delta} goodDir={it.goodDir} unit={it.key === "sbp" ? "" : it.unit} />
                : <span className="block text-[9px] text-white/25">基线</span>}
              {/* 异常文字（颜色之外的冗余表达） */}
              <p className={cn(
                "mt-0.5 h-3 text-[9px] leading-3",
                it.abnormalText ? (it.tone === "crit" ? "font-semibold text-red-300" : "text-amber-300/90") : "text-transparent",
              )}>
                {it.abnormalText ?? "·"}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
