"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Snapshot, StageReport } from "@/lib/client/types";
import { Feedback, FeedbackBox, SheetCtx, postAction } from "./shared";

interface ReportResponse {
  snapshot?: Snapshot;
  report?: StageReport;
  needRetry?: boolean;
  completed?: boolean;
  advancedTo?: string;
  /** 阶段结束后的人文关怀遗漏类别（类别级反馈） */
  commGaps?: string[];
}

// 环节结束报告面板：问诊报告 / 初步诊断 / 明确诊断 / 治疗方案（两轮）
export function ReportSheet({ ctx, snapshot }: { ctx: SheetCtx; snapshot: Snapshot }) {
  const router = useRouter();
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [fb, setFb] = useState<Feedback | null>(null);
  const stage = snapshot.stage;
  const planReports = snapshot.reports.filter((r) => r.type === "treatment_plan");
  const lastPlan = planReports[planReports.length - 1];

  function set(key: string, v: string) {
    setForm((f) => ({ ...f, [key]: v }));
  }

  async function submit(type: string, content?: Record<string, string>) {
    setBusy(true);
    setFb(null);
    try {
      const res = await postAction<ReportResponse>(ctx.sessionId, "reports", { type, content });
      if (res.snapshot) ctx.applySnapshot({ snapshot: res.snapshot });
      if (res.completed) {
        router.push(`/student/session/${ctx.sessionId}/debrief`);
        return;
      }
      if (res.needRetry && res.report) {
        setFb({ type: "warn", text: `${res.report.evaluation.comment}\n患者病情已演化，请在下方补充完善后再次提交。`, commGaps: res.commGaps });
      } else if (res.advancedTo === "done" && res.report) {
        setFb({
          type: "ok",
          text: `${res.report.evaluation.comment}\n治疗方案已定稿。病情转归已出现在对话流中——可继续完成告知与病历，随后点击主按钮「生成评估报告 · 进入复盘」。`,
          commGaps: res.commGaps,
        });
      } else if (res.report && !res.report.evaluation.pass) {
        setFb({ type: "ok", text: `${res.report.evaluation.comment}（环节反馈已记录，可继续推进）`, commGaps: res.commGaps });
      } else {
        setFb({ type: "ok", text: "已提交并进入下一环节。", commGaps: res.commGaps });
      }
      if (!res.needRetry) setForm({});
    } catch (e) {
      setFb({ type: "danger", text: e instanceof Error ? e.message : "提交失败" });
    } finally {
      setBusy(false);
    }
  }

  const inputCls = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-navy-deep placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-medteal/30 focus:border-medteal/50 transition";

  return (
    <div className="space-y-4">
      {/* 历史报告评估 */}
      {snapshot.reports.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">已提交报告</p>
          {snapshot.reports.map((r) => (
            <div key={r.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-navy">
                  {r.type === "inquiry_report" ? "问诊报告" : r.type === "prelim_diagnosis" ? "初步诊断报告"
                    : r.type === "confirmed_diagnosis" ? "明确诊断报告" : `治疗方案（第 ${r.round} 次）`}
                </span>
                <span className="font-mono text-xs text-slate-500">{r.evaluation.score} 分</span>
              </div>
              <p className="mt-1 text-[11px] leading-4 text-slate-500">{r.evaluation.comment}</p>
            </div>
          ))}
        </div>
      )}

      {stage === "inquiry" && (
        <>
          <Field label="主诉" hint="患者本次就诊的主要症状与持续时间">
            <input className={inputCls} placeholder="概括主要症状与持续时间，如：腹痛 2 天，加重 6 小时"
              value={form.chief ?? ""} onChange={(e) => set("chief", e.target.value)} />
          </Field>
          <Field label="现病史" hint="起病情况、症状演变、诊治经过、伴随症状（≥30 字）">
            <textarea className={inputCls} rows={5} placeholder="按时间顺序描述：症状起始与演变、伴随表现、全身情况变化、院外处理经过…"
              value={form.present ?? ""} onChange={(e) => set("present", e.target.value)} />
          </Field>
          <Field label="既往史 / 个人史" hint="既往疾病、用药、手术、过敏史">
            <textarea className={inputCls} rows={2} placeholder="如：慢性病史及年限；长期用药情况；手术外伤史；药物/食物过敏情况…"
              value={form.past ?? ""} onChange={(e) => set("past", e.target.value)} />
          </Field>
          <SubmitBtn busy={busy} disabled={ctx.disabled} onClick={() => void submit("inquiry_report", form)} label="提交问诊报告，进入查体环节" />
        </>
      )}

      {stage === "exam" && (
        <>
          <Field label="初步诊断" hint="基于病史与查体的第一印象诊断">
            <input className={inputCls} placeholder="写下你的第一印象诊断（可带「？」表示待验证）"
              value={form.diagnosis ?? ""} onChange={(e) => set("diagnosis", e.target.value)} />
          </Field>
          <Field label="诊断依据" hint="结合病史要点与查体阳性发现（≥20 字）">
            <textarea className={inputCls} rows={5} placeholder="概括支持你判断的病史要点与查体阳性发现…"
              value={form.basis ?? ""} onChange={(e) => set("basis", e.target.value)} />
          </Field>
          <SubmitBtn busy={busy} disabled={ctx.disabled} onClick={() => void submit("prelim_diagnosis", form)} label="提交初步诊断，进入辅助检查" />
        </>
      )}

      {stage === "workup" && (
        <>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs leading-5 text-slate-600">
            确认已完成必要检查的开立与判读（至少开立 3 项必查项目）。进入诊断环节后仍可返回查看报告。
          </div>
          <SubmitBtn busy={busy} disabled={ctx.disabled} onClick={() => void submit("workup_done")} label="完成检查，进入诊断环节" />
        </>
      )}

      {stage === "diagnosis" && (
        <>
          <Field label="明确诊断" hint="完整疾病诊断名称">
            <input className={inputCls} placeholder={snapshot.severityGrading === false ? "完整疾病诊断名称（定性 + 定位）" : "完整疾病诊断名称（定性 + 定位 + 严重程度）"}
              value={form.diagnosis ?? ""} onChange={(e) => set("diagnosis", e.target.value)} />
          </Field>
          {snapshot.severityGrading === false ? (
            snapshot.complicationEval !== false && (
              <Field label="并发症评估" hint="评估有无出血、穿孔、梗阻等并发症">
                <input className={inputCls} placeholder="如：伴上消化道出血（黑便、Hb 下降）；无穿孔、幽门梗阻表现"
                  value={form.severity ?? ""} onChange={(e) => set("severity", e.target.value)} />
              </Field>
            )
          ) : (
            <Field label="严重度分级" hint="轻 / 中 / 重度，是否合并休克">
              <input className={inputCls} placeholder="如：轻度 / 中度 / 重度，有无器官功能障碍或休克"
                value={form.severity ?? ""} onChange={(e) => set("severity", e.target.value)} />
            </Field>
          )}
          <Field label="诊断依据" hint="结合实验室与影像学证据（≥30 字）">
            <textarea className={inputCls} rows={4} placeholder="概括实验室与影像学中支持你诊断的关键异常发现…"
              value={form.basis ?? ""} onChange={(e) => set("basis", e.target.value)} />
          </Field>
          <Field label="鉴别诊断（选填）" hint="每行一条：需鉴别的疾病 + 支持/排除依据">
            <textarea className={inputCls} rows={3} placeholder="每行一条，如：急性胰腺炎：血淀粉酶仅轻度升高、影像以胆道梗阻为主，不支持"
              value={form.differentials ?? ""} onChange={(e) => set("differentials", e.target.value)} />
          </Field>
          <SubmitBtn busy={busy} disabled={ctx.disabled} onClick={() => void submit("confirmed_diagnosis", form)} label="提交明确诊断，进入治疗环节" />
        </>
      )}

      {stage === "treatment" && (
        <>
          {snapshot.planHint && (
            <div className="rounded-lg border border-teal-600/25 bg-teal-050 px-3 py-2.5 text-xs leading-5 text-navy">
              <p className="font-semibold text-teal-600">治疗思路提示</p>
              <p className="mt-1">{snapshot.planHint}</p>
            </div>
          )}
          {lastPlan && !lastPlan.evaluation.pass && planReports.length === 1 && (
            <div className="rounded-lg border border-amber-med/30 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-med">
              <p className="font-semibold">第一轮方案反馈</p>
              <p className="mt-1">{lastPlan.evaluation.comment}</p>
              {lastPlan.evaluation.missing.length > 0 && (
                <p className="mt-1">待补充：{lastPlan.evaluation.missing.slice(0, 3).join("、")}</p>
              )}
              <p className="mt-1.5 font-medium">患者病情已演化（血压下降、尿量减少、意识改变），请补充完善后提交第二次方案。</p>
            </div>
          )}
          <Field label={`治疗方案（第 ${planReports.length + 1}/2 次）`} hint="先想清楚：当前最紧急的问题是什么？再按优先级逐条书写你的措施">
            <textarea className={inputCls} rows={8}
              placeholder="按优先顺序逐条书写你认为当前需要的具体措施，注明方式、剂量/时序与复评节点…"
              value={form.plan ?? ""} onChange={(e) => set("plan", e.target.value)} />
          </Field>
          <SubmitBtn busy={busy} disabled={ctx.disabled} onClick={() => void submit("treatment_plan", form)} label="提交治疗方案" />
        </>
      )}

      <FeedbackBox fb={fb} />
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-baseline justify-between">
        <span className="text-xs font-semibold text-navy">{label}</span>
        <span className="text-[10px] text-slate-400">{hint}</span>
      </span>
      {children}
    </label>
  );
}

function SubmitBtn({ busy, disabled, onClick, label }: { busy: boolean; disabled: boolean; onClick: () => void; label: string }) {
  return (
    <Button onClick={onClick} disabled={busy || disabled}
      className="w-full bg-navy text-white hover:bg-navy/90">
      {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
      {label}
    </Button>
  );
}

export const ReportSheetIcon = ClipboardList;
