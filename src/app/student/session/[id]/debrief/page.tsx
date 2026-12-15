"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft, BadgeCheck, BookOpenCheck, ChevronDown, CircleAlert, Download, Loader2,
  OctagonX, RefreshCcw, ShieldAlert, Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { authHeaders } from "@/lib/client/api";
import { BRAND_FULL } from "@/lib/brand";
import { CaseBreadcrumb } from "@/components/case-breadcrumb";
import type { DebriefData } from "@/lib/client/types";
import type { DiagnosisRecord, ScoreDimension, ScoreEvent, ScoreItem } from "@/lib/domain/types";
import { HUMAN_CARE_BEHAVIORS, RULE_ADVICE } from "@/lib/domain/rubric-data";
import { cn } from "@/lib/utils";

export default function DebriefPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<DebriefData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/sessions/${params.id}/complete`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: "{}",
        });
        if (res.status === 401 || res.status === 403) {
          router.replace("/");
          return;
        }
        const d = (await res.json()) as DebriefData & { error?: string };
        if (!res.ok || !d.score) {
          setError(d.error ?? "无法生成复盘报告");
          return;
        }
        setData(d);
      } catch {
        setError("网络异常，无法生成复盘报告。请检查网络后重试。");
      }
    })();
  }, [params.id, router]);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-clinical-bg px-6 text-center">
        <CircleAlert className="h-6 w-6 text-amber-med" />
        <p className="max-w-md text-sm leading-6 text-slate-600">{error}</p>
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={() => window.location.reload()}>重新加载</Button>
          <Button variant="ghost" onClick={() => router.push("/student")}>返回课程工作台</Button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-clinical-bg">
        <Loader2 className="h-6 w-6 animate-spin text-navy/50" />
      </div>
    );
  }

  const { score } = data;
  const hasSafety = score.safetyEvents.length > 0;
  // 防御：旧版评分结构（moduleView 口径）无 dimensions，由服务端重评分迁移；此处兜底防空数组崩溃
  const dims = score.dimensions ?? [];
  const radarItems: ScoreItem[] = dims.map((d) => ({
    itemId: d.code, code: d.code, title: d.title, maxPoints: 100,
    rawScore: d.score, finalScore: d.score, rationale: `原始分 ${d.raw}/${d.rawMax}`, evidenceEventIds: [],
  }));
  const bestDim = [...dims].sort((a, b) => b.score - a.score)[0];
  const worstDim = [...dims].sort((a, b) => a.score - b.score)[0];
  const reports = data.snapshot?.reports ?? [];
  // 人文关怀十项行为覆盖（完整标准与得分点仅在复盘展示；由 D5 细目得分推导）
  const commItems = dims.find((d) => d.code === "COMM")?.items ?? [];
  const careRows = HUMAN_CARE_BEHAVIORS.map((b) => {
    const related = commItems.filter((it) => b.codes.includes(it.code));
    const full = related.some((it) => it.finalScore >= it.maxPoints);
    const partial = !full && related.some((it) => it.finalScore > 0);
    return { ...b, status: full ? "full" as const : partial ? "partial" as const : "none" as const };
  });
  // 最新一版诊断（含结构化鉴别诊断条目）
  const lastDx: DiagnosisRecord | undefined = data.snapshot?.diagnoses?.[data.snapshot.diagnoses.length - 1];
  // 扣分与待改进项（任务E：六要素可追溯——哪项/阶段/原因/扣多少/维度/改进建议）
  const improveEvents: ScoreEvent[] = (score.events ?? [])
    .filter((e) => e.eventType === "扣分" || e.eventType === "未覆盖")
    .sort((a, b) => (a.eventType === b.eventType ? 0 : a.eventType === "扣分" ? -1 : 1));

  // 导出评估报告文本：鉴别诊断与依据按「诊断：依据；诊断：依据。」中文分号连接
  function exportReport() {
    const snap = data!.snapshot;
    const sc = data!.score;
    const SEV: Record<string, string> = { mild: "轻型", moderate: "中型", severe: "重型" };
    const lines: string[] = [];
    lines.push(BRAND_FULL);
    lines.push("临床推演评估报告");
    lines.push(`病例：${snap.caseTitle}`);
    lines.push(`完成时间（虚拟）：T+${snap.simMinute} 分钟`);
    lines.push(`综合得分：${sc.finalScore} 分（五维归一化平均）`);
    if (sc.capScore !== null) lines.push(`安全封顶：${sc.capScore} 分`);
    lines.push("");
    lines.push("一、五维岗位胜任力");
    for (const d of sc.dimensions) lines.push(`· ${d.title}：${d.score}/100（原始分 ${d.raw}/${d.rawMax}）`);
    lines.push("");
    lines.push("二、环节报告产出");
    for (const r of snap.reports) lines.push(`【${REPORT_LABEL[r.type] ?? r.type}】${r.evaluation.score} 分 —— ${r.evaluation.comment}`);
    if (lastDx) {
      lines.push("");
      lines.push("三、诊断结论");
      lines.push(`主诊断：${lastDx.primary}${lastDx.severity ? `（${SEV[lastDx.severity] ?? lastDx.severity}）` : ""}`);
      if (lastDx.etiology) lines.push(`病因推断：${lastDx.etiology}`);
      if (lastDx.differentialItems && lastDx.differentialItems.length > 0) {
        lines.push(`鉴别诊断：${lastDx.differentialItems.map((d) => `${d.name}：${d.basis || "依据未填写"}`).join("；")}。`);
      } else if (lastDx.differentials.length > 0) {
        lines.push(`鉴别诊断：${lastDx.differentials.join("；")}。`);
      }
      if (lastDx.evidence.length > 0) lines.push(`诊断依据：${lastDx.evidence.join("；")}。`);
    }
    lines.push("");
    lines.push("四、人文关怀行为覆盖（十项）");
    for (const row of careRows) {
      lines.push(`· ${row.label}：${row.status === "full" ? "已覆盖" : row.status === "partial" ? "部分覆盖" : "未体现"}`);
    }
    if (improveEvents.length > 0) {
      lines.push("");
      lines.push("五、扣分与待改进项（判定阶段｜原因｜扣分｜维度｜改进建议）");
      for (const ev of improveEvents) {
        lines.push(`· 【${ev.eventType}】${ev.ruleName}（${ev.stageLabel}｜${ev.dimensionTitle}${ev.eventType === "扣分" ? `｜扣 ${Math.abs(ev.scoreDelta)} 分` : "｜未得分"}）`);
        lines.push(`  判定：${ev.explanation}`);
        if (ev.advice) lines.push(`  建议：${ev.advice}`);
      }
    }
    if (sc.safetyEvents.length > 0) {
      lines.push("");
      lines.push("六、安全事件");
      for (const e of sc.safetyEvents) lines.push(`- ${e.title}（T+${e.at} 分钟）`);
    }
    lines.push("");
    lines.push(`报告生成时间：${new Date(sc.completedAt).toLocaleString("zh-CN")}`);
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `评估报告-${params.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const REPORT_LABEL: Record<string, string> = {
    inquiry_report: "问诊报告", prelim_diagnosis: "初步诊断报告",
    confirmed_diagnosis: "明确诊断报告", treatment_plan: "治疗方案",
  };

  return (
    <div className="min-h-screen bg-clinical-bg text-navy-deep">
      <header className="border-b border-navy/10 bg-navy text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 lg:px-8">
          <button onClick={() => router.push("/student")}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-white/60 transition hover:bg-white/10 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> 返回工作台
          </button>
          <h1 className="text-sm font-semibold">模拟诊疗复盘报告</h1>
          <span className="ml-auto font-mono text-xs text-white/50">
            {new Date(score.completedAt).toLocaleString("zh-CN", { hour12: false })}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 lg:px-8">
        {/* 疾病导航面包屑（复盘阶段诊断已明确，导航节点名不构成泄露） */}
        {data.snapshot.casePath && (
          <CaseBreadcrumb path={data.snapshot.casePath} className="reveal text-slate-500" />
        )}
        {/* 安全结论优先 */}
        <section className={cn(
          "reveal flex items-start gap-3 rounded-xl border p-5",
          hasSafety ? "border-danger-med/30 bg-red-50" : "border-medteal/30 bg-medteal-soft/30",
        )}>
          {hasSafety
            ? <OctagonX className="mt-0.5 h-6 w-6 shrink-0 text-danger-med" />
            : <BadgeCheck className="mt-0.5 h-6 w-6 shrink-0 text-medteal" />}
          <div className="flex-1">
            <h2 className={cn("font-bold", hasSafety ? "text-danger-med" : "text-medteal")}>
              {hasSafety ? `安全结论：触及 ${score.safetyEvents.length} 条安全红线` : "安全结论：未触及安全红线"}
            </h2>
            {hasSafety ? (
              <ul className="mt-2 space-y-1.5">
                {score.safetyEvents.map((se) => (
                  <li key={se.id} className="rounded-lg border border-danger-med/20 bg-white/70 px-3 py-2 text-xs leading-5 text-danger-med">
                    <span className="font-semibold">{se.title}</span>
                    {se.capScore !== undefined && <span className="ml-2 font-mono">综合分封顶 {se.capScore}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-slate-600">
                危重识别、复苏时机、感染源控制与禁忌用药四条红线均未触发，患者安全底线守住了。
              </p>
            )}
          </div>
          {score.capScore !== null && (
            <span className="rounded-lg border border-danger-med/30 bg-white px-3 py-2 text-center">
              <span className="block font-mono text-lg font-bold text-danger-med">≤{score.capScore}</span>
              <span className="block text-[10px] text-danger-med/70">封顶生效</span>
            </span>
          )}
        </section>

        {/* 分数总览：双视图（不相加） */}
        <section className="grid gap-5 lg:grid-cols-3">
          <div className="reveal reveal-1 rounded-xl border border-navy/10 bg-navy p-6 text-white shadow-sm">
            <p className="data-label text-white/50">FINAL SCORE · 综合评定</p>
            <p className="mt-3 font-mono text-6xl font-bold leading-none text-medteal-soft">{score.finalScore}</p>
            <p className="mt-3 text-xs leading-5 text-white/60">
              五维岗位胜任力均分（各维权重 20%），经安全红线封顶后形成最终成绩。模拟用时 {score.processMetrics.simMinutes} 分钟。
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3 border-t border-white/10 pt-4">
              <div>
                <p className="font-mono text-xl font-semibold">{bestDim.score}<span className="text-xs font-normal text-white/50"> /100</span></p>
                <p className="text-[11px] text-white/50">最佳维度 · {bestDim.title}</p>
              </div>
              <div>
                <p className="font-mono text-xl font-semibold">{worstDim.score}<span className="text-xs font-normal text-white/50"> /100</span></p>
                <p className="text-[11px] text-white/50">待提升维度 · {worstDim.title}</p>
              </div>
            </div>
          </div>

          <div className="reveal reveal-2 rounded-xl border border-navy/10 bg-white p-6 shadow-sm lg:col-span-1">
            <p className="data-label text-slate-400">COMPETENCY RADAR · 五维岗位胜任力</p>
            <Radar items={radarItems} />
          </div>

          <div className="reveal reveal-3 rounded-xl border border-navy/10 bg-white p-6 shadow-sm">
            <p className="data-label text-slate-400">PROCESS · 过程指标</p>
            <dl className="mt-4 space-y-3 text-sm">
              <MetricRow label="自主完成率" value={`${Math.round(score.autonomy.autonomyRate)}%`}
                hint={`导师介入 L1×${score.autonomy.tutorL1} L2×${score.autonomy.tutorL2} L3×${score.autonomy.tutorL3}`} />
              <MetricRow label="重复提问" value={`${score.processMetrics.repeatedQuestions} 次`} />
              <MetricRow label="诊断修正" value={`${score.processMetrics.diagnosisUpdates} 次`} />
              <MetricRow label="沟通要点覆盖" value={`${Math.round(score.processMetrics.commCoverageRate)}%`} />
            </dl>
          </div>
        </section>

        {/* 教练反馈 */}
        <section className="reveal reveal-3 rounded-xl border border-navy/10 bg-white p-6 shadow-sm">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-navy">
            <Sparkles className="h-4.5 w-4.5 text-medteal" /> 复盘教练反馈
          </h3>
          <div className="mt-3">
            <CoachFeedback text={score.feedback} />
          </div>
        </section>

        {/* 环节报告产出 */}
        {reports.length > 0 && (
          <section className="reveal reveal-4 rounded-xl border border-navy/10 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-6 py-4">
              <h3 className="text-sm font-semibold text-navy">环节报告产出（问诊 → 查体 → 辅助检查 → 诊断 → 治疗）</h3>
            </div>
            <ul className="divide-y divide-slate-100">
              {reports.map((r) => (
                <li key={r.id} className="px-6 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium text-navy">
                      {REPORT_LABEL[r.type] ?? r.type}
                      {r.type === "treatment_plan" && <span className="ml-1.5 text-xs text-slate-400">第 {r.round} 次</span>}
                    </p>
                    <span className={cn("font-mono text-sm font-semibold", r.evaluation.pass ? "text-medteal" : "text-amber-med")}>
                      {r.evaluation.score} 分
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-slate-500">{r.evaluation.comment}</p>
                  {r.evaluation.missing.length > 0 && (
                    <p className="mt-1 text-[11px] leading-4 text-amber-med/90">待完善：{r.evaluation.missing.slice(0, 3).join("；")}</p>
                  )}
                  {/* 明确诊断报告：结构化鉴别诊断条目（诊断名：对应依据） */}
                  {r.type === "confirmed_diagnosis" && lastDx?.differentialItems && lastDx.differentialItems.length > 0 && (
                    <ul className="mt-2 space-y-1 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                      {lastDx.differentialItems.map((dd, j) => (
                        <li key={j} className="text-xs leading-5 text-slate-600">
                          <span className="font-medium text-navy">{dd.name}</span>
                          <span>：{dd.basis || "依据未填写"}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 扣分与待改进项（任务E：哪项/阶段/原因/扣多少/维度/改进建议 六要素） */}
        {improveEvents.length > 0 && (
          <section className="reveal reveal-4 rounded-xl border border-navy/10 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-6 py-4">
              <h3 className="text-sm font-semibold text-navy">扣分与待改进项（{improveEvents.length}）</h3>
              <p className="mt-0.5 text-[11px] text-slate-400">含关键遗漏；逐条给出判定阶段、原因、分值、维度与改进建议</p>
            </div>
            <ul className="divide-y divide-slate-100">
              {improveEvents.map((ev) => (
                <li key={ev.scoreEventId} className="px-6 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                      ev.eventType === "扣分" ? "bg-red-50 text-danger-med" : "bg-amber-50 text-amber-med",
                    )}>
                      {ev.eventType === "扣分" ? `扣分 ${ev.scoreDelta}` : "未覆盖 0 分"}
                    </span>
                    <p className="text-sm font-medium text-navy-deep">{ev.ruleName}</p>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{ev.stageLabel}</span>
                    <span className="rounded bg-navy/5 px-1.5 py-0.5 text-[10px] text-navy/70">{ev.dimensionTitle}</span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-slate-600">{ev.explanation}</p>
                  {ev.advice && (
                    <p className="mt-2 rounded-md border-l-[3px] border-medteal bg-medteal-soft/30 px-3 py-2 text-xs leading-5 text-slate-600">
                      <span className="font-semibold text-medteal">改进建议：</span>{ev.advice}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 五维岗位胜任力明细（维度级手风琴：首屏仅 5 行维度摘要，展开查看细目与证据链；默认展开最弱维度） */}
        <section className="reveal reveal-4 rounded-xl border border-navy/10 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-100 px-6 py-4">
            <BookOpenCheck className="h-4.5 w-4.5 text-navy" />
            <h3 className="text-sm font-semibold text-navy">五维岗位胜任力明细（证据可追溯）</h3>
            <span className="ml-auto text-[11px] text-slate-400">点击维度展开细目</span>
          </div>
          <div className="divide-y divide-slate-200">
            {score.dimensions.map((d) => (
              <DimensionGroup
                key={d.code}
                dim={d}
                evidenceIndex={data.evidenceIndex ?? {}}
                careRows={d.code === "COMM" ? careRows : null}
                defaultOpen={d.code === worstDim.code}
              />
            ))}
          </div>
        </section>

        <div className="flex flex-wrap gap-3 pb-10">
          <Button onClick={() => router.push("/student")} className="bg-navy text-white hover:bg-navy/90">
            <RefreshCcw className="mr-1.5 h-4 w-4" /> 再来一轮（重新创建会话）
          </Button>
          <Button variant="outline" onClick={exportReport} className="border-navy/20 text-navy hover:bg-navy/5">
            <Download className="mr-1.5 h-4 w-4" /> 导出评估报告
          </Button>
          <Button variant="outline" onClick={() => router.push("/student/catalog")} className="border-navy/20 text-navy hover:bg-navy/5">
            回顾前置知识
          </Button>
        </div>
      </main>
    </div>
  );
}

/** 复盘教练反馈的轻量 Markdown 渲染：**粗体** / ## 小节 / - 列表 / 1. 有序列表 */
function CoachFeedback({ text }: { text: string }) {
  const blocks = useMemo(() => renderMd(text), [text]);
  return <div className="space-y-2 text-sm leading-7 text-slate-700">{blocks}</div>;
}

function inlineMd(line: string, keyPrefix: string): ReactNode[] {
  // 行内 **粗体**
  const parts = line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**")
      ? <strong key={`${keyPrefix}-${i}`} className="font-semibold text-navy">{p.slice(2, -2)}</strong>
      : <span key={`${keyPrefix}-${i}`}>{p}</span>,
  );
}

function renderMd(text: string): ReactNode[] {
  const lines = text.split(/\r?\n/);
  const out: ReactNode[] = [];
  let listBuf: string[] = [];
  let key = 0;
  const flushList = () => {
    if (listBuf.length === 0) return;
    const items = listBuf;
    listBuf = [];
    out.push(
      <ul key={`ul-${key++}`} className="space-y-1.5 pl-1">
        {items.map((li, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-[11px] h-1 w-1 shrink-0 rounded-full bg-medteal" aria-hidden />
            <span>{inlineMd(li, `li-${key}-${i}`)}</span>
          </li>
        ))}
      </ul>,
    );
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushList(); continue; }
    const heading = line.match(/^\*\*(.+)\*\*$/) ?? line.match(/^#{2,3}\s+(.+)$/);
    if (heading) {
      flushList();
      out.push(
        <p key={`h-${key++}`} className="mt-4 border-l-2 border-medteal pl-2.5 text-[13px] font-bold tracking-wide text-navy first:mt-0">
          {heading[1]}
        </p>,
      );
      continue;
    }
    const bullet = line.match(/^[-•]\s+(.+)$/);
    if (bullet) { listBuf.push(bullet[1]); continue; }
    const ordered = line.match(/^(\d+)[.、]\s*(.+)$/);
    if (ordered) {
      flushList();
      out.push(
        <p key={`o-${key++}`} className="flex gap-2.5">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-navy/10 font-mono text-[10px] font-bold text-navy">{ordered[1]}</span>
          <span className="flex-1">{inlineMd(ordered[2], `ol-${key}`)}</span>
        </p>,
      );
      continue;
    }
    flushList();
    out.push(<p key={`p-${key++}`}>{inlineMd(line, `p-${key}`)}</p>);
  }
  flushList();
  return out;
}

function MetricRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right">
        <span className="font-mono font-semibold text-navy">{value}</span>
        {hint && <span className="block text-[11px] text-slate-400">{hint}</span>}
      </dd>
    </div>
  );
}

function ScoreRow({ item, evidenceIndex }: {
  item: ScoreItem;
  evidenceIndex: Record<string, { label: string; simMinute: number }>;
}) {
  const isDeduction = item.maxPoints === 0;
  const pct = item.maxPoints > 0 ? item.finalScore / item.maxPoints : 0;
  const zeroed = item.finalScore === 0 && item.rawScore > 0;
  const [open, setOpen] = useState(false);
  const hasEvidence = item.evidenceEventIds.length > 0;
  // 去重后的可读证据条目（按模拟时间排序）
  const evidenceItems = item.evidenceEventIds
    .map((id) => evidenceIndex[id])
    .filter((e): e is { label: string; simMinute: number } => !!e)
    .sort((a, b) => a.simMinute - b.simMinute)
    .filter((e, i, arr) => arr.findIndex((x) => x.label === e.label && x.simMinute === e.simMinute) === i);
  return (
    <li className="px-6 py-3.5">
      <button
        type="button"
        onClick={() => hasEvidence && setOpen((v) => !v)}
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-3 text-left",
          hasEvidence && "cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-medteal",
        )}
      >
        <span className="w-24 shrink-0 font-mono text-[11px] text-slate-400">{item.code}</span>
        <span className="flex-1 text-sm font-medium text-navy-deep">
          {item.title}
          {item.stageLabel && (
            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{item.stageLabel}</span>
          )}
          {zeroed && (
            <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 text-[10px] text-danger-med">安全事件归零</span>
          )}
        </span>
        {isDeduction ? (
          <span className={cn("font-mono text-sm font-semibold", item.finalScore < 0 ? "text-danger-med" : "text-slate-400")}>
            {item.finalScore < 0 ? item.finalScore : "0"}<span className="text-xs font-normal text-slate-400"> 扣分</span>
          </span>
        ) : (
          <span className="font-mono text-sm font-semibold text-navy">
            {item.finalScore}<span className="text-xs font-normal text-slate-400">/{item.maxPoints}</span>
          </span>
        )}
        {hasEvidence && (
          <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
        )}
      </button>
      {!isDeduction && (
        <div className="mt-2 flex items-center gap-3 pl-24">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn("h-full rounded-full", pct >= 0.8 ? "bg-medteal" : pct >= 0.5 ? "bg-amber-med/80" : "bg-danger-med/80")}
              style={{ width: `${Math.round(pct * 100)}%` }}
            />
          </div>
        </div>
      )}
      <p className="mt-1.5 pl-24 text-xs leading-5 text-slate-500">{item.rationale}</p>
      {item.finalScore < item.maxPoints && RULE_ADVICE[item.code] && (
        <p className="mt-1 pl-24 text-xs leading-5">
          <span className="font-semibold text-medteal">改进建议：</span>
          <span className="text-slate-500">{RULE_ADVICE[item.code]}</span>
        </p>
      )}
      {open && hasEvidence && (
        <div className="mt-2 ml-24 rounded-lg border-l-[3px] border-medteal bg-clinical-bg/60 px-3 py-2.5">
          <p className="font-mono text-[10px] font-medium uppercase tracking-wide text-slate-400">
            证据链 · {evidenceItems.length} 条可追溯记录
          </p>
          {evidenceItems.length > 0 ? (
            <ul className="mt-2 space-y-1.5">
              {evidenceItems.slice(0, 8).map((e, i) => (
                <li key={i} className="flex items-baseline gap-2 text-xs">
                  <span className="shrink-0 font-mono text-[10px] font-semibold text-medteal">
                    T+{String(Math.floor(e.simMinute / 60)).padStart(2, "0")}:{String(Math.floor(e.simMinute % 60)).padStart(2, "0")}
                  </span>
                  <span className="leading-5 text-slate-600">{e.label}</span>
                </li>
              ))}
              {evidenceItems.length > 8 && (
                <li className="text-[11px] text-slate-400">… 共 {evidenceItems.length} 条，其余从略</li>
              )}
            </ul>
          ) : (
            <p className="mt-1 text-[11px] text-slate-400">事件详情未随快照返回，仅记录 {item.evidenceEventIds.length} 条事件 ID</p>
          )}
        </div>
      )}
    </li>
  );
}

/** 维度级手风琴：摘要行（标题/原始分/得分/迷你进度条）+ 展开细目；COMM 维度附带人文关怀十项覆盖 */
function DimensionGroup({ dim, evidenceIndex, careRows, defaultOpen }: {
  dim: ScoreDimension;
  evidenceIndex: Record<string, { label: string; simMinute: number }>;
  careRows: ((typeof HUMAN_CARE_BEHAVIORS)[number] & { status: "full" | "partial" | "none" })[] | null;
  defaultOpen: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const pct = Math.max(0, Math.min(100, dim.score));
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-4 bg-slate-50/80 px-6 py-3.5 text-left transition hover:bg-slate-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-medteal"
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-navy">
            {dim.title}
            <span className="ml-2 text-xs font-normal text-slate-400">原始分 {dim.raw}/{dim.rawMax}</span>
          </p>
          <div className="mt-1.5 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-200/80">
            <div
              className={cn("h-full rounded-full", pct >= 80 ? "bg-medteal" : pct >= 60 ? "bg-amber-med/80" : "bg-danger-med/80")}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        <span className="font-mono text-sm font-semibold text-medteal">{dim.score}/100</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <>
          <ul className="divide-y divide-slate-100">
            {dim.items.map((item) => (
              <ScoreRow key={item.itemId} item={item} evidenceIndex={evidenceIndex} />
            ))}
          </ul>
          {careRows && (
            <div className="border-t border-slate-100 bg-slate-50/60 px-6 py-4">
              <p className="text-xs font-semibold text-navy">人文关怀行为覆盖（十项）</p>
              <p className="mt-0.5 text-[11px] text-slate-400">由本维度细目得分推导</p>
              <ul className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {careRows.map((row) => (
                  <li key={row.key} className="flex items-center gap-2.5 rounded-md bg-white px-3 py-2">
                    <span className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      row.status === "full" ? "bg-medteal" : row.status === "partial" ? "bg-amber-med" : "bg-slate-300",
                    )} />
                    <span className="flex-1 text-xs text-slate-700">{row.label}</span>
                    <span className={cn(
                      "text-[11px]",
                      row.status === "full" ? "text-medteal" : row.status === "partial" ? "text-amber-med" : "text-slate-400",
                    )}>
                      {row.status === "full" ? "已覆盖" : row.status === "partial" ? "部分覆盖" : "未体现"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Radar({ items }: { items: ScoreItem[] }) {
  const size = 230;
  const cx = size / 2;
  const cy = size / 2 + 6;
  const r = 78;
  const n = items.length;

  const point = (i: number, ratio: number) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + r * ratio * Math.cos(angle), cy + r * ratio * Math.sin(angle)] as const;
  };

  const rings = [0.33, 0.66, 1];
  const valuePath = useMemo(() => {
    if (n === 0) return "";
    return items
      .map((it, i) => {
        const [x, y] = point(i, Math.max(0.06, it.maxPoints > 0 ? it.finalScore / it.maxPoints : 0));
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ") + " Z";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  if (n === 0) return null;
  const alt = items.map((it) => `${it.title} ${it.finalScore}/${it.maxPoints}`).join("，");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto mt-2 w-full max-w-[260px]"
      role="img" aria-label={`五维能力雷达：${alt}`}>
      {rings.map((rr) => (
        <polygon key={rr}
          points={items.map((_, i) => point(i, rr).join(",")).join(" ")}
          fill="none" stroke="#e2e8f0" strokeWidth="1" />
      ))}
      {items.map((_, i) => {
        const [x, y] = point(i, 1);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#e2e8f0" strokeWidth="1" />;
      })}
      <path d={valuePath} fill="rgb(15 118 110 / 0.18)" stroke="#0f766e" strokeWidth="2" strokeLinejoin="round" />
      {items.map((it, i) => {
        const [x, y] = point(i, Math.max(0.06, it.maxPoints > 0 ? it.finalScore / it.maxPoints : 0));
        return <circle key={`p${i}`} cx={x} cy={y} r="3" fill="#0f766e" />;
      })}
      {items.map((it, i) => {
        const [x, y] = point(i, 1.26);
        const short = SHORT_DIM[it.code] ?? it.title.slice(0, 4);
        return (
          <g key={`t${i}`}>
            <text x={x} y={y - 5} textAnchor="middle" dominantBaseline="middle"
              className="fill-slate-500" fontSize="10">
              {short}
            </text>
            <text x={x} y={y + 7} textAnchor="middle" dominantBaseline="middle"
              className="fill-slate-400" fontSize="9" fontFamily="JetBrains Mono, monospace">
              {Math.round(it.finalScore * 10) / 10}
            </text>
          </g>
        );
      })}
      <text x={cx} y={cy - 6} textAnchor="middle" className="fill-navy" fontSize="20" fontWeight="700" fontFamily="JetBrains Mono, monospace">
        {Math.round((items.reduce((a, b) => a + b.finalScore, 0) / items.length) * 10) / 10}
      </text>
      <text x={cx} y={cy + 12} textAnchor="middle" className="fill-slate-400" fontSize="9">
        五维均分
      </text>
    </svg>
  );
}

/** 雷达图维度短标签（按 code 固定映射，避免生硬截断） */
const SHORT_DIM: Record<string, string> = {
  FLOW: "流程规范",
  KNOW: "知识掌握",
  DECIDE: "临床决策",
  THINK: "诊疗思维",
  COMM: "沟通人文",
};
