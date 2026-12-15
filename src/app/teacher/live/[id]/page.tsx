"use client";

// 课堂旁观（只读）：教师查看单个学生会话的实时状态——阶段/模拟时钟/生命体征/操作轨迹/安全事件
// 只读约束：本页不调用任何写接口；会话结束后显示"本次模拟已结束"并停止轮询
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, Eye, FileText, Flag, FlaskConical, HeartPulse, History, Loader2,
  MessageSquareText, RefreshCcw, ShieldAlert, Stethoscope,
} from "lucide-react";
import { TeacherShell } from "@/components/teacher-nav";
import { PageError } from "@/components/page-error";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiFetch, CONDITION_LABEL, fmtSimTime } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import { MODULE_META, stageToModule } from "@/lib/client/status-model";
import type {
  ClinicalNote, CommRecord, ConditionPhase, DiagnosisRecord, DialogueMessage, StageCode, StageReport, Vitals,
} from "@/lib/domain/types";
import { cn } from "@/lib/utils";

interface OrderAnalyteView { name: string; value: number | null; unit?: string; refRange?: string; flag: string; }
interface OrderView {
  orderId: string; name: string; placedAt: number; released: boolean; result: string | null;
  secondReleased: boolean; secondResult: string | null; group: string; source: string;
  analytes: OrderAnalyteView[] | null; secondAnalytes: OrderAnalyteView[] | null; viewed: boolean;
}
interface ExamResultView { id: string; name: string; result: string; at: number; run: string; }
interface TreatmentView { id: string; name?: string; layer?: string; at: number; effectNote?: string; }

interface SpectateData {
  id: string;
  studentName: string;
  caseVersionId: string;
  caseTitle: string;
  status: "active" | "paused" | "completed" | "aborted";
  stage: StageCode;
  state: string;
  stateTitle: string;
  simMinute: number;
  vitals: Vitals;
  prevVitals: Vitals | null;
  condition: ConditionPhase;
  pausedBy: string | null;
  finalScore: number | null;
  completedAt: string | null;
  safety: { code: string; title: string; severity: "warning" | "critical"; at: number }[];
  tutorCount: number;
  timeline: { seq: number; type: string; simMinute: number; label: string }[];
  // 完整诊疗过程
  patient: { name: string; sex: string; age: number; chiefComplaint: string };
  dialogue: DialogueMessage[];
  examResults: ExamResultView[];
  orders: OrderView[];
  diagnoses: DiagnosisRecord[];
  treatments: TreatmentView[];
  communications: CommRecord[];
  note: ClinicalNote | null;
  reports: StageReport[];
  serverTime: string;
}

const STATUS_LABEL: Record<SpectateData["status"], { label: string; cls: string }> = {
  active: { label: "进行中", cls: "border-teal-600/40 bg-teal-050 text-teal-600" },
  paused: { label: "已暂停", cls: "border-warning/40 bg-warning/10 text-warning" },
  completed: { label: "已完成", cls: "border-border bg-bg-page text-text-secondary" },
  aborted: { label: "已中止", cls: "border-border bg-bg-page text-text-secondary" },
};

const POLL_MS = 8000;

