"use client";

// 证据笔记栏（右栏 344px）：实时结构化证据板
// 单面板 + 分隔线分组：胆道证据标签 / 症状体征 / 实验室检查 / 严重度证据 / 矛盾与待核实
// 每条证据：来源标签 + 名称 + 描述 + mono 时间 + 状态（图标+文字+颜色）
import { useMemo } from "react";
import {
  BookmarkCheck, CheckCheck, CircleDashed, ClipboardCheck, FolderOpen,
} from "lucide-react";
import type { EvidenceCategory, EvidenceItemDto, Snapshot } from "@/lib/client/types";
import { fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import {
  EvidenceSourceTag, SeverityBadge, ClinicalConflictAlert, type EvidenceSource, type SeverityGrade,
} from "@/components/clinical/evidence-primitives";
import { LabResultRow, ORDER_GROUP_ORDER } from "@/components/clinical/lab-result-row";
import { BiliaryEvidenceChips } from "@/components/clinical/biliary-evidence-chip";

const CATEGORY_SOURCE: Record<EvidenceCategory, EvidenceSource> = {
  history: "患者陈述",
  exam: "查体",
  result: "检验",
  diagnosis: "记录",
  treatment: "治疗",
  communication: "告知",
  note: "记录",
  report: "记录",
  marked: "学生标记",
};

interface EvidenceColumnProps {
  snapshot: Snapshot;
  /** 判读入口 → 打开检查面板 */
  onOpenOrder: () => void;
}

export function EvidenceColumn({ snapshot, onOpenOrder }: EvidenceColumnProps) {
  const grouped = useMemo(() => {
    const map = new Map<EvidenceCategory, EvidenceItemDto[]>();
    for (const item of snapshot.evidence) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return map;
  }, [snapshot.evidence]);

  // 症状体征 = 病史 + 查体
  const symptomItems = [...(grouped.get("history") ?? []), ...(grouped.get("exam") ?? [])]
    .sort((a, b) => a.at - b.at);
  const markedItems = grouped.get("marked") ?? [];

  // 严重度证据：由当前体征与证据实时推导（图标+文字+颜色三要素）
  const v = snapshot.vitals;
  const severitySignals = [
    { label: "低血压", value: `${v.sbp}/${v.dbp} mmHg`, hit: v.sbp < 90 },
    { label: "意识改变", value: `GCS ${v.gcs} 分`, hit: v.gcs < 15 },
    { label: "少尿", value: `${v.urineMlH} ml/h`, hit: v.urineMlH < 30 },
  ];

  // TG18 分级：来自最新一版诊断（mild→I / moderate→II / severe→III）
  const latestDx = snapshot.diagnoses[snapshot.diagnoses.length - 1];
  const grade: SeverityGrade | null =
    latestDx?.severity === "mild" ? "I" : latestDx?.severity === "moderate" ? "II" : latestDx?.severity === "severe" ? "III" : null;

  const essentialViewed = snapshot.orders.filter((o) => o.priority === "essential" && o.viewed).length;

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface">
      {/* 面板头 */}
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <FolderOpen className="h-4 w-4 text-navy-700" />
        <h3 className="text-sm font-semibold text-text-primary">证据笔记</h3>
        <span className="ml-auto font-mono text-[10px] text-text-secondary/70">
          {snapshot.evidence.length} 条 · 可溯源
        </span>
      </header>

      <div className="thin-scroll flex-1 overflow-y-auto">
        {/* 证据标签（自动汇聚；组合标签在诊断完成后显示） */}
        <section className="border-b border-border px-4 py-3">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">证据标签</p>
          <BiliaryEvidenceChips snapshot={snapshot} />
        </section>

        {/* 症状体征 */}
        <section className="border-b border-border px-4 py-3">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
            症状体征<span className="ml-1.5 font-mono normal-case text-text-secondary/60">{symptomItems.length}</span>
          </p>
          {symptomItems.length === 0 ? (
            <EmptyLine text="尚未采集——通过对话与查体获取" />
          ) : (
            <ul className="divide-y divide-border/60">
              {symptomItems.map((item) => (
                <EvidenceRow key={item.eventId} item={item} status="collected" />
              ))}
            </ul>
          )}
        </section>

        {/* 实验室检查（真实检查单：等待回报/未判读/已判读） */}
        <section className="border-b border-border px-4 py-3">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
            实验室与影像
            <span className="ml-1.5 font-mono normal-case text-text-secondary/60">
              {essentialViewed}/{snapshot.orders.filter((o) => o.priority === "essential").length} 必查已判读
            </span>
          </p>
          {snapshot.orders.length === 0 ? (
            <EmptyLine text="尚未开立检查——进入证据确认阶段后开立" />
          ) : (
            <div>
              {ORDER_GROUP_ORDER.map(({ key, label }) => {
                const groupOrders = snapshot.orders.filter((o) => o.group === key);
                if (groupOrders.length === 0) return null;
                return (
                  <div key={key} className="mb-2 last:mb-0">
                    <p className="px-3 pb-0.5 pt-1 text-[9px] font-semibold tracking-wider text-text-secondary/70">
                      {label}
                      <span className="ml-1 font-mono font-normal text-text-secondary/50">{groupOrders.length}</span>
                    </p>
                    {groupOrders.map((o) => (
                      <LabResultRow
                        key={o.orderId}
                        order={o}
                        onView={onOpenOrder}
                        priorityLabel={
                          o.priority === "essential"
                            ? { label: "必查", cls: "border-navy-700/30 bg-navy-900/5 text-navy-700" }
                            : undefined
                        }
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 严重度证据 */}
        <section className="border-b border-border px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">严重度证据</p>
            <SeverityBadge grade={grade} source={latestDx?.primary} />
          </div>
          <ul className="divide-y divide-border/60">
            {severitySignals.map((s) => (
              <li key={s.label} className="flex items-center gap-2 py-1.5">
                {s.hit ? (
                  <BookmarkCheck className="h-3.5 w-3.5 shrink-0 text-danger" />
                ) : (
                  <CircleDashed className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                )}
                <span className="text-xs text-text-primary">{s.label}</span>
                <span className={cn(
                  "ml-auto font-mono text-[11px]",
                  s.hit ? "font-semibold text-danger" : "text-text-secondary/70",
                )}>
                  {s.value}
                </span>
                <span className={cn("w-14 text-right text-[10px]", s.hit ? "text-danger" : "text-text-secondary/60")}>
                  {s.hit ? "已出现" : "未出现"}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* 矛盾与待核实 */}
        <section className="px-4 py-3">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-text-secondary">
            矛盾与待核实<span className="ml-1.5 font-mono normal-case text-text-secondary/60">{markedItems.length}</span>
          </p>
          {snapshot.safety.length > 0 && (
            <div className="mb-2">
              <ClinicalConflictAlert
                title="安全风险需立即处理"
                items={snapshot.safety.map((se) => `${se.title}（T+${fmtSimTime(se.at)}）`)}
              />
            </div>
          )}
          {markedItems.length === 0 && snapshot.safety.length === 0 ? (
            <EmptyLine text="暂无标记或矛盾信息——对话中可'标记为证据'" />
          ) : (
            <ul className="divide-y divide-border/60">
              {markedItems.map((item) => (
                <EvidenceRow key={item.eventId} item={item} status="pending" />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** 证据行：来源标签 + 名称 + 描述 + mono 时间 + 状态（图标+文字+颜色） */
function EvidenceRow({ item, status }: { item: EvidenceItemDto; status: "collected" | "pending" }) {
  return (
    <li className="py-2">
      <div className="flex items-center gap-1.5">
        <EvidenceSourceTag source={CATEGORY_SOURCE[item.category]} />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-text-primary">{item.label}</span>
        <span className="shrink-0 font-mono text-[9px] text-text-secondary/70">T+{fmtSimTime(item.at)}</span>
      </div>
      {item.detail && (
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-text-secondary">{item.detail}</p>
      )}
      <p className={cn(
        "mt-0.5 flex items-center gap-1 text-[10px]",
        status === "collected" ? "text-teal-600" : "text-warning",
      )}>
        {status === "collected" ? (
          <><CheckCheck className="h-3 w-3" /> 已采集</>
        ) : (
          <><ClipboardCheck className="h-3 w-3" /> 待核实</>
        )}
      </p>
    </li>
  );
}

function EmptyLine({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-1.5 py-1.5 text-[11px] text-text-secondary/70">
      <CircleDashed className="h-3.5 w-3.5 shrink-0 text-slate-300" /> {text}
    </p>
  );
}
