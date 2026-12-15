"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, MessageSquareHeart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authHeaders } from "@/lib/client/api";
import type { CommScenarioDto, Snapshot } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { FeedbackBox, postAction, type Feedback, type SheetCtx, type SheetModule } from "./shared";

export function CommSheet({ ctx, snapshot }: { ctx: SheetCtx; snapshot: Snapshot }) {
  const [scenarios, setScenarios] = useState<CommScenarioDto[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [text, setText] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fb, setFb] = useState<Feedback | null>(null);

  // 沟通情境引导：快照 commPrompt.scenarioIds 为当前建议完成的场景（患者/家属已主动追问）
  const suggested = useMemo(
    () => new Set(snapshot.commPrompt?.scenarioIds ?? []),
    [snapshot.commPrompt],
  );

  useEffect(() => {
    fetch(`/api/sessions/${ctx.sessionId}/communications`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d: { scenarios?: CommScenarioDto[] }) => setScenarios(d.scenarios ?? []))
      .catch(() => setScenarios([]));
  }, [ctx.sessionId, snapshot.communications.length]);

  // 自动展开首个"建议且未完成"的场景（面板被引导打开时直接定位，省去查找）
  useEffect(() => {
    if (!scenarios || activeId) return;
    const first = scenarios.find((sc) => suggested.has(sc.id) && !sc.completed);
    if (first) setActiveId(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenarios]);

  async function submit(scenario: CommScenarioDto) {
    setBusy(true);
    setFb(null);
    try {
      const coveredPoints = Object.entries(checked).filter(([, v]) => v).map(([k]) => k);
      const res = await postAction<{
        missedPoints?: string[]; familyReply?: string; snapshot?: Snapshot;
      }>(ctx.sessionId, "communications", {
        scenarioId: scenario.id, coveredPoints, confirmedUnderstanding: confirmed, text,
      });
      ctx.applySnapshot(res);
      const missed = (res.missedPoints ?? []).map((p) => scenario.pointLabels[p] ?? p);
      const baseText = missed.length
        ? `告知完成，但遗漏要点：${missed.join("；")}。家属回应已出现在对话流中。`
        : "告知要点完整，家属回应已出现在对话流中。";
      // 流程衔接：本批建议场景全部完成后，自动打开下一操作面板
      // 查体后告知→写初步诊断报告；检查告知→开立辅助检查；危重/ERCP告知（治疗中）→第二轮治疗方案
      const rest = (scenarios ?? []).filter(
        (sc) => suggested.has(sc.id) && !sc.completed && sc.id !== scenario.id,
      );
      let nextMod: SheetModule | null = null;
      let nextLabel: string | null = null;
      if (rest.length === 0) {
        const stage = res.snapshot?.stage;
        if (scenario.id === "prelim_inform" && stage === "exam") {
          nextMod = "report"; nextLabel = "环节报告 · 初步诊断";
        } else if (scenario.id === "workup_inform" && stage === "workup") {
          nextMod = "order"; nextLabel = "辅助检查 · 开立与判读";
        } else if ((scenario.id === "critical_notice" || scenario.id === "ercp_consent") && stage === "treatment") {
          nextMod = "report"; nextLabel = "环节报告 · 第二轮治疗方案";
        }
      }
      setFb({
        type: missed.length ? "warn" : "ok",
        text: nextLabel ? `${baseText}\n即将自动打开「${nextLabel}」。` : baseText,
      });
      setActiveId(null);
      setChecked({});
      setText("");
      setConfirmed(false);
      if (nextMod && ctx.openSheet) {
        const target = nextMod;
        setTimeout(() => ctx.openSheet?.(target), 1000);
      }
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "提交失败" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <FeedbackBox fb={fb} />
      {scenarios === null ? (
        <p className="py-6 text-center text-xs text-slate-400">加载沟通场景…</p>
      ) : (
        scenarios.map((sc) => (
          <div key={sc.id} className={cn(
            "rounded-lg border p-3.5",
            sc.completed ? "border-medteal/25 bg-medteal-soft/20" : "border-slate-200 bg-white",
          )}>
            <div className="flex items-center gap-2">
              <MessageSquareHeart className={cn("h-4 w-4", sc.completed ? "text-medteal" : "text-slate-400")} />
              <div className="flex-1">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-navy-deep">
                  {sc.title}
                  {suggested.has(sc.id) && !sc.completed && (
                    <span className="rounded-full border border-medteal/40 bg-medteal-soft/40 px-1.5 py-0.5 text-[9px] font-semibold text-medteal">
                      建议此时告知
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-400">建议时机：{sc.stageHint}</p>
              </div>
              {sc.completed ? (
                <span className="text-xs text-medteal">已完成</span>
              ) : activeId === sc.id ? (
                <Button size="sm" variant="ghost" onClick={() => setActiveId(null)} className="h-7 text-xs">收起</Button>
              ) : (
                <Button size="sm" variant="outline" disabled={ctx.disabled}
                  onClick={() => { setActiveId(sc.id); setChecked({}); setText(""); setConfirmed(false); }}
                  className="border-navy/20 text-navy hover:bg-navy/5">
                  开始告知
                </Button>
              )}
            </div>

            {activeId === sc.id && !sc.completed && (
              <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                <div>
                  <p className="text-xs font-medium text-slate-600">勾选你将在说明中覆盖的要点：</p>
                  <div className="mt-1.5 space-y-1.5">
                    {Object.entries(sc.pointLabels).map(([key, label]) => (
                      <label key={key} className="flex items-start gap-2 text-xs leading-5 text-slate-700">
                        <input type="checkbox" checked={!!checked[key]}
                          onChange={(e) => setChecked((p) => ({ ...p, [key]: e.target.checked }))}
                          className="mt-0.5 accent-[#0f766e]" />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4}
                  placeholder="用你会对家属说的话，完整写下告知内容（至少 10 字）…"
                  className="w-full resize-none rounded-md border border-slate-200 px-3 py-2 text-sm leading-6 outline-none focus:border-medteal focus:ring-2 focus:ring-medteal/20" />
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}
                    className="accent-[#0f766e]" />
                  已确认家属理解并获得同意
                </label>
                <Button onClick={() => void submit(sc)} disabled={busy || text.trim().length < 10}
                  className="w-full bg-medteal text-white hover:bg-medteal/90">
                  {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                  完成告知
                </Button>
              </div>
            )}
          </div>
        ))
      )}
      <p className="text-[11px] leading-4 text-slate-400">
        告知内容会进入对话流，家属将据此追问或回应；遗漏要点会在复盘中体现。
      </p>
    </div>
  );
}
