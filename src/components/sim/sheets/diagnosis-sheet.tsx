"use client";

import { useState } from "react";
import { Loader2, Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { fmtSimTime } from "@/lib/client/api";
import type { Snapshot } from "@/lib/client/types";
import type { DiagnosisRecord } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { FeedbackBox, postAction, type Feedback, type SheetCtx } from "./shared";

const SEVERITIES: { value: "mild" | "moderate" | "severe"; label: string }[] = [
  { value: "mild", label: "轻型" },
  { value: "moderate", label: "中型" },
  { value: "severe", label: "重型 / 伴休克" },
];

const SEVERITY_LABEL: Record<string, string> = { mild: "轻型", moderate: "中型", severe: "重型" };

export function DiagnosisSheet({ ctx, snapshot }: { ctx: SheetCtx; snapshot: Snapshot }) {
  const [primary, setPrimary] = useState("");
  const [severity, setSeverity] = useState<"mild" | "moderate" | "severe" | "">("");
  const [etiology, setEtiology] = useState("");
  // 结构化鉴别诊断条目：每行 = 诊断名 + 对应依据（前端列表录入，导出按中文分号连接）
  const [ddxItems, setDdxItems] = useState<{ name: string; basis: string }[]>([{ name: "", basis: "" }]);
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false);
  const [fb, setFb] = useState<Feedback | null>(null);

  function setDdx(i: number, key: "name" | "basis", v: string) {
    setDdxItems((arr) => arr.map((it, j) => (j === i ? { ...it, [key]: v } : it)));
  }

  async function submit() {
    setBusy(true);
    setFb(null);
    try {
      const items = ddxItems.map((d) => ({ name: d.name.trim(), basis: d.basis.trim() })).filter((d) => d.name.length > 0);
      const res = await postAction<{ feedback?: string; premature?: boolean; snapshot?: Snapshot; commGaps?: string[] }>(
        ctx.sessionId, "diagnoses", {
          primary, severity: severity || undefined, etiology,
          differentials: items.map((d) => d.name),
          differentialItems: items,
          evidence: evidence.split(/[；;\n]/).map((s) => s.trim()).filter(Boolean),
        },
      );
      ctx.applySnapshot(res);
      setFb({ type: res.premature ? "warn" : "ok", text: res.feedback ?? "诊断已记录。", commGaps: res.commGaps });
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "提交失败" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <FeedbackBox fb={fb} />
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-navy">
          <Stethoscope className="h-4 w-4 text-medteal" /> 诊断提交（可多次修正，版本留痕）
        </p>
        <div className="mt-3 space-y-3">
          <div>
            <Label className="text-xs">主诊断 *</Label>
            <input value={primary} onChange={(e) => setPrimary(e.target.value)}
              placeholder="完整疾病诊断名称（定性 + 定位）"
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
          </div>
          {snapshot.severityGrading !== false && (
            <div>
              <Label className="text-xs">严重度分级</Label>
              <div className="mt-1 flex gap-2">
                {SEVERITIES.map((s) => (
                  <button key={s.value} type="button" onClick={() => setSeverity(s.value)}
                    className={cn(
                      "rounded-md border px-3 py-1.5 text-xs transition",
                      severity === s.value
                        ? s.value === "severe" ? "border-danger-med bg-red-50 text-danger-med" : "border-navy bg-navy text-white"
                        : "border-slate-200 hover:border-navy/40",
                    )}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <Label className="text-xs">病因推断</Label>
            <input value={etiology} onChange={(e) => setEtiology(e.target.value)}
              placeholder="基于证据推断的病因机制（如：何种基础病变 → 何种急性病理过程）"
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
          </div>
          <div>
            <Label className="text-xs">鉴别诊断与依据（逐条填写，每条一个诊断 + 对应依据）</Label>
            <div className="mt-1 space-y-2">
              {ddxItems.map((d, i) => (
                <div key={i} className="flex items-start gap-1.5">
                  <input value={d.name} onChange={(e) => setDdx(i, "name", e.target.value)}
                    placeholder={`鉴别诊断 ${i + 1}（疾病名称）`}
                    className="w-2/5 rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
                  <input value={d.basis} onChange={(e) => setDdx(i, "basis", e.target.value)}
                    placeholder="对应依据（支持或不支持的要点）"
                    className="flex-1 rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
                  <button type="button" onClick={() => setDdxItems((arr) => (arr.length > 1 ? arr.filter((_, j) => j !== i) : arr))}
                    aria-label="删除该条鉴别诊断"
                    className="mt-1.5 rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 hover:text-danger-med">
                    ✕
                  </button>
                </div>
              ))}
              {ddxItems.length < 4 && (
                <button type="button" onClick={() => setDdxItems((arr) => [...arr, { name: "", basis: "" }])}
                  className="rounded-md border border-dashed border-slate-300 px-3 py-1.5 text-xs text-slate-500 hover:border-medteal/50 hover:text-medteal">
                  + 添加一条鉴别诊断
                </button>
              )}
            </div>
          </div>
          <div>
            <Label className="text-xs">诊断依据（逐条或中文分号分隔）</Label>
            <textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} rows={2}
              placeholder="引用支持你诊断的关键证据（病史 / 查体 / 实验室 / 影像各一条以上，分号分隔）"
              className="mt-1 w-full resize-none rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
          </div>
          <Button onClick={() => void submit()} disabled={ctx.disabled || busy || primary.trim().length < 2}
            className="w-full bg-navy text-white hover:bg-navy/90">
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            提交诊断
          </Button>
        </div>
      </div>

      {snapshot.diagnoses.length > 0 && (
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500">诊断版本（{snapshot.diagnoses.length}）</p>
          <div className="mt-2 space-y-2">
            {[...snapshot.diagnoses].reverse().map((d: DiagnosisRecord, i) => (
              <div key={d.id} className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-400">V{snapshot.diagnoses.length - i}</span>
                  <span className="flex-1 text-sm font-medium text-navy-deep">{d.primary}</span>
                  <span className="font-mono text-[11px] text-slate-400">{fmtSimTime(d.at)}</span>
                </div>
                {d.severity && (
                  <p className="mt-1 text-xs text-slate-500">
                    严重度：{SEVERITY_LABEL[d.severity] ?? d.severity}
                    {d.etiology && ` · 病因：${d.etiology}`}
                  </p>
                )}
                {d.differentialItems && d.differentialItems.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5">
                    {d.differentialItems.map((dd, j) => (
                      <li key={j} className="text-[11px] leading-4 text-slate-500">
                        <span className="font-medium text-navy">{dd.name}</span>
                        {dd.basis && <span>：{dd.basis}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
