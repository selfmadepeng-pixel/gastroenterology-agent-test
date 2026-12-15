"use client";

// 床旁查体（对话流内嵌）：
// - ExamRecordCard：对话流中的"查体记录"卡（与问诊气泡视觉区分：青绿边框卡片 + Hand 标识 + 逐条原始观察）
// - ExamComposer：对话区底部的查体操作台，按临床步骤推进——① 查体前准备 → ② 勾选执行 → ③ 结束整理
// 状态与评分仍以 POST /api/sessions/[id]/exams（确定性引擎）为唯一权威，本组件只做交互组织。
import { useMemo, useState } from "react";
import {
  AlertTriangle, Check, CheckCircle2, ChevronDown, ClipboardCheck, Eraser, Hand,
  HeartHandshake, Loader2, Lock, Star,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EXAM_PREP_STEPS } from "@/lib/domain/case-data";
import { fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { FeedbackBox, postAction, type Feedback } from "./sheets/shared";
import type { Snapshot, SnapshotExam } from "@/lib/client/types";
import type { TutorIntervention } from "@/lib/domain/types";

const CATEGORY_ORDER: { key: SnapshotExam["category"]; label: string; desc?: string }[] = [
  { key: "vitals", label: "生命体征（紧急评估）" },
  { key: "general", label: "全身状态" },
  { key: "skin", label: "皮肤" },
  { key: "abdominal", label: "腹部检查", desc: "按 视→听→叩→触 顺序执行" },
  { key: "other", label: "其他系统排查" },
];
const ABD_SUB_ORDER = ["视诊", "听诊", "叩诊", "触诊"];

// ---------- 对话流"查体记录"卡 ----------

export interface ExamRecordGroup {
  run: string;
  at: number;
  items: { id: string; name: string; result: string }[];
}

/** 把按执行顺序排列的查体结果归并为"同批一张卡"（run 相同且相邻即同批） */
export function groupExamRecords(examResults: Snapshot["examResults"]): ExamRecordGroup[] {
  const groups: ExamRecordGroup[] = [];
  for (const r of examResults) {
    const last = groups[groups.length - 1];
    if (last && last.run === r.run) {
      last.items.push({ id: r.id, name: r.name, result: r.result });
    } else {
      groups.push({ run: r.run, at: r.at, items: [{ id: r.id, name: r.name, result: r.result }] });
    }
  }
  return groups;
}

export function ExamRecordCard({ group }: { group: ExamRecordGroup }) {
  return (
    <div className="flex justify-start" role="group" aria-label={`查体记录，共 ${group.items.length} 项`}>
      <div className="w-[94%] overflow-hidden rounded-lg border border-teal-600/25 bg-teal-050/50 shadow-sm">
        <p className="flex items-center gap-1.5 border-b border-teal-600/15 bg-teal-050/80 px-3 py-1.5 text-[10px] font-semibold text-teal-600">
          <Hand className="h-3 w-3" />
          查体记录
          <span className="font-normal text-teal-600/70">本批 {group.items.length} 项 · 原始观察</span>
          <span className="ml-auto font-mono font-normal text-teal-600/70">{fmtSimTime(group.at)}</span>
        </p>
        <ul className="divide-y divide-teal-600/10 px-3">
          {group.items.map((it) => (
            <li key={it.id} className="py-2">
              <p className="text-xs font-semibold text-navy-900">{it.name}</p>
              <p className="mt-0.5 text-[13px] leading-5 text-text-primary/90">{it.result}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------- 查体操作台（对话区底部，替代输入框） ----------

interface ExamResponse {
  results?: { examId: string; name: string; status: "performed" | "blocked" | "skipped"; reason?: string; sequenceWarning?: string | null }[];
  prepDone?: boolean; closingDone?: boolean; needPrep?: boolean; patientReaction?: string;
  tutor?: TutorIntervention | null; snapshot?: Snapshot;
}

export interface ExamStreamNote {
  role: "patient" | "step";
  text: string;
  at: number;
}

export function ExamComposer({
  sessionId, locked, exams, prepDone, closingDone, simMinute, onApply, onStreamNote, onError,
}: {
  sessionId: string;
  /** 会话锁定或对话流式输出中 */
  locked: boolean;
  exams: SnapshotExam[];
  prepDone: boolean;
  closingDone: boolean;
  simMinute: number;
  onApply: (res: { snapshot?: Snapshot; tutor?: TutorIntervention | null }) => void;
  /** 患者反应 / 步骤提示注入对话流（瞬态） */
  onStreamNote: (note: ExamStreamNote) => void;
  onError: (msg: string) => void;
}) {
  const [checked, setChecked] = useState<string[]>([]);
  const [prepChecked, setPrepChecked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [fb, setFb] = useState<Feedback | null>(null);
  const [pickerOpen, setPickerOpen] = useState(true);

  const performedCount = exams.filter((e) => e.performed).length;
  const pendingCount = exams.filter((e) => !e.performed).length;
  const checkedCost = checked.reduce((sum, id) => sum + (exams.find((e) => e.id === id)?.costMin ?? 0), 0);
  const prepAllChecked = EXAM_PREP_STEPS.every((s) => prepChecked.includes(s.id));
  const disabled = locked || busy;

  const toggle = (id: string, on: boolean) =>
    setChecked((prev) => (on ? [...prev, id] : prev.filter((x) => x !== id)));
  const togglePrep = (id: string, on: boolean) =>
    setPrepChecked((prev) => (on ? [...prev, id] : prev.filter((x) => x !== id)));

  const step: 1 | 2 | 3 = !prepDone ? 1 : closingDone ? 3 : 2;

  async function doPrep() {
    if (!prepAllChecked || disabled) return;
    setBusy(true);
    setFb(null);
    try {
      const res = await postAction<ExamResponse>(sessionId, "exams", { action: "prep", steps: prepChecked });
      onApply(res);
      const at = res.snapshot?.simMinute ?? simMinute;
      onStreamNote({ role: "step", text: "查体前准备完成：核对身份 · 说明目的 · 手卫生 · 隐私遮挡", at });
      if (res.patientReaction) onStreamNote({ role: "patient", text: res.patientReaction, at });
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "操作失败" });
    } finally {
      setBusy(false);
    }
  }

  async function doClosing() {
    if (disabled) return;
    setBusy(true);
    setFb(null);
    try {
      const res = await postAction<ExamResponse>(sessionId, "exams", { action: "closing" });
      onApply(res);
      const at = res.snapshot?.simMinute ?? simMinute;
      onStreamNote({ role: "step", text: "查体结束整理完成：恢复体位 · 告知结束 · 致谢配合", at });
      if (res.patientReaction) onStreamNote({ role: "patient", text: res.patientReaction, at });
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "操作失败" });
    } finally {
      setBusy(false);
    }
  }

  async function performBatch() {
    if (checked.length === 0 || disabled) return;
    setBusy(true);
    setFb(null);
    try {
      const res = await postAction<ExamResponse>(sessionId, "exams", { examIds: checked });
      onApply(res);
      // 患者抗拒：未做准备直接查体 → 拒绝以患者气泡进入对话流
      if (res.needPrep) {
        if (res.patientReaction) onStreamNote({ role: "patient", text: res.patientReaction, at: res.snapshot?.simMinute ?? simMinute });
        setFb({ type: "warn", text: "患者没有配合检查——请先完成查体前准备（核对身份 / 说明目的 / 手卫生 / 隐私遮挡）。" });
        return;
      }
      setChecked([]);
      const results = res.results ?? [];
      const doneCount = results.filter((r) => r.status === "performed").length;
      const warns = [...new Set(results.map((r) => r.sequenceWarning).filter((w): w is string => !!w))];
      const blocks = results.filter((r) => r.status === "blocked");
      if (blocks.length > 0) {
        setFb({
          type: "danger",
          text: `已执行 ${doneCount} 项，结果已插入对话流并记入证据板。\n导师阻断（Level 3）：${blocks.map((b) => `${b.name}——${b.reason ?? "该操作对此患者有明确风险"}`).join("；")}${warns.length ? `\n${warns.join("\n")}` : ""}`,
        });
      } else if (warns.length > 0) {
        setFb({ type: "warn", text: `已执行 ${doneCount} 项，结果已插入对话流并记入证据板。\n${warns.join("\n")}` });
      } else if (doneCount > 0) {
        setFb({ type: "ok", text: `已执行 ${doneCount} 项查体，结果已插入对话流并记入证据板。` });
      }
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "操作失败" });
      onError(e instanceof Error ? e.message : "查体执行失败");
    } finally {
      setBusy(false);
    }
  }

  const groups = useMemo(() => CATEGORY_ORDER
    .map(({ key, label, desc }) => ({ key, label, desc, items: exams.filter((e) => e.category === key) }))
    .filter((g) => g.items.length > 0), [exams]);

  return (
    <div>
      {/* 步骤条：① 准备 → ② 执行 → ③ 整理 */}
      <ol className="mb-2 flex items-center gap-1.5" aria-label="查体步骤">
        {([
          [1, "查体前准备", prepDone],
          [2, "勾选执行", prepDone && performedCount > 0],
          [3, "结束整理", closingDone],
        ] as const).map(([n, label, done]) => (
          <li
            key={n}
            className={cn(
              "flex h-5 items-center gap-1 rounded-full border px-2 text-[10px] leading-none",
              done
                ? "border-teal-600/25 bg-teal-050 font-medium text-teal-600"
                : step === n
                  ? "border-teal-600/40 text-teal-600"
                  : "border-border text-text-secondary",
            )}
          >
            {done ? <Check className="h-2.5 w-2.5" /> : <span className="font-mono">{n}</span>}
            {label}
          </li>
        ))}
        <span className="ml-auto font-mono text-[10px] text-text-secondary">已查 {performedCount}/{exams.length}</span>
      </ol>

      <FeedbackBox fb={fb} />

      {/* ① 查体前准备（人文关怀门） */}
      {!prepDone && (
        <div className="mt-2 rounded-lg border border-warning/30 bg-warning/5 p-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-warning">
            <ClipboardCheck className="h-3.5 w-3.5" />
            先完成查体前准备，患者才会配合检查
          </p>
          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {EXAM_PREP_STEPS.map((s) => {
              const on = prepChecked.includes(s.id);
              return (
                <label
                  key={s.id}
                  title={s.hint}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 transition-colors",
                    on ? "border-warning/40 bg-white" : "border-border bg-white/70",
                  )}
                >
                  <Checkbox
                    checked={on}
                    disabled={disabled}
                    onCheckedChange={(v) => togglePrep(s.id, v === true)}
                    aria-label={`准备：${s.label}`}
                  />
                  <span className="text-xs font-medium text-text-primary">{s.label}</span>
                </label>
              );
            })}
          </div>
          <Button
            size="sm"
            disabled={disabled || !prepAllChecked}
            onClick={() => void doPrep()}
            className="btn-press mt-2 w-full bg-warning text-white hover:bg-warning/90"
          >
            {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <HeartHandshake className="mr-1 h-3.5 w-3.5" />}
            完成准备，开始查体（{prepChecked.length}/{EXAM_PREP_STEPS.length}）
          </Button>
        </div>
      )}

      {/* ② 查体目录（勾选执行） */}
      <div className={cn("mt-2 rounded-lg border border-border bg-white", !prepDone && "pointer-events-none opacity-55")}>
        <button
          type="button"
          onClick={() => setPickerOpen((v) => !v)}
          aria-expanded={pickerOpen}
          className="flex w-full items-center gap-2 px-3 py-2 text-left"
        >
          <Hand className="h-3.5 w-3.5 text-navy-700" />
          <span className="flex-1 text-xs font-semibold text-text-primary">
            查体目录
            <span className="ml-1.5 font-normal text-text-secondary">
              {prepDone ? "勾选后统一执行，未勾选不会获得体征发现" : "完成准备后可勾选"}
            </span>
          </span>
          {!prepDone && <Lock className="h-3 w-3 text-warning" />}
          <ChevronDown className={cn("h-3.5 w-3.5 text-text-secondary transition-transform duration-150", pickerOpen && "rotate-180")} />
        </button>
        {pickerOpen && (
          <div className="thin-scroll max-h-56 space-y-3 overflow-y-auto border-t border-border/70 px-3 py-2.5">
            {groups.map(({ key, label, desc, items }) => {
              const doneCount = items.filter((e) => e.performed).length;
              const subKeys = key === "abdominal"
                ? ABD_SUB_ORDER.filter((sk) => items.some((e) => e.subCategory === sk))
                : [...new Set(items.map((e) => e.subCategory ?? ""))].filter(Boolean);
              const noSub = items.filter((e) => !e.subCategory || !subKeys.includes(e.subCategory));
              const renderRow = (e: SnapshotExam) => {
                const on = checked.includes(e.id);
                return (
                  <label
                    key={e.id}
                    className={cn(
                      "flex min-h-[32px] items-center gap-2 rounded-md border px-2 py-1 transition-colors",
                      e.performed
                        ? "border-teal-600/20 bg-teal-050/40"
                        : e.danger
                          ? "border-danger/25 bg-danger/5"
                          : on
                            ? "border-teal-600/40 bg-teal-050/60"
                            : "border-transparent hover:border-border hover:bg-bg-page",
                    )}
                  >
                    {e.performed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                    ) : (
                      <Checkbox
                        checked={on}
                        disabled={disabled || !prepDone}
                        onCheckedChange={(v) => toggle(e.id, v === true)}
                        aria-label={`勾选${e.name}`}
                        className="h-3.5 w-3.5"
                      />
                    )}
                    <span className={cn("min-w-0 flex-1 truncate text-xs", e.performed ? "text-text-secondary" : "font-medium text-text-primary")} title={e.method ? `方法：${e.method}` : e.name}>
                      {e.name}
                    </span>
                    {e.core && !e.performed && (
                      <Star className="h-3 w-3 shrink-0 text-teal-600" aria-label="本病重点" />
                    )}
                    {e.danger && (
                      <span className="flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-danger">
                        <AlertTriangle className="h-3 w-3" />危险
                      </span>
                    )}
                    {e.performed
                      ? <span className="shrink-0 text-[10px] text-teal-600">已查</span>
                      : <span className="shrink-0 font-mono text-[10px] text-text-secondary">{e.costMin}′</span>}
                  </label>
                );
              };
              return (
                <div key={key}>
                  <p className="flex items-baseline justify-between text-[11px] font-semibold tracking-wide text-text-secondary">
                    <span>{label}</span>
                    <span className="font-mono text-[10px] font-normal">{doneCount}/{items.length}</span>
                  </p>
                  {desc && <p className="mt-0.5 text-[10px] text-warning">{desc}</p>}
                  <div className="mt-1 space-y-1.5">
                    {subKeys.map((sk) => (
                      <div key={sk}>
                        <p className="mb-0.5 flex items-center gap-1 text-[10px] font-medium text-text-secondary">
                          {key === "abdominal" && (
                            <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full border border-slate-300 font-mono text-[8px]">
                              {ABD_SUB_ORDER.indexOf(sk) + 1}
                            </span>
                          )}
                          {sk}
                        </p>
                        <div className="space-y-0.5">{items.filter((e) => e.subCategory === sk).map(renderRow)}</div>
                      </div>
                    ))}
                    {noSub.length > 0 && <div className="space-y-0.5">{noSub.map(renderRow)}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 底部动作行 */}
      <div className="mt-2 flex items-center gap-2">
        <span className="flex-1 truncate text-[11px] text-text-secondary">
          {checked.length > 0
            ? <>已选 <span className="font-mono font-semibold text-text-primary">{checked.length}</span> 项 · 约 {checkedCost} 分钟</>
            : pendingCount === 0
              ? "全部项目已执行"
              : "按临床思路勾选需要执行的项目"}
        </span>
        {checked.length > 0 && (
          <button type="button" disabled={disabled} onClick={() => setChecked([])} className="flex min-h-[32px] items-center gap-1 rounded-md px-2 text-[11px] text-text-secondary hover:text-text-primary disabled:opacity-50">
            <Eraser className="h-3 w-3" />清空
          </button>
        )}
        {prepDone && performedCount > 0 && !closingDone && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => void doClosing()}
            className="btn-press flex min-h-[36px] items-center gap-1 rounded-md border border-teal-600/40 px-2.5 text-[11px] font-medium text-teal-600 hover:bg-teal-050 disabled:opacity-50"
          >
            <HeartHandshake className="h-3 w-3" />结束整理
          </button>
        )}
        {closingDone && (
          <span className="flex items-center gap-1 text-[11px] text-teal-600">
            <CheckCircle2 className="h-3.5 w-3.5" />已整理
          </span>
        )}
        <Button
          size="sm"
          disabled={disabled || checked.length === 0 || !prepDone}
          onClick={() => void performBatch()}
          className="btn-press h-[36px] bg-navy-900 text-white hover:bg-navy-900/90"
          title={!prepDone ? "请先完成查体前准备" : undefined}
        >
          {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Hand className="mr-1 h-3.5 w-3.5" />}
          执行查体（{checked.length}）
        </Button>
      </div>
    </div>
  );
}
