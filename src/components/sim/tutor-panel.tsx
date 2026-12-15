"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon, Check, ChevronDown, ChevronUp, Eye, GraduationCap, UserCheck,
} from "lucide-react";
import type { SafetyEvent, TutorIntervention } from "@/lib/domain/types";
import { authHeaders, fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";

const LEVEL_STYLE: Record<number, { label: string; cls: string; border: string; desc: string }> = {
  1: { label: "L1 启发", cls: "bg-medteal-soft/50 text-medteal", border: "border-l-medteal", desc: "启发式提示" },
  2: { label: "L2 聚焦", cls: "bg-amber-50 text-amber-med", border: "border-l-amber-med", desc: "聚焦关键问题" },
  3: { label: "L3 纠偏", cls: "bg-red-50 text-danger-med", border: "border-l-danger-med", desc: "纠偏与阻断" },
};

const REASON_LABEL: Record<string, string> = {
  shock_without_resuscitation: "休克后复苏延误",
  mrcp_delay_risk: "MRCP 等待延误风险",
  no_diagnosis_after_results: "检查回报后未及时诊断",
  no_treatment_after_diagnosis: "诊断后未启动治疗",
  idle_20min: "长时间无关键操作",
  teacher_manual: "教师手动介入",
};

export function TutorPanel({
  sessionId, tutor, safety, latestTutorId,
}: { sessionId: string; tutor: TutorIntervention[]; safety: SafetyEvent[]; latestTutorId?: string | null }) {
  const [collapsed, setCollapsed] = useState(tutor.length === 0 && safety.length === 0);
  const [acking, setAcking] = useState<string | null>(null);
  const [ackLocal, setAckLocal] = useState<Record<string, { viewedAt?: number; adoptedAt?: number }>>({});
  const prevCountRef = useRef(tutor.length + safety.length);

  // 新提示出现 → 自动展开
  useEffect(() => {
    const count = tutor.length + safety.length;
    if (count > prevCountRef.current) setCollapsed(false);
    prevCountRef.current = count;
  }, [tutor.length, safety.length]);

  const ordered = useMemo(() => [...tutor].reverse(), [tutor]);
  const latestLevel = tutor.length > 0 ? tutor[tutor.length - 1].level : null;

  async function ack(t: TutorIntervention, action: "view" | "adopt") {
    if (acking) return;
    setAcking(t.id + action);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/tutor-ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ tutorId: t.id, action }),
      });
      const data = (await res.json()) as { viewedAt?: number | null; adoptedAt?: number | null };
      if (res.ok) {
        setAckLocal((m) => ({
          ...m,
          [t.id]: {
            viewedAt: data.viewedAt ?? m[t.id]?.viewedAt,
            adoptedAt: data.adoptedAt ?? m[t.id]?.adoptedAt,
          },
        }));
      }
    } catch { /* 网络异常时保持本地态 */ } finally {
      setAcking(null);
    }
  }

  // 折叠态：一条状态栏
  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left transition hover:bg-slate-50"
        aria-expanded="false"
      >
        <GraduationCap className="h-4 w-4 text-navy" />
        <span className="text-xs font-medium text-navy">导师提示</span>
        <span className="text-[11px] text-slate-400">
          {tutor.length === 0 && safety.length === 0
            ? "导师正在观察你的操作"
            : `${tutor.length} 条提示 · ${safety.length} 条安全事件`}
        </span>
        {latestLevel !== null && (
          <span className={cn("ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold", LEVEL_STYLE[latestLevel].cls)}>
            {LEVEL_STYLE[latestLevel].label}
          </span>
        )}
        <ChevronDown className="ml-auto h-3.5 w-3.5 text-slate-400" />
      </button>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
        <GraduationCap className="h-4.5 w-4.5 text-navy" />
        <h3 className="text-sm font-semibold text-navy">导师提示</h3>
        <span className="ml-auto text-xs text-slate-400">启发式引导 · 不直接给答案</span>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className="rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-navy"
          aria-label="折叠导师面板"
          aria-expanded="true"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3" aria-live="polite">
        {safety.map((se) => (
          <div key={se.id} className="rounded-lg border border-danger-med/30 border-l-4 border-l-danger-med bg-red-50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-danger-med">
              <AlertOctagon className="h-3.5 w-3.5" /> 安全事件 · {fmtSimTime(se.at)}
            </p>
            <p className="mt-1 text-xs leading-5 text-danger-med/90">{se.title}</p>
            {se.capScore !== undefined && (
              <p className="mt-1 text-[11px] font-medium text-danger-med/70">综合分将封顶 {se.capScore} 分</p>
            )}
          </div>
        ))}
        {ordered.length === 0 && safety.length === 0 && (
          <p className="px-2 py-6 text-center text-xs leading-5 text-slate-400">
            导师正在观察你的操作。
            <br />
            遇到风险决策或流程停滞时会给出提示。
          </p>
        )}
        {ordered.map((t) => {
          const st = LEVEL_STYLE[t.level];
          const local = ackLocal[t.id];
          const viewedAt = local?.viewedAt ?? t.viewedAt;
          const adoptedAt = local?.adoptedAt ?? t.adoptedAt;
          return (
            <div
              key={t.id}
              className={cn(
                "rounded-lg border border-slate-200 border-l-4 bg-white p-3",
                st.border,
                t.id === latestTutorId && "ring-2 ring-navy/20",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", st.cls)}>{st.label}</span>
                <span className="font-mono text-[11px] text-slate-400">{fmtSimTime(t.at)}</span>
              </div>
              {/* 触发原因 + 来源 */}
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                <span>触发：{REASON_LABEL[t.reasonCode] ?? t.reasonCode}</span>
                {t.source === "teacher" && (
                  <span className="flex items-center gap-0.5 font-medium text-navy">
                    <UserCheck className="h-3 w-3" /> 教师介入{t.teacherName ? ` · ${t.teacherName}` : ""}
                  </span>
                )}
                {t.source === "template" && <span>AI 暂不可用 · 系统兜底</span>}
              </p>
              <p className="mt-1.5 text-xs leading-5 text-slate-700">{t.message}</p>
              {/* 查看 / 采纳 状态与操作 */}
              <div className="mt-2 flex items-center gap-2 border-t border-slate-100 pt-2">
                {viewedAt !== undefined ? (
                  <span className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Eye className="h-3 w-3" /> 已查看 {fmtSimTime(viewedAt)}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={acking !== null}
                    onClick={() => void ack(t, "view")}
                    className="flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500 transition hover:border-medteal/40 hover:text-medteal disabled:opacity-50"
                  >
                    <Eye className="h-3 w-3" /> 标记已查看
                  </button>
                )}
                {adoptedAt !== undefined ? (
                  <span className="flex items-center gap-1 text-[10px] font-medium text-medteal">
                    <Check className="h-3 w-3" /> 已采纳 {fmtSimTime(adoptedAt)}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={acking !== null}
                    onClick={() => void ack(t, "adopt")}
                    className="flex items-center gap-1 rounded border border-medteal/30 px-1.5 py-0.5 text-[10px] text-medteal transition hover:bg-medteal-soft/40 disabled:opacity-50"
                  >
                    <Check className="h-3 w-3" /> 采纳此建议
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
