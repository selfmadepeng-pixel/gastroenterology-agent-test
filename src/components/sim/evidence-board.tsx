"use client";

import { useMemo, useState } from "react";
import {
  ChevronDown, ClipboardCheck, FileText, FlaskConical, FolderOpen, Hand,
  MessageSquareHeart, ScrollText, Stethoscope, Syringe,
} from "lucide-react";
import type { EvidenceCategory, EvidenceItemDto, Snapshot } from "@/lib/client/types";
import { fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";

const CATEGORY_META: Record<EvidenceCategory, { label: string; icon: typeof FileText }> = {
  history: { label: "已获取病史事实", icon: FileText },
  exam: { label: "已执行查体", icon: Hand },
  result: { label: "已释放检查结果", icon: FlaskConical },
  diagnosis: { label: "诊断证据", icon: Stethoscope },
  treatment: { label: "已执行治疗", icon: Syringe },
  communication: { label: "已完成告知", icon: MessageSquareHeart },
  note: { label: "病历记录", icon: ScrollText },
  report: { label: "环节报告", icon: ClipboardCheck },
  marked: { label: "学生标记证据", icon: FileText },
};

// 证据板主分类（7 类 + 待补项）
const MAIN_CATEGORIES: EvidenceCategory[] = [
  "history", "exam", "result", "diagnosis", "treatment", "communication", "note",
];

/** 计算待补项（基于当前进度的缺口提示） */
function computeGaps(snapshot: Snapshot): string[] {
  const gaps: string[] = [];
  const aCov = snapshot.topicCoverage.A;
  if (aCov.asked < aCov.total) gaps.push(`关键病史尚缺 ${aCov.total - aCov.asked} 项（腹痛/发热寒战/黄疸/尿量神志）`);
  const bCov = snapshot.topicCoverage.B;
  if (bCov.asked < bCov.total) gaps.push(`重要病史尚缺 ${bCov.total - bCov.asked} 项（既往/用药/院外经过）`);
  const essentialViewed = snapshot.orders.filter((o) => o.priority === "essential" && o.viewed).length;
  const essentialTotal = snapshot.orders.filter((o) => o.priority === "essential").length;
  if (essentialTotal > 0 && essentialViewed < essentialTotal) {
    gaps.push(`${essentialTotal - essentialViewed} 项必查结果未判读`);
  }
  if (snapshot.stage === "done" && !snapshot.note) gaps.push("病历尚未书写保存");
  return gaps;
}

export function EvidenceBoard({ snapshot }: { snapshot: Snapshot }) {
  const [open, setOpen] = useState<Record<string, boolean>>({ history: true });
  const gaps = useMemo(() => computeGaps(snapshot), [snapshot]);

  const grouped = useMemo(() => {
    const map = new Map<EvidenceCategory, EvidenceItemDto[]>();
    for (const item of snapshot.evidence) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return map;
  }, [snapshot.evidence]);

  const toggle = (key: string) => setOpen((m) => ({ ...m, [key]: !m[key] }));

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <FolderOpen className="h-4 w-4 text-navy" />
        <h3 className="text-sm font-semibold text-navy">证据板</h3>
        <span className="ml-auto font-mono text-[10px] text-slate-400">
          {snapshot.evidence.length} 条 · 可溯
        </span>
      </div>
      <div className="flex-1 space-y-1.5 overflow-y-auto p-2 thin-scroll">
        {MAIN_CATEGORIES.map((cat) => {
          const meta = CATEGORY_META[cat];
          const list = grouped.get(cat) ?? [];
          const Icon = meta.icon;
          const isOpen = open[cat] ?? false;
          return (
            <div key={cat} className="overflow-hidden rounded-lg border border-slate-100">
              <button
                type="button"
                onClick={() => toggle(cat)}
                className="flex w-full items-center gap-2 bg-clinical-bg/60 px-2.5 py-2 text-left transition hover:bg-clinical-bg"
                aria-expanded={isOpen}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-medteal" />
                <span className="text-xs font-medium text-navy">{meta.label}</span>
                <span className={cn(
                  "ml-auto rounded-full px-1.5 py-0.5 font-mono text-[10px]",
                  list.length > 0 ? "bg-medteal/10 text-medteal" : "bg-slate-100 text-slate-400",
                )}>
                  {list.length}
                </span>
                <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && (
                <ul className="divide-y divide-slate-50">
                  {list.length === 0 && (
                    <li className="px-3 py-2 text-[11px] text-slate-400">暂无记录</li>
                  )}
                  {list.map((item) => (
                    <li key={item.eventId} className="px-3 py-1.5">
                      <p className="text-[11px] leading-4 text-navy-deep">{item.label.replace(/^[^·]+· /, "")}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[9px] text-slate-400">
                        <span>{fmtSimTime(item.at)}</span>
                        <span className="text-slate-300">·</span>
                        <span className="truncate">{item.eventId}</span>
                        {item.detail && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="truncate font-sans">{item.detail}</span>
                          </>
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}

        {/* 待补项 */}
        <div className="overflow-hidden rounded-lg border border-amber-med/20">
          <button
            type="button"
            onClick={() => toggle("gaps")}
            className="flex w-full items-center gap-2 bg-amber-50/60 px-2.5 py-2 text-left transition hover:bg-amber-50"
            aria-expanded={open.gaps ?? false}
          >
            <ClipboardCheck className="h-3.5 w-3.5 shrink-0 text-amber-med" />
            <span className="text-xs font-medium text-amber-med">待补项</span>
            <span className={cn(
              "ml-auto rounded-full px-1.5 py-0.5 font-mono text-[10px]",
              gaps.length > 0 ? "bg-amber-med/10 text-amber-med" : "bg-slate-100 text-slate-400",
            )}>
              {gaps.length}
            </span>
            <ChevronDown className={cn("h-3.5 w-3.5 text-amber-med/60 transition-transform", (open.gaps ?? false) && "rotate-180")} />
          </button>
          {(open.gaps ?? false) && (
            <ul className="divide-y divide-amber-50">
              {gaps.length === 0 && (
                <li className="px-3 py-2 text-[11px] text-slate-400">当前无待补项</li>
              )}
              {gaps.map((g) => (
                <li key={g} className="px-3 py-1.5 text-[11px] leading-4 text-amber-med/90">{g}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
