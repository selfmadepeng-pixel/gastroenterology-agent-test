"use client";

// 当前任务栏（中栏 460px）：页面视觉中心
// 任务名/说明/完成条件/三步推理链（渐进披露）→ 情境化操作入口 → 诊疗对话 → 底部双按钮
import { useMemo, useState } from "react";
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Circle, ClipboardList, FlaskConical, Hand,
  HeartPulse, Lightbulb, Loader2, Lock, MessageSquareHeart, Stethoscope, Syringe,
} from "lucide-react";
import type { ActionResponse, Snapshot } from "@/lib/client/types";
import type { TutorIntervention } from "@/lib/domain/types";
import { currentTask } from "@/lib/client/macro-stages";
import { quickQuestionsFor } from "@/lib/client/quick-questions";
import { authHeaders } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { ChatPanel } from "@/components/sim/chat-panel";
import { SourceControlTimeline } from "@/components/clinical/source-control-timeline";
import type { SheetModule } from "./sheet-host";

interface TaskColumnProps {
  sessionId: string;
  snapshot: Snapshot;
  disabled: boolean;
  onApplyAction: (res: { snapshot?: Snapshot; tutor?: TutorIntervention | null }) => void;
  onOpenSheet: (mod: SheetModule) => void;
  /** 宏观阶段已走完 → 进入复盘（页面包层弹确认） */
  onFinish: () => void;
  /** 有新导师干预时唤起导师抽屉 */
  onTutorActivity: (t: TutorIntervention) => void;
  onError: (msg: string) => void;
  /** 外部触发的问诊语句（患者观察栏微交互接线） */
  queuedQuestion?: { text: string; nonce: number } | null;
  /** 请求对话区切入查体模式（查体已融入诊疗对话流，不再使用独立面板） */
  onEnterExamMode: () => void;
  /** 对话区查体模式请求（nonce 变化即触发） */
  examModeRequest?: { nonce: number } | null;
}

// 情境化操作入口：当前环节对应的操作面板（未进入的环节不渲染；查体已融入对话流）
function stageEntry(snapshot: Snapshot): { mod: SheetModule; label: string; icon: typeof Hand; hint: string } | null {
  switch (snapshot.stage) {
    case "workup":
      return { mod: "order", label: "开立与判读检查", icon: FlaskConical, hint: "必查项目 ≥3 项 · 回报后逐条判读" };
    case "diagnosis":
      return { mod: "diagnosis", label: "诊断与严重度分级", icon: Stethoscope, hint: "诊断 → 鉴别 → 严重度分级 → 依据" };
    case "treatment":
      return { mod: "treatment", label: "治疗决策面板", icon: Syringe, hint: "紧迫问题 → 措施优先级 → 复评节点" };
    default:
      return null;
  }
}

