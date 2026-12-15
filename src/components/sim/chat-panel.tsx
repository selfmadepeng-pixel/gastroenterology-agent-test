"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark, BookmarkCheck, ClipboardCheck, ClipboardList, Hand, Loader2, Lock, MessagesSquare,
  MessageSquareReply, Send, UserRound, Users, X,
} from "lucide-react";
import type { DialogueMessage, TutorIntervention } from "@/lib/domain/types";
import type { ActionResponse, Snapshot, SnapshotExam } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { authHeaders, fmtSimTime } from "@/lib/client/api";
import { Button } from "@/components/ui/button";
import { ExamComposer, ExamRecordCard, groupExamRecords, type ExamStreamNote } from "./exam-composer";

interface ChatPanelProps {
  sessionId: string;
  dialogue: DialogueMessage[];
  disabled: boolean;
  onDone: (res: ActionResponse & { reply?: string; source?: string }) => void;
  /** 查体等结构化动作后的快照写回（与 onDone 同语义，参数为可选快照） */
  onApplyAction: (res: { snapshot?: Snapshot; tutor?: TutorIntervention | null }) => void;
  onError: (msg: string) => void;
  /** 当前任务相关的快捷提问（3-5 项） */
  quickQuestions?: string[];
  /** 已被标记为证据的消息 id */
  markedIds?: ReadonlySet<string>;
  /** 标记为证据（真实后端调用），返回是否成功 */
  onMarkEvidence?: (m: DialogueMessage) => Promise<boolean>;
  /** 外部触发的问诊语句（腹痛定位图/尿色便色色阶等微交互接线） */
  queuedQuestion?: { text: string; nonce: number } | null;
  /** 当前环节（查体模式仅在 exam 环节开放） */
  stage: Snapshot["stage"];
  /** 查体目录与进度（查体模式操作台） */
  exams: SnapshotExam[];
  examResults: Snapshot["examResults"];
  examPrepDone: boolean;
  examClosingDone: boolean;
  simMinute: number;
  /** 外部请求切入查体模式（任务栏情境化入口 / 患者观察栏"去查体"） */
  examModeRequest?: { nonce: number } | null;
}

const ROLE_META: Record<string, { label: string; bubble: string; align: "left" | "right" }> = {
  student: { label: "你", bubble: "bg-navy text-white", align: "right" },
  patient: { label: "患者 · 张秀兰", bubble: "bg-white border border-slate-200", align: "left" },
  family: { label: "家属 · 女儿", bubble: "bg-medteal-soft/50 border border-medteal/20", align: "left" },
  tutor: { label: "导师", bubble: "bg-amber-50 border border-amber-med/20", align: "left" },
  system: { label: "系统", bubble: "bg-slate-100 text-slate-500", align: "left" },
};

// 问诊计划（空状态引导，仅描述病史结构，不含本病例症状指向）
const INQUIRY_PLAN = [
  { key: "chief", label: "主诉", hint: "本次就诊最主要的症状与持续时间" },
  { key: "hpi", label: "现病史", hint: "起病、诱因、演变、诊治经过" },
  { key: "accomp", label: "伴随症状", hint: "体温变化、皮肤尿色变化、消化道表现等" },
  { key: "past", label: "既往史", hint: "既往疾病、手术外伤、慢病与住院史" },
  { key: "med", label: "用药史", hint: "院外自行用药、长期服药、近期抗生素" },
  { key: "allergy", label: "过敏史", hint: "药物/食物过敏及反应表现" },
  { key: "family", label: "家族史", hint: "类似疾病与遗传相关疾病" },
  { key: "social", label: "社会心理信息", hint: "饮食作息、烟酒、心理状态与顾虑" },
];

// 角色可访问信息范围（切换时明确展示）
const ACTOR_SCOPE: Record<"patient" | "family", { name: string; relation: string; scope: string }> = {
  patient: {
    name: "张秀兰",
    relation: "患者本人",
    scope: "可述症状与主观感受、现病史、既往史、用药与过敏史；病情危重时表达可能模糊",
  },
  family: {
    name: "女儿",
    relation: "患者之女（陪护）",
    scope: "可补充既往史、长期用药、院外经过、家族史与社会心理信息；无法代述患者当下感受",
  },
};

