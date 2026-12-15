"use client";

// 患者观察栏（左栏）：高密度紧凑布局
// ① 患者信息横条（单行）② 生命体征行式列表（4 项核心 + 展开 4 项）③ 床旁观察 Tab 卡（腹痛定位 / 黄疸 / 尿色便色）
import { useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, ChevronDown, Droplets, Eye, HeartPulse, Minus,
  Scan, TriangleAlert, UserRound,
} from "lucide-react";
import type { Snapshot } from "@/lib/client/types";
import { CONDITION_LABEL, fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { AbdominalPainMap, type PainRegion } from "@/components/clinical/abdominal-pain-map";
import { JaundiceObserver, type JaundiceState } from "@/components/clinical/jaundice-observer";
import { UrineStoolScale } from "@/components/clinical/urine-stool-scale";

const REGION_QUESTION: Record<PainRegion, string> = {
  ruq: "您疼痛是在右上腹这个位置吗？会不会向右肩背部放射？",
  epigastric: "疼痛是不是主要在上腹正中、心窝这个位置？",
  periumbilical: "疼痛有没有以肚脐周围为主？",
  rlq: "右下腹这个位置疼不疼？",
  llq: "左下腹这个位置疼不疼？",
  whole: "是整个肚子都疼，还是固定在某一块？",
};

interface PatientColumnProps {
  snapshot: Snapshot;
  disabled: boolean;
  /** 发送真实问诊语句（腹痛定位/尿色便色色阶接线） */
  onSendQuestion: (text: string) => void;
  /** 请求对话区切入查体模式（黄疸观察/查体期腹痛图接线；查体已融入对话流） */
  onOpenExam: () => void;
}

/** 行式体征项：名称 | 当前值(mono) | 趋势 | 参考范围，一行 32px；currentText 可覆盖组合值显示（如 105/68）；current=null 表示未检测 */
function VitalRow({
  label, unit, current, prev, range, abnormal, danger, digits = 0, currentText, valueNote,
}: {
  label: string; unit: string; current: number | null; prev?: number | null; range: string;
  abnormal?: boolean; danger?: boolean; digits?: number;
  /** 组合值显示文本（默认 current.toFixed(digits)） */
  currentText?: string;
  /** 数值旁数据质量提示（如"舒张压缺失""未检测"） */
  valueNote?: string;
}) {
  const delta = prev !== null && prev !== undefined && current !== null ? current - prev : null;
  const tone = danger ? "text-danger" : abnormal ? "text-warning" : "text-text-primary";
  return (
    <div
      className={cn(
        "flex h-8 items-center gap-2 rounded-md px-2",
        danger ? "bg-danger/5" : abnormal ? "bg-warning/5" : "",
      )}
      title={`${label} 正常范围 ${range}${unit ? ` ${unit}` : ""}`}
    >
      <span className="flex w-14 shrink-0 items-center gap-1 text-[11px] text-text-secondary">
        {label}
        {(abnormal || danger) && <TriangleAlert className={cn("h-3 w-3", tone)} aria-label={danger ? "危急" : "异常"} />}
      </span>
      <span className={cn("font-mono text-sm font-semibold tabular-nums", tone)}>{currentText ?? current?.toFixed(digits) ?? "—"}</span>
      <span className="text-[10px] text-text-secondary">{unit}</span>
      {valueNote && (
        <span className="rounded border border-warning/40 bg-warning/10 px-1 py-px text-[9px] text-warning">{valueNote}</span>
      )}
      {delta !== null && (
        <span
          className={cn(
            "flex items-center text-[10px] tabular-nums",
            Math.abs(delta) < 0.01 ? "text-text-secondary" : delta > 0 ? "text-warning" : "text-teal-600",
          )}
          aria-label={`较上次${delta > 0 ? "上升" : delta < 0 ? "下降" : "持平"}`}
        >
          {Math.abs(delta) < 0.01 ? <Minus className="h-3 w-3" /> : delta > 0
            ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
        </span>
      )}
      <span className="ml-auto font-mono text-[9px] text-text-secondary/60">{range}</span>
    </div>
  );
}

type ObserveTab = "pain" | "jaundice" | "urine";

export function PatientColumn({ snapshot, disabled, onSendQuestion, onOpenExam }: PatientColumnProps) {
  const [moreVitals, setMoreVitals] = useState(false);
  const [jaundiceSite, setJaundiceSite] = useState<"sclera" | "skin">("sclera");
  const [tab, setTab] = useState<ObserveTab>("pain");
  const v = snapshot.vitals;
  const prev = snapshot.prevVitals;
  const condMeta = CONDITION_LABEL[snapshot.condition];
  const stage = snapshot.stage;

  // 舒张压数据质量防御：dbp 缺失时血压按 "收缩压/—" 显示，绝不虚构数值，并在日志中标记
  const dbpValid = Number.isFinite(v.dbp);
  useEffect(() => {
    if (!dbpValid) {
      console.warn("[vitals] 舒张压数据缺失（dbp），血压按 收缩压/— mmHg 显示", { sbp: v.sbp, dbp: v.dbp });
    }
  }, [dbpValid, v.sbp, v.dbp]);

  // 黄疸状态：由真实查体结果推导（skin_jaundice 覆盖巩膜+皮肤视诊）
  const jaundice = useMemo<JaundiceState>(() => {
    const r = snapshot.examResults.find((e) => e.id === "skin_jaundice");
    if (!r) return "unobserved";
    if (/未见|无明显|阴性/.test(r.result)) return "none";
    if (/明显|黄染/.test(r.result)) return "obvious";
    return "suspected";
  }, [snapshot.examResults]);

  // 尿色/便色已询问档位：由真实对话记录逐步推导（学生消息命中该档关键词）
  const { urineAsked, stoolAsked } = useMemo(() => {
    const msgs = snapshot.dialogue.filter((m) => m.role === "student").map((m) => m.content).join("\n");
    const hit = (re: RegExp) => re.test(msgs);
    return {
      urineAsked: [
        hit(/浅黄/) ? "light" : "",
        hit(/比平时深|深一些|颜色.*深/) ? "normal" : "",
        hit(/浓茶/) ? "dark" : "",
        hit(/小便量|尿量.*减|明显减/) ? "oliguria" : "",
      ].filter(Boolean),
      stoolAsked: [
        hit(/大便颜色正常|大便.*正常/) ? "normal" : "",
        hit(/变浅|色浅/) ? "pale" : "",
        hit(/陶土|灰白/) ? "clay" : "",
      ].filter(Boolean),
    };
  }, [snapshot.dialogue]);

  // 腹痛定位图交互：问诊期→发送真实问诊语句；查体期→打开查体面板；其余环节锁定
  const painMapMode = stage === "inquiry" ? "ask" : stage === "exam" ? "exam" : "locked";
  const askedPain = snapshot.askedTopics.includes("pain");

  const OBSERVE_TABS: { key: ObserveTab; label: string; icon: typeof Scan }[] = [
    { key: "pain", label: "腹痛定位", icon: Scan },
    { key: "jaundice", label: "黄疸", icon: Eye },
    { key: "urine", label: "尿色便色", icon: Droplets },
  ];

  return (
    <div className="thin-scroll flex h-full flex-col gap-2.5 overflow-y-auto">
      {/* 患者信息横条（单行紧凑） */}
      <section className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900/8 text-navy-700">
            <UserRound className="h-4 w-4" />
          </span>
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-bold text-text-primary">{snapshot.patient.name}</span>
            <span className="text-[11px] text-text-secondary">{snapshot.patient.sex} · {snapshot.patient.age} 岁</span>
            <span className={cn("rounded-full border px-1.5 py-px text-[10px] font-medium", condMeta.cls)}>
              {condMeta.label}
            </span>
          </p>
          <span className="ml-auto flex shrink-0 items-center gap-1 font-mono text-[10px] text-text-secondary/70">
            <Activity className="h-3 w-3" /> {snapshot.state}
            <span className="text-slate-300">|</span> T+{fmtSimTime(snapshot.simMinute)}
          </span>
        </div>
        <p className="mt-1 truncate text-[11px] leading-4 text-text-secondary" title={snapshot.patient.chiefComplaint}>
          <span className="font-medium text-text-primary">患者自述</span>　「{snapshot.patient.chiefComplaint}」
        </p>
      </section>

      {/* 生命体征：行式列表（4 项核心 + 展开 4 项） */}
      <section className="rounded-lg border border-border bg-surface px-2 py-2">
        <header className="mb-1 flex items-center gap-1.5 px-1">
          <HeartPulse className="h-3.5 w-3.5 text-teal-600" />
          <h3 className="text-xs font-semibold text-text-primary">生命体征</h3>
          <span className="ml-auto font-mono text-[9px] text-text-secondary/60">
            T+{fmtSimTime(snapshot.vitalsUpdatedAt)}
          </span>
        </header>
        <div className="space-y-px">
          <VitalRow label="体温" unit="℃" current={v.tempC} prev={prev?.tempC} range="36.0-37.3" digits={1}
            abnormal={v.tempC >= 38.3 || v.tempC < 36} danger={v.tempC >= 39.5} />
          <VitalRow label="心率" unit="bpm" current={v.hr} prev={prev?.hr} range="60-100" digits={0}
            abnormal={v.hr > 100 || v.hr < 60} danger={v.hr >= 120} />
          <VitalRow label="血压" unit="mmHg" current={v.sbp} prev={prev?.sbp} range="90-140" digits={0}
            currentText={`${Math.round(v.sbp)}/${dbpValid ? Math.round(v.dbp) : "—"}`}
            valueNote={dbpValid ? undefined : "舒张压缺失"}
            abnormal={v.sbp < 100} danger={v.sbp < 90} />
          <VitalRow label="SpO₂" unit="%" current={v.spo2} prev={prev?.spo2} range="95-100" digits={0}
            abnormal={v.spo2 < 95} danger={v.spo2 < 90} />
        </div>
        {v.sbp < 90 && (
          <p className="mt-1 flex items-center gap-1 px-2 text-[10px] font-medium text-danger">
            <TriangleAlert className="h-3 w-3" /> 低血压 {v.sbp}/{v.dbp} mmHg（休克风险）
          </p>
        )}
        <button
          type="button"
          onClick={() => setMoreVitals((v2) => !v2)}
          aria-expanded={moreVitals}
          className="mt-1 flex h-7 w-full items-center justify-center gap-1 rounded-md text-[11px] text-text-secondary hover:bg-bg-page hover:text-text-primary"
        >
          {moreVitals ? "收起扩展指标" : "GCS / 尿量 / 呼吸"}
          <ChevronDown className={cn("h-3 w-3 transition-transform duration-150", moreVitals && "rotate-180")} />
        </button>
        {moreVitals && (
          <div className="panel-expand mt-0.5 space-y-px border-t border-border/60 pt-1">
            <VitalRow label="GCS" unit="分" current={v.gcs} prev={prev?.gcs} range="15" digits={0}
              abnormal={v.gcs < 15} danger={v.gcs <= 12} />
            <VitalRow label="尿量" unit="ml/h" current={v.urineMlH} prev={prev?.urineMlH} range="≥30" digits={0}
              abnormal={v.urineMlH < 30} danger={v.urineMlH < 17} />
            <VitalRow label="呼吸" unit="次/分" current={v.rr} prev={prev?.rr} range="12-20" digits={0}
              abnormal={v.rr > 22 || v.rr < 12} danger={v.rr > 30} />
          </div>
        )}
      </section>

      {/* 床旁观察：Tab 卡（腹痛定位 / 黄疸 / 尿色便色），一次只显示一个工具 */}
      <section className="flex min-h-0 flex-1 flex-col rounded-lg border border-border bg-surface">
        <div className="flex items-center gap-0.5 border-b border-border p-1" role="tablist" aria-label="床旁观察工具">
          {OBSERVE_TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "flex h-8 flex-1 items-center justify-center gap-1 rounded-md text-[11px] font-medium transition-colors duration-150",
                tab === key ? "bg-navy-900/[0.06] text-navy-900" : "text-text-secondary hover:text-text-primary",
              )}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3">
          {tab === "pain" && (
            <div role="tabpanel" aria-label="腹痛定位">
              <p className="mb-2 flex items-center justify-between text-[10px] text-text-secondary">
                <span>
                  {painMapMode === "ask" && "点选区域 → 向患者核实"}
                  {painMapMode === "exam" && "点选区域 → 打开腹部查体"}
                  {painMapMode === "locked" && "病史已采集"}
                </span>
              </p>
              <AbdominalPainMap
                highlighted={askedPain ? ["ruq"] : []}
                disabled={disabled || painMapMode === "locked"}
                onSelect={(region) => {
                  if (painMapMode === "ask") onSendQuestion(REGION_QUESTION[region]);
                  else if (painMapMode === "exam") onOpenExam();
                }}
              />
              {askedPain && (
                <p className="mt-2 text-[11px] leading-4 text-text-secondary">
                  患者陈述疼痛位于<span className="font-medium text-teal-600">右上腹</span>（已采集病史）。
                </p>
              )}
            </div>
          )}
          {tab === "jaundice" && (
            <div role="tabpanel" aria-label="黄疸观察">
              <JaundiceObserver
                site={jaundiceSite}
                onSiteChange={setJaundiceSite}
                scleraState={jaundice}
                skinState={jaundice}
                action={
                  jaundice === "unobserved"
                    ? { label: "去查体", onClick: onOpenExam, hint: "对话区 · 查体模式 → 皮肤 · 黄疸评估" }
                    : undefined
                }
              />
            </div>
          )}
          {tab === "urine" && (
            <div role="tabpanel" aria-label="尿色与粪便颜色">
              <UrineStoolScale
                urineAsked={urineAsked}
                stoolAsked={stoolAsked}
                disabled={disabled || stage !== "inquiry"}
                onAskUrine={(step) => onSendQuestion(step.question)}
                onAskStool={(step) => onSendQuestion(step.question)}
              />
              {stage !== "inquiry" && urineAsked.length === 0 && (
                <p className="mt-2 text-[10px] text-text-secondary/70">尿色/便色询问仅在病情采集阶段可用。</p>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
