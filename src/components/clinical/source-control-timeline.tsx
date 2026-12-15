"use client";

// SourceControlTimeline · 胆道源控制时间轴（复苏→抗感染→源控制→支持 时序可见）
import { CheckCircle2, CircleDashed } from "lucide-react";
import type { SnapshotTreatment } from "@/lib/client/types";
import { fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";

const LAYER_META: Record<string, { label: string; desc: string }> = {
  resuscitation: { label: "初始复苏", desc: "液体复苏 / 灌注评估" },
  anti_infection: { label: "抗感染", desc: "覆盖胆道病原体" },
  source_control: { label: "胆道源控制", desc: "ERCP/PTCD/手术引流" },
  supportive: { label: "支持治疗", desc: "器官支持与对症" },
};
const LAYER_ORDER = ["resuscitation", "anti_infection", "source_control", "supportive"];

export function SourceControlTimeline({ treatments }: { treatments: SnapshotTreatment[] }) {
  return (
    <ol className="relative space-y-0" aria-label="胆道源控制时间轴">
      {LAYER_ORDER.map((layer, i) => {
        const meta = LAYER_META[layer];
        const items = treatments.filter((t) => t.layer === layer);
        const done = items.length > 0;
        const last = i === LAYER_ORDER.length - 1;
        return (
          <li key={layer} className="relative flex gap-2.5 pb-3.5 last:pb-0">
            {!last && <span className="absolute left-[7px] top-4 h-full w-px bg-border" aria-hidden />}
            <span className="relative z-10 mt-0.5 shrink-0">
              {done
                ? <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
                : <CircleDashed className="h-3.5 w-3.5 text-slate-300" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("flex items-baseline gap-1.5 text-xs", done ? "font-semibold text-text-primary" : "text-text-secondary")}>
                {meta.label}
                <span className="text-[10px] font-normal text-text-secondary/70">{meta.desc}</span>
              </p>
              {done && (
                <ul className="mt-1 space-y-0.5">
                  {items.map((t) => (
                    <li key={`${t.id}-${t.at}`} className="flex items-baseline gap-1.5 text-[11px] leading-4 text-text-primary/85">
                      <span className="font-mono text-[9px] text-teal-600 tabular-nums">{fmtSimTime(t.at)}</span>
                      {t.name ?? t.id}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