// 对话流条目：问诊消息 / 查体记录卡 / 瞬态注入（患者反应、步骤提示）
type StreamItem =
  | { kind: "msg"; at: number; seq: number; m: DialogueMessage }
  | { kind: "exam"; at: number; seq: number; group: ReturnType<typeof groupExamRecords>[number] }
  | { kind: "eph"; at: number; seq: number; id: string; role: "patient" | "step"; text: string };

const KIND_RANK: Record<StreamItem["kind"], number> = { msg: 0, exam: 1, eph: 2 };

export function ChatPanel({
  sessionId, dialogue, disabled, onDone, onApplyAction, onError,
  quickQuestions, markedIds, onMarkEvidence, queuedQuestion,
  stage, exams, examResults, examPrepDone, examClosingDone, simMinute, examModeRequest,
}: ChatPanelProps) {
  const [actor, setActor] = useState<"patient" | "family">("patient");
  const [mode, setMode] = useState<"chat" | "exam">("chat");
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [streamRole, setStreamRole] = useState<"patient" | "family">("patient");
  const [markBusy, setMarkBusy] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<ReadonlySet<string>>(new Set());
  const [ephemeral, setEphemeral] = useState<Extract<StreamItem, { kind: "eph" }>[]>([]);
  const ephSeq = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const examUnlocked = stage === "exam";

  // 外部请求切入查体模式（情境化入口 / 患者观察栏）
  const examNonce = examModeRequest?.nonce;
  useEffect(() => {
    if (examNonce) setMode("exam");
  }, [examNonce]);

  // 离开查体环节后自动回到问诊模式（查体接口受环节门禁约束）
  useEffect(() => {
    if (!examUnlocked && mode === "exam") setMode("chat");
  }, [examUnlocked, mode]);

  // 对话流：按虚拟时间合并问诊消息、查体记录卡与瞬态注入
  const stream = useMemo<StreamItem[]>(() => {
    const items: StreamItem[] = [
      ...dialogue.map((m, i) => ({ kind: "msg" as const, at: m.at, seq: i, m })),
      ...groupExamRecords(examResults).map((group, i) => ({ kind: "exam" as const, at: group.at, seq: i, group })),
      ...ephemeral,
    ];
    return items.sort((a, b) => a.at - b.at || KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.seq - b.seq);
  }, [dialogue, examResults, ephemeral]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [dialogue.length, streamText, examResults.length, ephemeral.length]);

  // 外部触发的问诊语句（微交互 → 真实对话，自动切回问诊模式）
  const queuedNonce = queuedQuestion?.nonce;
  useEffect(() => {
    if (queuedQuestion && !streaming && !disabled) {
      setMode("chat");
      void sendText(queuedQuestion.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedNonce]);

  function addStreamNote(note: ExamStreamNote) {
    ephSeq.current += 1;
    const seq = ephSeq.current;
    setEphemeral((prev) => [...prev, { kind: "eph", id: `eph-${seq}`, seq, ...note }]);
  }

  async function sendText(text: string, viaQuick = false) {
    const message = text.trim();
    if (!message || streaming || disabled) return;
    setInput("");
    setStreaming(true);
    setStreamText("");
    setStreamRole(actor);
    try {
      const res = await fetch(`/api/sessions/${sessionId}/dialogue`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ actor, message, viaQuick }),
      });
      if (!res.ok || !res.body) {
        onError("对话服务异常，请重试");
        setStreaming(false);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let eventName = "";
      let full = "";
      let donePayload: (ActionResponse & { reply?: string; source?: string }) | null = null;

      const handleEvent = (dataStr: string) => {
        try {
          const data = JSON.parse(dataStr) as Record<string, unknown> & { text?: string; error?: string };
          if (eventName === "delta" && typeof data.text === "string") {
            full += data.text;
            setStreamText(full);
          } else if (eventName === "done") {
            donePayload = data as ActionResponse & { reply?: string; source?: string };
          } else if (eventName === "error") {
            onError(typeof data.error === "string" ? data.error : "对话失败");
          }
        } catch { /* 忽略解析异常的分片 */ }
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            else if (line.startsWith("data:")) handleEvent(line.slice(5).trim());
          }
        }
      }
      if (donePayload) onDone(donePayload);
    } catch {
      onError("网络异常，对话中断");
    } finally {
      setStreaming(false);
      setStreamText("");
    }
  }

  async function markEvidence(m: DialogueMessage) {
    if (!onMarkEvidence || markBusy) return;
    setMarkBusy(m.id);
    try {
      await onMarkEvidence(m);
    } finally {
      setMarkBusy(null);
    }
  }

  function followUp(m: DialogueMessage) {
    setMode("chat");
    setActor(m.role === "family" ? "family" : "patient");
    setInput((prev) => prev || "能再具体说说吗？");
    inputRef.current?.focus();
  }

  function dismiss(m: DialogueMessage) {
    setDismissedIds((s) => {
      const next = new Set(s);
      next.add(m.id);
      return next;
    });
  }

  function renderMessage(m: DialogueMessage) {
    const meta = ROLE_META[m.role] ?? ROLE_META.system;
    const markable = onMarkEvidence && (m.role === "patient" || m.role === "family");
    const marked = markedIds?.has(m.id) ?? false;
    const dismissed = dismissedIds.has(m.id);
    return (
      <div className={cn("flex", meta.align === "right" ? "justify-end" : "justify-start")}>
        <div className="max-w-[85%]">
          <div className={cn("rounded-xl px-3.5 py-2.5 shadow-sm", meta.bubble)}>
            <p className={cn(
              "mb-0.5 flex items-center gap-2 text-[10px]",
              meta.align === "right" ? "justify-end text-white/60" : "text-slate-400",
            )}>
              {meta.label}
              <span className="font-mono">{fmtSimTime(m.at)}</span>
            </p>
            <p className="whitespace-pre-wrap text-sm leading-6">{m.content}</p>
            {m.topicsHit && m.topicsHit.length > 0 && (
              <p className={cn("mt-1 text-[10px]", meta.align === "right" ? "text-white/50" : "text-slate-400")}>
                命中 {m.topicsHit.length} 个病史要点
              </p>
            )}
          </div>
          {/* 患者/家属回答后的证据操作：标记为证据 / 继续追问 / 暂不采纳 */}
          {markable && !dismissed && (
            <div className="mt-1 flex items-center gap-1.5 pl-1">
              {marked ? (
                <span className="flex items-center gap-1 rounded-full bg-teal-050 px-2 py-0.5 text-[10px] font-medium text-teal-600">
                  <BookmarkCheck className="h-3 w-3" /> 已标记为证据
                </span>
              ) : (
                <button
                  type="button"
                  disabled={markBusy !== null}
                  onClick={() => void markEvidence(m)}
                  className="hover-lift flex min-h-[28px] items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] text-text-secondary hover:border-teal-600/40 hover:text-teal-600 disabled:opacity-50"
                >
                  {markBusy === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Bookmark className="h-3 w-3" />}
                  标记为证据
                </button>
              )}
              <button
                type="button"
                onClick={() => followUp(m)}
                className="hover-lift flex min-h-[28px] items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] text-text-secondary hover:border-navy/30 hover:text-navy"
              >
                <MessageSquareReply className="h-3 w-3" /> 继续追问
              </button>
              {!marked && (
                <button
                  type="button"
                  onClick={() => dismiss(m)}
                  className="hover-lift flex min-h-[28px] items-center gap-1 rounded-full px-2 py-0.5 text-[10px] text-slate-400 hover:text-slate-500"
                  title="暂不采纳此条陈述"
                >
                  <X className="h-3 w-3" /> 暂不采纳
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
        <MessagesSquare className="h-4.5 w-4.5 text-navy" />
        <h3 className="text-sm font-semibold text-navy">诊疗对话</h3>
        <div className="ml-auto">
          {mode === "chat" ? (
            <div className="flex rounded-lg border border-slate-200 p-0.5">
              {([["patient", "问患者", UserRound], ["family", "问家属", Users]] as const).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActor(key)}
                  className={cn(
                    "flex min-h-[36px] items-center gap-1 rounded-md px-2.5 py-1 text-xs transition",
                    actor === key ? "bg-navy text-white" : "text-slate-500 hover:text-navy",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </div>
          ) : (
            <span className="flex items-center gap-1.5 rounded-full border border-teal-600/30 bg-teal-050 px-2.5 py-1 text-[11px] font-medium text-teal-600">
              <Hand className="h-3 w-3" /> 查体模式 · 床旁操作
            </span>
          )}
        </div>
      </div>

      {/* 当前操作对象：问诊=对话对象信息范围 / 查体=床旁操作说明（与问诊视觉区分） */}
      {mode === "chat" ? (
        <div className="flex items-start gap-2 border-b border-slate-100 bg-clinical-bg/70 px-4 py-2">
          {actor === "patient"
            ? <UserRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-navy" />
            : <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-medteal" />}
          <p className="text-[11px] leading-4 text-slate-500">
            <span className="font-semibold text-navy">{ACTOR_SCOPE[actor].name}</span>
            <span className="mx-1.5 text-slate-300">|</span>
            {ACTOR_SCOPE[actor].relation}
            <span className="mx-1.5 text-slate-300">|</span>
            {ACTOR_SCOPE[actor].scope}
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-2 border-b border-teal-600/15 bg-teal-050/60 px-4 py-2">
          <Hand className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600" />
          <p className="text-[11px] leading-4 text-teal-600/90">
            <span className="font-semibold">张秀兰 · 床旁查体</span>
            <span className="mx-1.5 text-teal-600/40">|</span>
            准备 → 勾选执行 → 结束整理；结果以"查体记录"卡插入对话流
          </p>
        </div>
      )}

      <div className="thin-scroll flex-1 space-y-3 overflow-y-auto bg-clinical-bg/60 p-4" role="log" aria-live="polite" aria-label="诊疗对话记录">
        {dialogue.length === 0 && examResults.length === 0 && !streaming && (
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs leading-5 text-slate-500">
              抢救室，T+00:00。患者张秀兰躺在抢救床上，眉头紧锁，女儿守在床旁神色焦虑。
            </p>
            <div className="mt-3 border-t border-slate-100 pt-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-navy">
                <ClipboardList className="h-3.5 w-3.5 text-medteal" />
                问诊计划
                <span className="font-normal text-slate-400">— 按以下 8 个维度组织病史采集</span>
              </p>
              <ul className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {INQUIRY_PLAN.map((p, i) => (
                  <li key={p.key} className="flex items-start gap-2 rounded-md bg-clinical-bg/80 px-2.5 py-1.5">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-navy/10 font-mono text-[9px] font-semibold text-navy">
                      {i + 1}
                    </span>
                    <span className="text-[11px] leading-4">
                      <span className="font-medium text-navy">{p.label}</span>
                      <span className="mt-0.5 block text-slate-400">{p.hint}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2.5 text-[10px] text-slate-400">
                提示：患者与家属掌握的信息范围不同，结合两者口径交叉验证。
              </p>
            </div>
          </div>
        )}
        {stream.map((item) => {
          if (item.kind === "msg") return <div key={item.m.id}>{renderMessage(item.m)}</div>;
          if (item.kind === "exam") return <ExamRecordCard key={item.group.run} group={item.group} />;
          // 瞬态注入：患者反应（患者气泡）/ 步骤提示（居中步骤丸）
          if (item.role === "patient") {
            return (
              <div key={item.id} className="flex justify-start">
                <div className="max-w-[85%]">
                  <div className={cn("rounded-xl px-3.5 py-2.5 shadow-sm", ROLE_META.patient.bubble)}>
                    <p className="mb-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                      {ROLE_META.patient.label}
                      <span className="font-mono">{fmtSimTime(item.at)}</span>
                    </p>
                    <p className="whitespace-pre-wrap text-sm leading-6">{item.text}</p>
                  </div>
                </div>
              </div>
            );
          }
          return (
            <div key={item.id} className="flex justify-center">
              <span className="flex items-center gap-1.5 rounded-full border border-teal-600/30 bg-teal-050 px-3 py-1 text-[10px] font-medium text-teal-600">
                <ClipboardCheck className="h-3 w-3" />
                {item.text}
                <span className="font-mono text-teal-600/70">{fmtSimTime(item.at)}</span>
              </span>
            </div>
          );
        })}
        {streaming && (
          <div className="flex justify-start">
            <div className={cn("max-w-[85%] rounded-xl px-3.5 py-2.5 shadow-sm", ROLE_META[streamRole].bubble)}>
              <p className="mb-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                {ROLE_META[streamRole].label}
                <Loader2 className="h-3 w-3 animate-spin" />
              </p>
              <p className="whitespace-pre-wrap text-sm leading-6">
                {streamText || "……"}
                <span className="type-cursor" />
              </p>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-slate-100 p-3">
        {/* 模式切换：问诊对话 / 床旁查体（查体仅在查体环节开放，形成 问诊→查体 的步骤感） */}
        <div className="mb-2 flex items-center gap-2">
          <div className="flex rounded-md border border-border p-0.5" role="tablist" aria-label="诊疗操作模式">
            {([
              ["chat", "问诊", MessagesSquare],
              ["exam", "查体", Hand],
            ] as const).map(([key, label, Icon]) => {
              const lockedTab = key === "exam" && !examUnlocked;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={mode === key}
                  disabled={lockedTab}
                  title={lockedTab ? "完成病史采集进入查体环节后开放" : undefined}
                  onClick={() => setMode(key)}
                  className={cn(
                    "flex min-h-[32px] items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition",
                    mode === key
                      ? key === "exam" ? "bg-teal-600 text-white" : "bg-navy text-white"
                      : lockedTab
                        ? "cursor-not-allowed text-slate-300"
                        : "text-slate-500 hover:text-navy",
                  )}
                >
                  <Icon className="h-3 w-3" /> {label}
                  {lockedTab && <Lock className="h-2.5 w-2.5" />}
                </button>
              );
            })}
          </div>
          {mode === "exam" && (
            <span className="text-[10px] text-text-secondary">查体动作与结果会记录在对话流中</span>
          )}
        </div>

        {mode === "chat" ? (
          <>
            {/* 结构化快捷提问：当前任务最相关的 3-5 项 */}
            {quickQuestions && quickQuestions.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="快捷提问">
                <span className="text-[10px] font-medium text-slate-400">快捷提问</span>
                {quickQuestions.slice(0, 5).map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={disabled || streaming}
                    onClick={() => void sendText(q, true)}
                    className="hover-lift btn-press max-w-full truncate rounded-full border border-teal-600/25 bg-teal-050 px-2.5 py-1 text-left text-[11px] text-teal-600 hover:border-teal-600/50 disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendText(input);
                  }
                }}
                disabled={disabled || streaming}
                rows={2}
                placeholder={actor === "patient" ? "向患者提问或交代（Enter 发送，Shift+Enter 换行）" : "向家属询问补充病史或沟通（Enter 发送）"}
                className="flex-1 resize-none rounded-md border border-slate-200 bg-white px-3 py-2 text-sm leading-6 outline-none transition focus:border-medteal focus:ring-2 focus:ring-medteal/20 disabled:opacity-50"
              />
              <Button
                onClick={() => void sendText(input)}
                disabled={disabled || streaming || !input.trim()}
                className="btn-press h-[44px] self-end bg-medteal text-white hover:bg-medteal/90"
              >
                {streaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </>
        ) : (
          <ExamComposer
            sessionId={sessionId}
            locked={disabled || streaming}
            exams={exams}
            prepDone={examPrepDone}
            closingDone={examClosingDone}
            simMinute={simMinute}
            onApply={onApplyAction}
            onStreamNote={addStreamNote}
            onError={onError}
          />
        )}
      </div>
    </div>
  );
}