export default function SpectatePage() {
  const { me, authError } = useRequireRole("teacher");
  const params = useParams<{ id: string }>();
  const sessionId = params.id;
  const [data, setData] = useState<SpectateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (initial = false) => {
    if (initial) setLoading(true); else setRefreshing(true);
    try {
      const d = await apiFetch<SpectateData>(`/api/teacher/live/${sessionId}/spectate`);
      setData(d);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "旁观数据加载失败");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (me) void load(true);
  }, [me, load]);

  // 进行中轮询；会话结束后停止（"本次模拟已结束"为终态展示）
  const ended = data?.status === "completed" || data?.status === "aborted";
  useEffect(() => {
    if (!data || ended) return;
    const t = setInterval(() => { void load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [data, ended, load]);

  if (authError) return <PageError message={authError} onRetry={() => window.location.reload()} />;
  if (error && !data) return <PageError message={error} onRetry={() => void load(true)} />;
  if (!me || loading || !data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-navy-700/50" />
        <p className="text-xs text-text-secondary">正在校验权限并加载旁观数据…</p>
      </div>
    );
  }

  const statusMeta = STATUS_LABEL[data.status];
  const stageModule = stageToModule(data.stage);
  const condMeta = CONDITION_LABEL[data.condition];
  const v = data.vitals;

  const vitalsCells: { label: string; value: string; danger?: boolean; warn?: boolean }[] = [
    { label: "体温 ℃", value: v.tempC.toFixed(1), danger: v.tempC >= 39.5, warn: v.tempC >= 38.3 || v.tempC < 36 },
    { label: "心率 bpm", value: String(Math.round(v.hr)), danger: v.hr >= 120, warn: v.hr > 100 || v.hr < 60 },
    {
      label: "血压 mmHg",
      value: `${Math.round(v.sbp)}/${Number.isFinite(v.dbp) ? Math.round(v.dbp) : "—"}`,
      danger: v.sbp < 90,
      warn: v.sbp < 100,
    },
    { label: "呼吸 次/分", value: String(Math.round(v.rr)), danger: v.rr > 30, warn: v.rr > 22 || v.rr < 12 },
    { label: "SpO₂ %", value: String(Math.round(v.spo2)), danger: v.spo2 < 90, warn: v.spo2 < 95 },
    { label: "GCS 分", value: String(Math.round(v.gcs)), danger: v.gcs <= 12, warn: v.gcs < 15 },
    { label: "尿量 ml/h", value: String(Math.round(v.urineMlH)), danger: v.urineMlH < 17, warn: v.urineMlH < 30 },
  ];

  return (
    <TeacherShell userName={me.name}>
      {/* 头部：返回 + 标题 + 只读徽章 + 状态 */}
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/teacher/live"
          className="flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-xs text-text-secondary transition-colors duration-150 hover:bg-bg-page hover:text-text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> 返回课堂监控
        </Link>
        <h1 className="flex items-center gap-2 text-[20px] font-semibold text-text-primary">
          <Eye className="h-5 w-5 text-teal-600" /> 旁观 · {data.studentName}
        </h1>
        <span className="rounded border border-navy-700/30 bg-navy-900/5 px-2 py-0.5 text-[10px] font-medium text-navy-700">
          旁观模式 · 只读（不可修改学生答案）
        </span>
        <span className={cn("rounded border px-2 py-0.5 text-[10px] font-medium", statusMeta.cls)}>{statusMeta.label}</span>
        <Button
          variant="outline" size="sm" onClick={() => void load()} disabled={refreshing || ended}
          className="ml-auto border-border text-text-primary hover:bg-bg-page"
        >
          {refreshing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />}
          刷新
        </Button>
      </div>

      {/* 结束态横幅 */}
      {ended && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-3" role="status">
          <Flag className="h-4 w-4 shrink-0 text-text-secondary" />
          <p className="text-sm text-text-primary">
            本次模拟已结束{data.finalScore !== null && <span className="ml-2 font-mono font-semibold">总分 {data.finalScore}</span>}
            {data.completedAt && (
              <span className="ml-2 text-xs text-text-secondary">
                完成于 {new Date(data.completedAt).toLocaleString("zh-CN", { hour12: false })}
              </span>
            )}
          </p>
        </div>
      )}
      {data.status === "paused" && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/5 px-4 py-3" role="status">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
          <p className="text-sm text-text-primary">会话已暂停{data.pausedBy ? `（${data.pausedBy}）` : ""}，学生端暂不可操作。</p>
        </div>
      )}

      {/* 当前状态行 */}
      <section className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <InfoCell label="当前阶段" value={stageModule ? MODULE_META[stageModule].label : "已完成"} sub={`状态 ${data.state} · ${data.stateTitle}`} />
        <InfoCell label="模拟时钟" value={`T+${fmtSimTime(data.simMinute)}`} mono sub={ended ? "终态" : `每 ${POLL_MS / 1000} 秒自动刷新`} />
        <InfoCell label="病情状态" value={condMeta.label} sub={`导师介入 ${data.tutorCount} 次`} />
        <InfoCell
          label="安全事件" value={String(data.safety.length)}
          sub={data.safety.some((e) => e.severity === "critical") ? "含严重事件" : "无严重事件"}
          danger={data.safety.some((e) => e.severity === "critical")}
        />
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* 生命体征（只读） */}
        <section className="rounded-lg border border-border bg-surface p-4">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
            <HeartPulse className="h-4 w-4 text-teal-600" /> 生命体征
            <span className="ml-auto font-mono text-[10px] text-text-secondary/70">T+{fmtSimTime(data.simMinute)}</span>
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {vitalsCells.map((c) => (
              <div
                key={c.label}
                className={cn(
                  "rounded-md border px-2.5 py-2",
                  c.danger ? "border-danger/40 bg-danger/5" : c.warn ? "border-warning/40 bg-warning/5" : "border-border bg-bg-page/60",
                )}
              >
                <p className="text-[10px] text-text-secondary">{c.label}</p>
                <p className={cn(
                  "mt-0.5 font-mono text-base font-semibold tabular-nums",
                  c.danger ? "text-danger" : c.warn ? "text-warning" : "text-text-primary",
                )}>
                  {c.value}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 安全事件（只读） */}
        <section className="rounded-lg border border-border bg-surface p-4">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
            <ShieldAlert className={cn("h-4 w-4", data.safety.length > 0 ? "text-danger" : "text-text-secondary")} /> 安全事件
          </p>
          {data.safety.length === 0 ? (
            <p className="mt-3 text-xs text-text-secondary">暂无安全事件。</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {data.safety.map((e) => (
                <li
                  key={e.code + e.at}
                  className={cn(
                    "rounded-md border px-2.5 py-2 text-xs",
                    e.severity === "critical" ? "border-danger/40 bg-danger/5" : "border-warning/40 bg-warning/5",
                  )}
                >
                  <p className={cn("font-medium", e.severity === "critical" ? "text-danger" : "text-warning")}>{e.title}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-text-secondary">T+{fmtSimTime(e.at)} · {e.code}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* 诊疗过程（只读）：对话记录 / 检查与查体 / 诊断与治疗 / 环节报告 */}
      <section className="mt-4 overflow-hidden rounded-lg border border-border bg-surface">
        <Tabs defaultValue="dialogue">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 pt-3">
            <FileText className="h-4 w-4 text-teal-600" />
            <p className="text-sm font-semibold text-text-primary">诊疗过程</p>
            <TabsList className="ml-auto h-9">
              <TabsTrigger value="dialogue" className="text-xs">对话记录（{data.dialogue.length}）</TabsTrigger>
              <TabsTrigger value="exam" className="text-xs">检查与查体</TabsTrigger>
              <TabsTrigger value="dx" className="text-xs">诊断与治疗</TabsTrigger>
              <TabsTrigger value="report" className="text-xs">环节报告（{data.reports.length}）</TabsTrigger>
            </TabsList>
          </div>
          <div className="max-h-[32rem] overflow-y-auto p-4">
            <TabsContent value="dialogue" className="mt-0"><DialogueTab dialogue={data.dialogue} /></TabsContent>
            <TabsContent value="exam" className="mt-0"><ExamTab examResults={data.examResults} orders={data.orders} /></TabsContent>
            <TabsContent value="dx" className="mt-0"><DxTab diagnoses={data.diagnoses} treatments={data.treatments} communications={data.communications} /></TabsContent>
            <TabsContent value="report" className="mt-0"><ReportTab reports={data.reports} note={data.note} /></TabsContent>
          </div>
        </Tabs>
      </section>

      {/* 操作轨迹（只读时间线） */}
      <section className="mt-4 rounded-lg border border-border bg-surface p-4">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-text-primary">
          <History className="h-4 w-4 text-navy-700" /> 操作轨迹
          <span className="ml-auto font-mono text-[10px] text-text-secondary/70">最近 {data.timeline.length} 条</span>
        </p>
        {data.timeline.length === 0 ? (
          <p className="mt-3 text-xs text-text-secondary">暂无操作记录。</p>
        ) : (
          <ol className="mt-3 max-h-80 space-y-1 overflow-y-auto pr-1">
            {[...data.timeline].reverse().map((t) => (
              <li key={t.seq} className="flex items-baseline gap-2.5 rounded px-2 py-1 text-xs hover:bg-bg-page">
                <span className="w-16 shrink-0 font-mono text-[10px] text-text-secondary/70">T+{fmtSimTime(t.simMinute)}</span>
                <span className="min-w-0 flex-1 truncate text-text-primary" title={t.label}>{t.label}</span>
                <span className="shrink-0 font-mono text-[9px] text-text-secondary/50">#{t.seq}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </TeacherShell>
  );
}

function InfoCell({ label, value, sub, mono = false, danger = false }: {
  label: string; value: string; sub?: string; mono?: boolean; danger?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border bg-surface px-4 py-3", danger ? "border-danger/40" : "border-border")}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary">{label}</p>
      <p className={cn("mt-1 text-base font-semibold", mono && "font-mono tabular-nums", danger ? "text-danger" : "text-text-primary")}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[11px] text-text-secondary">{sub}</p>}
    </div>
  );
}

// ---------- 诊疗过程子组件（只读） ----------

const REPORT_TYPE_LABEL: Record<string, string> = {
  inquiry_report: "问诊报告",
  prelim_diagnosis: "初步诊断报告",
  confirmed_diagnosis: "明确诊断报告",
  treatment_plan: "治疗方案",
};

const SEVERITY_LABEL: Record<string, string> = { mild: "轻症", moderate: "中度", severe: "重症" };

function EmptyHint({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 py-8 text-center">
      <FileText className="h-5 w-5 text-text-secondary/40" />
      <p className="text-xs text-text-secondary">{text}</p>
    </div>
  );
}

function TimeTag({ at }: { at: number }) {
  return <span className="shrink-0 font-mono text-[10px] text-text-secondary/70">T+{fmtSimTime(at)}</span>;
}

function DialogueTab({ dialogue }: { dialogue: DialogueMessage[] }) {
  if (dialogue.length === 0) return <EmptyHint text="暂无对话记录，学生尚未开始问诊或沟通。" />;
  const meta: Record<string, { label: string; bubble: string; align: string }> = {
    student: { label: "学生", bubble: "bg-navy-900 text-white", align: "justify-end" },
    patient: { label: "患者", bubble: "border border-teal-600/30 bg-teal-050 text-text-primary", align: "justify-start" },
    family: { label: "家属", bubble: "border border-warning/30 bg-warning/10 text-text-primary", align: "justify-start" },
    tutor: { label: "导师", bubble: "border border-navy-700/30 bg-navy-900/5 text-navy-700", align: "justify-start" },
    system: { label: "系统", bubble: "bg-bg-page text-text-secondary", align: "justify-center" },
  };
  return (
    <ol className="space-y-2.5">
      {dialogue.map((m) => {
        const r = meta[m.role] ?? meta.system;
        return (
          <li key={m.id} className={cn("flex", r.align)}>
            <div className={cn("max-w-[82%] rounded-lg px-3 py-2", r.bubble)}>
              <p className="flex items-center gap-2 text-[10px] opacity-75">
                <span className="font-semibold">{r.label}</span>
                <span className="font-mono">T+{fmtSimTime(m.at)}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed">{m.content}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ExamTab({ examResults, orders }: { examResults: ExamResultView[]; orders: OrderView[] }) {
  if (examResults.length === 0 && orders.length === 0) return <EmptyHint text="暂无检查与查体记录。" />;
  return (
    <div className="space-y-5">
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <Stethoscope className="h-3.5 w-3.5 text-teal-600" /> 床旁查体（{examResults.length}）
        </p>
        {examResults.length === 0 ? (
          <p className="mt-2 text-xs text-text-secondary/70">尚未执行查体。</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {examResults.map((e) => (
              <li key={`${e.run}-${e.id}`} className="rounded-md border border-teal-600/25 bg-teal-050/40 px-3 py-2">
                <p className="flex items-center gap-2 text-xs font-medium text-text-primary">
                  {e.name}<span className="ml-auto"><TimeTag at={e.at} /></span>
                </p>
                <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-text-secondary">{e.result}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <FlaskConical className="h-3.5 w-3.5 text-teal-600" /> 辅助检查（{orders.length}）
        </p>
        {orders.length === 0 ? (
          <p className="mt-2 text-xs text-text-secondary/70">尚未开立检查。</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {orders.map((o) => (
              <li key={o.orderId} className="rounded-md border border-border bg-bg-page/40 px-3 py-2">
                <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-text-primary">
                  {o.name}
                  <span className={cn("rounded px-1.5 py-px text-[9px] font-medium", o.released ? "bg-success/10 text-success" : "bg-warning/10 text-warning")}>
                    {o.released ? "已回报" : "待回报"}
                  </span>
                  <span className="ml-auto font-mono text-[10px] text-text-secondary/70">{o.source} · T+{fmtSimTime(o.placedAt)}</span>
                </p>
                {o.released && o.analytes && o.analytes.length > 0 && (
                  <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-3">
                    {o.analytes.map((a) => (
                      <div key={a.name} className="rounded bg-surface px-2 py-1 text-[10px] leading-relaxed">
                        <span className="text-text-secondary">{a.name} </span>
                        <span className={cn("font-mono font-semibold", a.flag === "normal" ? "text-text-primary" : a.flag === "critical" ? "text-danger" : "text-warning")}>
                          {a.value ?? "—"}{a.unit ? ` ${a.unit}` : ""}
                        </span>
                        {a.refRange && <span className="block text-text-secondary/60">参考 {a.refRange}</span>}
                      </div>
                    ))}
                  </div>
                )}
                {o.released && o.result && <p className="mt-1.5 whitespace-pre-wrap text-[11px] leading-relaxed text-text-secondary">{o.result}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function DxTab({ diagnoses, treatments, communications }: {
  diagnoses: DiagnosisRecord[]; treatments: TreatmentView[]; communications: CommRecord[];
}) {
  if (diagnoses.length === 0 && treatments.length === 0 && communications.length === 0) {
    return <EmptyHint text="暂无诊断与治疗记录。" />;
  }
  return (
    <div className="space-y-5">
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <FileText className="h-3.5 w-3.5 text-teal-600" /> 诊断（{diagnoses.length}）
        </p>
        {diagnoses.length === 0 ? (
          <p className="mt-2 text-xs text-text-secondary/70">尚未提交诊断。</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {diagnoses.map((d) => (
              <li key={d.id} className="rounded-md border border-border bg-bg-page/40 px-3 py-2">
                <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-text-primary">
                  {d.primary || "（未填写主诊断）"}
                  {d.severity && <span className="rounded bg-navy-900/5 px-1.5 py-px text-[9px] text-navy-700">{SEVERITY_LABEL[d.severity] ?? d.severity}</span>}
                  <span className={cn("rounded px-1.5 py-px text-[9px] font-medium", d.correct ? "bg-success/10 text-success" : "bg-warning/10 text-warning")}>
                    {d.correct ? "方向正确" : "待修正"}
                  </span>
                  <span className="ml-auto"><TimeTag at={d.at} /></span>
                </p>
                {d.etiology && <p className="mt-1 text-[11px] text-text-secondary">病因：{d.etiology}</p>}
                {d.differentialItems && d.differentialItems.length > 0 ? (
                  <ul className="mt-1.5 space-y-1">
                    {d.differentialItems.map((x, i) => (
                      <li key={i} className="text-[11px] text-text-secondary">
                        <span className="font-medium text-text-primary">鉴别{i + 1}：{x.name}</span>{x.basis ? ` — ${x.basis}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : d.differentials.length > 0 && (
                  <p className="mt-1.5 text-[11px] text-text-secondary">鉴别诊断：{d.differentials.join("、")}</p>
                )}
                {d.evidence.length > 0 && <p className="mt-1.5 text-[11px] text-text-secondary">诊断依据：{d.evidence.join("；")}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <HeartPulse className="h-3.5 w-3.5 text-teal-600" /> 治疗（{treatments.length}）
        </p>
        {treatments.length === 0 ? (
          <p className="mt-2 text-xs text-text-secondary/70">尚未下达治疗。</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {treatments.map((t, i) => (
              <li key={`${t.id}-${i}`} className="flex items-baseline gap-2 rounded-md border border-border bg-bg-page/40 px-3 py-1.5 text-xs">
                <span className="font-medium text-text-primary">{t.name ?? t.id}</span>
                {t.layer && <span className="rounded bg-teal-050 px-1.5 py-px text-[9px] text-teal-600">{t.layer}</span>}
                {t.effectNote && <span className="text-[11px] text-text-secondary">{t.effectNote}</span>}
                <span className="ml-auto"><TimeTag at={t.at} /></span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {communications.length > 0 && (
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
            <MessageSquareText className="h-3.5 w-3.5 text-teal-600" /> 医患沟通（{communications.length}）
          </p>
          <ul className="mt-2 space-y-1.5">
            {communications.map((c, i) => (
              <li key={i} className="rounded-md border border-border bg-bg-page/40 px-3 py-2 text-xs">
                <p className="flex items-center gap-2">
                  <span className="font-medium text-text-primary">{c.scenarioId}</span>
                  <span className={cn("rounded px-1.5 py-px text-[9px]", c.confirmedUnderstanding ? "bg-success/10 text-success" : "bg-bg-page text-text-secondary")}>
                    {c.confirmedUnderstanding ? "已确认理解" : "未确认理解"}
                  </span>
                  <span className="ml-auto"><TimeTag at={c.at} /></span>
                </p>
                {c.studentText && <p className="mt-1 whitespace-pre-wrap text-[11px] text-text-secondary">{c.studentText}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ReportTab({ reports, note }: { reports: StageReport[]; note: ClinicalNote | null }) {
  if (reports.length === 0 && !note) return <EmptyHint text="暂无环节报告。" />;
  return (
    <div className="space-y-4">
      {reports.map((r) => (
        <div key={r.id} className="rounded-md border border-border bg-bg-page/40 px-3 py-2.5">
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-text-primary">
            {REPORT_TYPE_LABEL[r.type] ?? r.type}
            {r.round > 1 && <span className="rounded bg-navy-900/5 px-1.5 py-px text-[9px] text-navy-700">第 {r.round} 轮</span>}
            <span className={cn("rounded px-1.5 py-px text-[9px] font-medium", r.evaluation.pass ? "bg-success/10 text-success" : "bg-warning/10 text-warning")}>
              {r.evaluation.score} 分{r.evaluation.pass ? " · 达标" : " · 待完善"}
            </span>
            <span className="ml-auto"><TimeTag at={r.at} /></span>
          </p>
          <dl className="mt-2 space-y-1.5">
            {Object.entries(r.content).map(([k, v]) => (
              <div key={k}>
                <dt className="text-[10px] font-medium text-text-secondary">{k}</dt>
                <dd className="whitespace-pre-wrap text-[11px] leading-relaxed text-text-primary">{v || "（空）"}</dd>
              </div>
            ))}
          </dl>
          {r.evaluation.missing.length > 0 && (
            <p className="mt-2 rounded bg-warning/10 px-2 py-1 text-[10px] text-warning">待补充：{r.evaluation.missing.join("、")}</p>
          )}
        </div>
      ))}
      {note && (
        <div className="rounded-md border border-teal-600/25 bg-teal-050/40 px-3 py-2.5">
          <p className="flex items-center gap-2 text-xs font-semibold text-text-primary">
            病历记录<span className="ml-auto"><TimeTag at={note.savedAt} /></span>
          </p>
          <dl className="mt-2 space-y-1.5">
            {([
              ["主诉", note.chiefComplaint], ["现病史", note.presentHistory], ["查体", note.physicalExam],
              ["辅助检查", note.investigations], ["诊断", note.diagnosis], ["治疗", note.treatment], ["沟通", note.communication],
            ] as [string, string][]).map(([k, v]) => (
              <div key={k}>
                <dt className="text-[10px] font-medium text-text-secondary">{k}</dt>
                <dd className="whitespace-pre-wrap text-[11px] leading-relaxed text-text-primary">{v || "（空）"}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
