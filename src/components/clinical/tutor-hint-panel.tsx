"use client";

// TutorHintPanel · 导师启发提示面板（右侧抽屉形态）
// 智能感表达：任务状态点 / 触发原因 / 风险提示 / 启发式问题 / 知识库来源
// 不提供"正确答案"按钮；三级介入分色左边框。
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertOctagon, ArrowRight, BookOpen, Check, Eye, GraduationCap, UserCheck,
} from "lucide-react";
import type { SafetyEvent, TutorIntervention } from "@/lib/domain/types";
import { authHeaders, fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";

const LEVEL_STYLE: Record<number, { label: string; cls: string; border: string }> = {
  1: { label: "L1 启发", cls: "bg-teal-050 text-teal-600", border: "border-l-teal-600" },
  2: { label: "L2 聚焦", cls: "bg-warning/10 text-warning", border: "border-l-warning" },
  3: { label: "L3 纠偏", cls: "bg-danger/10 text-danger", border: "border-l-danger" },
};

const REASON_LABEL: Record<string, string> = {
  shock_without_resuscitation: "休克后复苏延误",
  mrcp_delay_risk: "MRCP 等待延误风险",
  no_diagnosis_after_results: "检查回报后未及时诊断",
  no_treatment_after_diagnosis: "诊断后未启动治疗",
  idle_20min: "长时间无关键操作",
  repeated_question: "重复提问已覆盖话题",
  teacher_manual: "教师手动介入",
  student_request: "学生申请启发",
};

export function TutorHintPanel({
  sessionId, tutor, safety, latestTutorId, taskLabel, onClose,
}: {
  sessionId: string;
  tutor: TutorIntervention[];
  safety: SafetyEvent[];
  latestTutorId?: string | null;
  /** 当前任务名（状态点旁展示） */
  taskLabel?: string;
  onClose?: () => void;
}) {
  const router = useRouter();
  const [acking, setAcking] = useState<string | null>(null);
  const [ackLocal, setAckLocal] = useState<Record<string, { viewedAt?: number; adoptedAt?: number }>>({});
  const ordered = [...tutor].reverse();
  const observing = tutor.length === 0 && safety.length === 0;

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

  return (
    <div className="flex h-full flex-col bg-surface">
      {/* 头部：状态点 + 当前任务 */}
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <span className={cn("status-breathe h-2 w-2 rounded-full", observing ? "bg-teal-500" : "bg-warning")} />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
            <GraduationCap className="h-4 w-4 text-navy-700" /> 导师启发
          </p>
          <p className="truncate text-[10px] text-text-secondary">
            {observing ? "导师正在观察你的操作" : taskLabel ? `当前任务 · ${taskLabel}` : "启发式引导 · 不直接给答案"}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="hover-lift ml-auto rounded-md border border-border px-2 py-1 text-[11px] text-text-secondary hover:text-text-primary"
          >
            回到任务
          </button>
        )}
      </div>

      <div className="thin-scroll flex-1 space-y-2.5 overflow-y-auto p-3" aria-live="polite">
        {/* 风险提示（安全事件） */}
        {safety.map((se) => (
          <div key={se.id} className="rounded-lg border border-danger/30 border-l-4 border-l-danger bg-danger/5 p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-danger">
              <AlertOctagon className="h-3.5 w-3.5" /> 安全事件 · {fmtSimTime(se.at)}
            </p>
            <p className="mt-1 text-xs leading-5 text-danger/90">{se.title}</p>
            {se.capScore !== undefined && (
              <p className="mt-1 text-[11px] font-medium text-danger/70">综合分将封顶 {se.capScore} 分</p>
            )}
          </div>
        ))}

        {observing && (
          <div className="px-2 py-6 text-center">
            <p className="text-xs leading-5 text-text-secondary">
              导师正在观察你的操作。
              <br />
              遇到风险决策或流程停滞时会给出启发式提示；
              <br />
              你也可以随时点击"申请启发"。
            </p>
          </div>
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
                "rounded-lg border border-border border-l-4 bg-surface p-3",
                st.border,
                t.id === latestTutorId && "panel-expand ring-2 ring-navy-700/20",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", st.cls)}>{st.label}</span>
                <span className="font-mono text-[11px] text-text-secondary/70">{fmtSimTime(t.at)}</span>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-text-secondary">
                <span>触发：{REASON_LABEL[t.reasonCode] ?? t.reasonCode}</span>
                {t.source === "teacher" && (
                  <span className="flex items-center gap-0.5 font-medium text-navy-700">
                    <UserCheck className="h-3 w-3" /> 教师介入{t.teacherName ? ` · ${t.teacherName}` : ""}
                  </span>
                )}
                {t.source === "template" && <span>AI 暂不可用 · 系统兜底</span>}
              </p>
              <p className="mt-1.5 text-xs leading-5 text-text-primary/90">{t.message}</p>
              {/* 操作：查看/采纳 + 知识库来源（不给答案） */}
              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/70 pt-2">
                {viewedAt !== undefined ? (
                  <span className="flex items-center gap-1 text-[10px] text-text-secondary">
                    <Eye className="h-3 w-3" /> 已查看 {fmtSimTime(viewedAt)}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={acking !== null}
                    onClick={() => void ack(t, "view")}
                    className="hover-lift flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px] text-text-secondary hover:border-teal-600/40 hover:text-teal-600 disabled:opacity-50"
                  >
                    <Eye className="h-3 w-3" /> 标记已查看
                  </button>
                )}
                {adoptedAt !== undefined ? (
                  <span className="flex items-center gap-1 text-[10px] font-medium text-teal-600">
                    <Check className="h-3 w-3" /> 已采纳 {fmtSimTime(adoptedAt)}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={acking !== null}
                    onClick={() => void ack(t, "adopt")}
                    className="hover-lift flex items-center gap-1 rounded border border-teal-600/30 px-1.5 py-0.5 text-[10px] text-teal-600 hover:bg-teal-050 disabled:opacity-50"
                  >
                    <Check className="h-3 w-3" /> 采纳此建议
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => router.push("/student/knowledge")}
                  className="hover-lift ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-navy-700 hover:bg-navy-900/5"
                >
                  <BookOpen className="h-3 w-3" /> 查看相关知识点 <ArrowRight className="h-2.5 w-2.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
