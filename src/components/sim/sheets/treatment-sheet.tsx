"use client";

import { useEffect, useState } from "react";
import { Loader2, Syringe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authHeaders } from "@/lib/client/api";
import type { Snapshot } from "@/lib/client/types";
import { cn } from "@/lib/utils";
import { FeedbackBox, postAction, type Feedback, type SheetCtx } from "./shared";

interface TreatmentDto {
  id: string; name: string; layer: string; requiresDiagnosis: boolean; performed: boolean;
}

const LAYER_LABEL: Record<string, string> = {
  L1: "L1 基础支持",
  L2: "L2 复苏",
  L3: "L3 抗感染",
  L4: "L4 感染源控制",
  L5: "L5 其他",
};

export function TreatmentSheet({ ctx, snapshot }: { ctx: SheetCtx; snapshot: Snapshot }) {
  const [catalog, setCatalog] = useState<TreatmentDto[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fb, setFb] = useState<Feedback | null>(null);

  useEffect(() => {
    fetch(`/api/sessions/${ctx.sessionId}/treatments`, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d: { catalog?: TreatmentDto[] }) => setCatalog(d.catalog ?? []))
      .catch(() => setCatalog([]));
  }, [ctx.sessionId, snapshot.treatments.length]);

  async function perform(treatmentId: string) {
    setBusy(treatmentId);
    setFb(null);
    try {
      const res = await postAction<{
        effectNote?: string; warnings?: string[]; contraindicated?: boolean; snapshot?: Snapshot;
      }>(ctx.sessionId, "treatments", { treatmentId });
      ctx.applySnapshot(res);
      const warns = (res.warnings ?? []).join("");
      if (res.contraindicated) {
        setFb({ type: "danger", text: `安全红线：${res.effectNote ?? "该治疗为明确禁忌"}${warns ? ` ${warns}` : ""}` });
      } else if (warns) {
        setFb({ type: "warn", text: `${res.effectNote ?? "已执行。"} ${warns}` });
      } else {
        setFb({ type: "ok", text: res.effectNote ?? "治疗已执行。" });
      }
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "执行失败" });
    } finally {
      setBusy(null);
    }
  }

  const layers = [...new Set((catalog ?? []).map((t) => t.layer))].sort();

  return (
    <div className="space-y-4">
      <FeedbackBox fb={fb} />
      {catalog === null ? (
        <p className="py-6 text-center text-xs text-slate-400">加载治疗目录…</p>
      ) : (
        layers.map((layer) => (
          <div key={layer}>
            <p className="text-xs font-semibold tracking-wide text-slate-500">{LAYER_LABEL[layer] ?? layer}</p>
            <div className="mt-2 space-y-2">
              {(catalog ?? []).filter((t) => t.layer === layer).map((t) => {
                const locked = t.requiresDiagnosis && snapshot.diagnoses.length === 0;
                return (
                  <div key={t.id} className={cn(
                    "rounded-lg border p-3",
                    t.performed ? "border-medteal/25 bg-medteal-soft/20" : "border-slate-200 bg-white",
                  )}>
                    <div className="flex items-center gap-2">
                      <Syringe className={cn("h-4 w-4 shrink-0", t.performed ? "text-medteal" : "text-slate-400")} />
                      <span className="flex-1 text-sm font-medium leading-5 text-navy-deep">{t.name}</span>
                      {t.performed ? (
                        <span className="text-xs text-medteal">已执行</span>
                      ) : (
                        <Button size="sm" variant="outline"
                          disabled={ctx.disabled || busy !== null || locked}
                          onClick={() => void perform(t.id)}
                          className="border-navy/20 text-navy hover:bg-navy/5">
                          {busy === t.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "执行"}
                        </Button>
                      )}
                    </div>
                    {locked && (
                      <p className="mt-1.5 text-[11px] text-amber-med">需先提交诊断并明确严重度</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
      <p className="text-[11px] leading-4 text-slate-400">
        提醒：治疗顺序与时机会影响病情轨迹——复苏先于血管活性药，感染源控制是根本。禁忌操作将触发安全事件。
      </p>
    </div>
  );
}