export function TaskColumn({
  sessionId, snapshot, disabled, onApplyAction, onOpenSheet, onFinish, onTutorActivity, onError, queuedQuestion,
  onEnterExamMode, examModeRequest,
}: TaskColumnProps) {
  const [hintBusy, setHintBusy] = useState(false);
  const [hintNote, setHintNote] = useState<string | null>(null);
  const [chainOpen, setChainOpen] = useState(false);
  const task = useMemo(() => currentTask(snapshot), [snapshot]);
  const quickQuestions = useMemo(() => quickQuestionsFor(snapshot), [snapshot]);
  const markedIds = useMemo(() => new Set(snapshot.markedMessageIds), [snapshot.markedMessageIds]);
  const entry = stageEntry(snapshot);
  const stageDone = snapshot.stage === "done";

  async function requestHint() {
    if (hintBusy) return;
    setHintBusy(true);
    setHintNote(null);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/hint`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: "{}",
      });
      const data = (await res.json()) as {
        intervention?: TutorIntervention; snapshot?: Snapshot; error?: string; waitMin?: number;
      };
      if (res.status === 429) {
        setHintNote(data.error ?? "导师刚刚给过提示，请先消化当前线索");
        return;
      }
      if (!res.ok || !data.intervention) {
        onError(data.error ?? "申请启发失败，请稍后重试");
        return;
      }
      onApplyAction({ snapshot: data.snapshot, tutor: data.intervention });
      onTutorActivity(data.intervention);
    } catch {
      onError("网络异常，无法申请启发");
    } finally {
      setHintBusy(false);
    }
  }

  async function markEvidence(messageId: string, excerpt: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/sessions/${sessionId}/evidence-marks`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ messageId, excerpt }),
      });
      const data = (await res.json()) as { snapshot?: Snapshot; error?: string };
      if (res.ok && data.snapshot) {
        onApplyAction({ snapshot: data.snapshot });
        return true;
      }
      if (res.status === 409) return true; // 已标记过，视为成功
      onError(data.error ?? "标记证据失败");
      return false;
    } catch {
      onError("网络异常，标记失败");
      return false;
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface">
      {/* 任务头（紧凑）：当前任务 / 完成条件 chips / 推理链折叠摘要 */}
      <header className="border-b border-border px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-baseline gap-2 text-base font-bold leading-6 text-text-primary">
              <span className="shrink-0 text-[11px] font-medium text-text-secondary">当前任务</span>
              {task.name}
            </h2>
            <p className="mt-0.5 truncate text-xs leading-5 text-text-secondary" title={task.desc}>{task.desc}</p>
          </div>
          {/* 医患告知贯穿全程 */}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onOpenSheet("comm")}
            className="hover-lift flex h-8 shrink-0 items-center gap-1 rounded-md border border-border px-2 text-[11px] text-text-secondary hover:border-teal-600/40 hover:text-teal-600 disabled:opacity-50"
          >
            <MessageSquareHeart className="h-3.5 w-3.5" /> 医患告知
          </button>
        </div>

        {/* 完成条件（横向 chips，实时） */}
        <ul className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="完成条件">
          {task.conditions.map((c) => (
            <li
              key={c.label}
              className={cn(
                "flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] leading-none",
                c.done
                  ? "border-teal-600/25 bg-teal-050 font-medium text-teal-600"
                  : "border-border bg-bg-page text-text-secondary",
              )}
            >
              {c.done
                ? <CheckCircle2 className="h-3 w-3 shrink-0" />
                : <Circle className="h-3 w-3 shrink-0 text-slate-300" />}
              {c.label}
            </li>
          ))}
          {/* 推理链折叠开关（跟在条件 chips 之后，单行摘要） */}
          <li>
            <button
              type="button"
              onClick={() => setChainOpen((v) => !v)}
              aria-expanded={chainOpen}
              className="flex h-6 items-center gap-1 rounded-full px-2 text-[11px] text-text-secondary hover:bg-bg-page hover:text-text-primary"
            >
              推理链 {task.steps.filter((s) => s.status === "done").length}/{task.steps.length}
              <ChevronDown className={cn("h-3 w-3 transition-transform duration-150", chainOpen && "rotate-180")} />
            </button>
          </li>
        </ul>

        {/* 三步推理链：默认折叠为一行摘要，展开后显示完整链 */}
        {chainOpen ? (
          <ol className="panel-expand mt-2 border-t border-border/70 pt-2" aria-label="推理链">
            {task.steps.map((st, i) => (
              <li key={st.key} className="flex gap-2.5">
                <span className="flex flex-col items-center">
                  <span className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold",
                    st.status === "done" && "bg-teal-600 text-white",
                    st.status === "current" && "border-2 border-teal-600 text-teal-600",
                    st.status === "todo" && "border border-slate-300 text-slate-400",
                  )}>
                    {st.status === "done" ? <CheckCircle2 className="h-3 w-3" /> : i + 1}
                  </span>
                  {i < task.steps.length - 1 && <span className="w-px flex-1 bg-slate-200" />}
                </span>
                <div className={cn("pb-2", i === task.steps.length - 1 && "pb-0")}>
                  <p className={cn(
                    "text-xs font-medium leading-5",
                    st.status === "current" ? "text-text-primary" : st.status === "done" ? "text-text-secondary" : "text-slate-400",
                  )}>
                    {st.label}
                    {st.status === "current" && (
                      <span className="ml-1.5 rounded-full bg-teal-050 px-1.5 py-0.5 text-[9px] font-semibold text-teal-600">当前步</span>
                    )}
                  </p>
                  {st.status === "current" && st.hint && (
                    <p className="panel-expand text-[11px] leading-4 text-text-secondary">{st.hint}</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-1.5 text-[11px] leading-4 text-text-secondary" aria-label="当前推理步骤">
            {(() => {
              const cur = task.steps.find((s) => s.status === "current");
              const idx = cur ? task.steps.indexOf(cur) : task.steps.length - 1;
              return cur ? `第 ${idx + 1} 步 · ${cur.label}${cur.hint ? ` — ${cur.hint}` : ""}` : "本环节步骤已全部完成";
            })()}
          </p>
        )}

        {/* 情境化操作入口（查体环节：引导到对话区查体模式，与问诊同一对话流） */}
        {snapshot.stage === "exam" && (
          <button
            type="button"
            disabled={disabled}
            onClick={onEnterExamMode}
            className="hover-lift btn-press mt-2 flex min-h-[40px] w-full items-center gap-2 rounded-lg border border-navy-700/20 bg-navy-900/[0.03] px-3 text-left hover:border-teal-600/40 hover:bg-teal-050 disabled:opacity-50"
          >
            <Hand className="h-4 w-4 shrink-0 text-navy-700" strokeWidth={1.8} />
            <span className="flex-1">
              <span className="block text-[13px] font-semibold text-text-primary">在对话区进行查体</span>
              <span className="block text-[10px] text-text-secondary">准备 → 勾选执行 → 结束整理 · 结果插入对话流</span>
            </span>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </button>
        )}

        {/* 情境化操作入口（当前环节的操作面板） */}
        {entry && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onOpenSheet(entry.mod)}
            className="hover-lift btn-press mt-2 flex min-h-[40px] w-full items-center gap-2 rounded-lg border border-navy-700/20 bg-navy-900/[0.03] px-3 text-left hover:border-teal-600/40 hover:bg-teal-050 disabled:opacity-50"
          >
            <entry.icon className="h-4 w-4 shrink-0 text-navy-700" strokeWidth={1.8} />
            <span className="flex-1">
              <span className="block text-[13px] font-semibold text-text-primary">{entry.label}</span>
              <span className="block text-[10px] text-text-secondary">{entry.hint}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-text-secondary" />
          </button>
        )}

        {/* 治疗环节：胆道源控制时间轴 */}
        {snapshot.stage === "treatment" && snapshot.treatments.length > 0 && (
          <div className="panel-expand mt-2 border-t border-border/70 pt-2">
            <SourceControlTimeline treatments={snapshot.treatments} />
          </div>
        )}

        {/* 转归结论卡：治疗定稿复评后常驻显示（好转=青绿"治疗有效"；未好转=琥珀警示） */}
        {snapshot.outcomeNote && (
          <div
            className={cn(
              "panel-expand mt-2 flex items-start gap-2 rounded-lg border px-3 py-2.5",
              snapshot.outcomeNote.recovering
                ? "border-teal-600/30 bg-teal-050"
                : "border-warning/40 bg-warning/10",
            )}
            role="status"
            aria-label="病情转归"
          >
            {snapshot.outcomeNote.recovering ? (
              <HeartPulse className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" strokeWidth={1.8} />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.8} />
            )}
            <div className="min-w-0 flex-1">
              <p className={cn(
                "text-[13px] font-semibold",
                snapshot.outcomeNote.recovering ? "text-teal-600" : "text-warning",
              )}>
                {snapshot.outcomeNote.recovering ? "治疗有效 · 病情好转" : "病情未见好转"}
              </p>
              <p className="mt-0.5 text-[11px] leading-4 text-text-secondary">{snapshot.outcomeNote.text}</p>
            </div>
          </div>
        )}
      </header>

      {/* 诊疗对话（结构化提问 + 自由输入 + 证据标记） */}
      <div className="min-h-0 flex-1">
        <ChatPanel
          sessionId={sessionId}
          dialogue={snapshot.dialogue}
          disabled={disabled}
          onDone={onApplyAction as (res: ActionResponse & { reply?: string; source?: string }) => void}
          onApplyAction={onApplyAction}
          onError={onError}
          quickQuestions={quickQuestions}
          markedIds={markedIds}
          onMarkEvidence={async (m) => markEvidence(m.id, m.content)}
          queuedQuestion={queuedQuestion}
          stage={snapshot.stage}
          exams={snapshot.exams}
          examResults={snapshot.examResults}
          examPrepDone={snapshot.examPrepDone}
          examClosingDone={snapshot.examClosingDone}
          simMinute={snapshot.simMinute}
          examModeRequest={examModeRequest}
        />
      </div>

      {/* 底部：申请启发（次）+ 提交本步（主，220px 青绿实心） */}
      <footer className="border-t border-border px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={disabled || hintBusy}
            onClick={() => void requestHint()}
            className="hover-lift btn-press flex h-[44px] items-center gap-1.5 rounded-md border border-teal-600/40 px-4 text-sm font-medium text-teal-600 hover:bg-teal-050 disabled:opacity-50"
          >
            {hintBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lightbulb className="h-4 w-4" />}
            申请启发
          </button>
          <div className="flex-1" />
          <div className="flex flex-col items-end">
            <button
              type="button"
              disabled={disabled || !!task.blockReason}
              onClick={() => (stageDone ? onFinish() : onOpenSheet("report"))}
              className={cn(
                "btn-press flex h-[44px] w-[220px] items-center justify-center gap-1.5 rounded-md text-sm font-semibold text-white transition",
                task.blockReason ? "cursor-not-allowed bg-slate-300" : "bg-teal-600 hover:bg-teal-600/90",
              )}
              title={task.blockReason ?? undefined}
            >
              {task.blockReason ? <Lock className="h-4 w-4" /> : <ClipboardList className="h-4 w-4" />}
              {task.cta}
            </button>
          </div>
        </div>
        {/* 禁用原因与提示说明（必须保留显示） */}
        {task.blockReason && (
          <p className="mt-2 flex items-center gap-1 text-right text-[11px] font-medium text-warning" role="note">
            <Lock className="h-3 w-3" /> {task.blockReason}
          </p>
        )}
        {hintNote && (
          <p className="mt-2 text-[11px] text-text-secondary" role="note">{hintNote}</p>
        )}
      </footer>
    </div>
  );
}
