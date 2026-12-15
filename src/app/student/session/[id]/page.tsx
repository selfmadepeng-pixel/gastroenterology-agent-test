"use client";

// 临床推演工作台（Clinical Reasoning Workspace）
// 三栏任务布局：左 500px 患者观察 / 中 460px 当前任务 / 右 344px 证据笔记
// <1280px 证据板与导师面板收进抽屉，不压缩主任务区。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  CircleAlert, FileBadge, Flag, GraduationCap, Loader2, NotebookPen, PauseCircle, X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { CaseBreadcrumb } from "@/components/case-breadcrumb";
import { PatientColumn } from "@/components/sim/workspace/patient-column";
import { TaskColumn } from "@/components/sim/workspace/task-column";
import { EvidenceColumn } from "@/components/sim/workspace/evidence-column";
import { FinishConfirmDialog, SessionSheetHost, type SheetModule } from "@/components/sim/workspace/sheet-host";
import { TutorHintPanel } from "@/components/clinical/tutor-hint-panel";
import { authHeaders, fmtSimTime } from "@/lib/client/api";
import { macroProgress, macroOf } from "@/lib/client/macro-stages";
import type { Snapshot } from "@/lib/client/types";
import type { TutorIntervention } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

export default function SessionPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const sessionId = params.id;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [userName, setUserName] = useState("学生");
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetModule>(null);
  const [tutorDrawer, setTutorDrawer] = useState(false);
  const [evidenceDrawer, setEvidenceDrawer] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [queuedQuestion, setQueuedQuestion] = useState<{ text: string; nonce: number } | null>(null);
  const [examModeNonce, setExamModeNonce] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const [meRes, res] = await Promise.all([
          fetch("/api/auth/me", { headers: authHeaders() }),
          fetch(`/api/sessions/${sessionId}`, { headers: authHeaders() }),
        ]);
        if (meRes.ok) {
          const me = (await meRes.json()) as { user?: { name?: string } };
          if (me.user?.name) setUserName(me.user.name);
        }
        if (res.status === 401 || res.status === 403) {
          router.replace("/");
          return;
        }
        const data = (await res.json()) as { snapshot?: Snapshot; error?: string };
        if (!data.snapshot) {
          setError(data.error ?? "会话不存在或已丢失（服务重启后演示会话会被重建）。");
          return;
        }
        if (data.snapshot.status === "completed") {
          router.replace(`/student/session/${sessionId}/debrief`);
          return;
        }
        setSnapshot(data.snapshot);
      } catch {
        setError("网络异常，无法连接诊疗台。请检查网络后重试。");
      }
    })();
  }, [sessionId, router]);

  const applyAction = useCallback((res: { snapshot?: Snapshot; tutor?: TutorIntervention | null }) => {
    if (res.snapshot) setSnapshot(res.snapshot);
    if (res.tutor) setTutorDrawer(true);
  }, []);

  const queueQuestion = useCallback((text: string) => {
    setQueuedQuestion({ text, nonce: Date.now() });
  }, []);

  // 请求对话区切入查体模式（查体已融入诊疗对话流）
  const requestExamMode = useCallback(() => {
    setExamModeNonce(Date.now());
  }, []);

  // 沟通情境引导：患者/家属主动发问（快照 commPrompt.nonce 变化）时自动打开告知面板；
  // 仅响应"新推送"（nonce 递增）。以首份快照为基线（含无引导的 0）：
  // 刷新进入时已有引导不强开；新会话首次引导（nonce 0→1）正常弹出。
  const lastCommPromptNonce = useRef<number | null>(null);
  const snapshotLoaded = snapshot !== null;
  const commPromptNonce = snapshot?.commPrompt?.nonce ?? 0;
  useEffect(() => {
    if (!snapshotLoaded) return;
    if (lastCommPromptNonce.current === null) {
      lastCommPromptNonce.current = commPromptNonce;
      return;
    }
    if (commPromptNonce > lastCommPromptNonce.current) setSheet("comm");
    lastCommPromptNonce.current = commPromptNonce;
  }, [snapshotLoaded, commPromptNonce]);

  const ctx = useMemo(
    () => ({
      sessionId,
      disabled: snapshot ? snapshot.status !== "active" : true,
      applySnapshot: applyAction,
      openSheet: setSheet,
    }),
    [sessionId, snapshot, applyAction],
  );

  if (!snapshot) {
    if (error) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-bg-page px-6 text-center">
          <CircleAlert className="h-7 w-7 text-warning" />
          <p className="max-w-md text-sm leading-6 text-text-secondary">{error}</p>
          <div className="flex items-center gap-4 text-sm">
            <button
              onClick={() => window.location.reload()}
              className="rounded-md bg-navy-900 px-4 py-2 text-white transition hover:bg-navy-900/90"
            >
              重新连接
            </button>
            <button onClick={() => router.push("/student")} className="text-text-secondary hover:text-text-primary hover:underline">
              返回临床推演
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <div className="flex flex-col items-center gap-3 text-text-secondary">
          <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
          <p className="font-mono text-xs tracking-widest">CONNECTING TO BEDSIDE…</p>
        </div>
      </div>
    );
  }

  const paused = snapshot.status === "paused";
  const prog = macroProgress(snapshot.stage);
  const macro = macroOf(snapshot.stage);

  return (
    <AppShell
      role="student"
      userName={userName}
      fill
      center={
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {/* 当前病例（窄屏隐藏，面包屑已展示） */}
          <span className="hidden max-w-[180px] truncate text-sm font-medium text-white/90 sm:inline">{snapshot.caseTitle}</span>
          <span className="hidden h-4 w-px shrink-0 bg-white/15 sm:block" />
          {/* 宏观阶段进度：n / 5 + 细线进度条 */}
          <span className="shrink-0 font-mono text-xs text-white/70" title={`宏观阶段：${macro.title}（${macro.desc}）`}>
            <span className="hidden min-[420px]:inline">{macro.title} </span>{prog.current}/{prog.total}
          </span>
          <span className="hidden h-1 w-24 shrink-0 overflow-hidden rounded-full bg-white/15 sm:block">
            <span
              className="block h-full rounded-full bg-teal-500 transition-all duration-200"
              style={{ width: `${(prog.current / prog.total) * 100}%` }}
            />
          </span>
          {/* 虚拟时钟 */}
          <span className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 font-mono text-xs font-semibold tracking-wider text-teal-highlight tabular-nums">
            T+{fmtSimTime(snapshot.simMinute)}
          </span>
          {paused && (
            <span className="flex shrink-0 items-center gap-1 rounded-full border border-amber-400/50 bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
              <PauseCircle className="h-3 w-3" /> 教师已暂停
            </span>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:ml-1">
            {/* 导师抽屉入口 */}
            <TopBarIconButton label="导师启发" onClick={() => setTutorDrawer(true)}>
              <GraduationCap className="h-3.5 w-3.5" />
              {snapshot.tutor.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />}
            </TopBarIconButton>
            {/* 证据抽屉入口（<1280px） */}
            <span className="xl:hidden">
              <TopBarIconButton label="证据笔记" onClick={() => setEvidenceDrawer(true)}>
                <NotebookPen className="h-3.5 w-3.5" />
              </TopBarIconButton>
            </span>
            {/* 版本信息（窄屏隐藏，非核心操作） */}
            <span className="hidden sm:inline-flex">
              <TopBarIconButton label="版本信息" onClick={() => setShowVersions(true)}>
                <FileBadge className="h-3.5 w-3.5" />
              </TopBarIconButton>
            </span>
            <TopBarIconButton label="结束推演" onClick={() => setConfirmEnd(true)}>
              <Flag className="h-3.5 w-3.5" />
            </TopBarIconButton>
          </div>
        </div>
      }
    >
      {/* 疾病导航面包屑（导航节点名口径；页内病例内容仍为中性名） */}
      {snapshot.casePath && (
        <div className="thin-scroll flex h-9 shrink-0 items-center overflow-x-auto whitespace-nowrap border-b border-border bg-surface px-4">
          <CaseBreadcrumb path={snapshot.casePath} />
        </div>
      )}
      {/* 错误与暂停提示条 */}
      {error && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning" role="alert">
          <CircleAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={() => setError(null)} className="text-warning/60 hover:text-warning">知道了</button>
        </div>
      )}
      {paused && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning" role="alert">
          <PauseCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            教师已暂停本次模拟{snapshot.pausedBy ? `（${snapshot.pausedBy}）` : ""}，操作已锁定，等待教师恢复后可继续。
          </span>
        </div>
      )}

      {/* 三栏临床工作区：1440 标准画布 500 / 460 / 344；1280 收窄；<1280 纵向堆叠 + 抽屉 */}
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto xl:overflow-hidden">
        <div
          className={cn(
            "flex min-h-0 flex-col gap-3 p-3 sm:gap-4 sm:p-4",
            "xl:grid xl:h-full xl:grid-cols-[400px_minmax(0,1fr)_320px] xl:overflow-hidden",
            "min-[1440px]:grid-cols-[500px_460px_344px] min-[1440px]:justify-center",
          )}
        >
          {/* 左栏：患者观察（<xl 时排在任务栏之后，DOM 顺序任务优先） */}
          <div className="order-2 min-h-0 xl:order-1 xl:h-full">
            <PatientColumn
              snapshot={snapshot}
              disabled={ctx.disabled}
              onSendQuestion={queueQuestion}
              onOpenExam={requestExamMode}
            />
          </div>

          {/* 中栏：当前任务（页面视觉中心）；手机限高防溢出 */}
          <div className="order-1 h-[min(640px,72vh)] min-h-[420px] min-w-0 xl:order-2 xl:h-full xl:min-h-0">
            <TaskColumn
              sessionId={sessionId}
              snapshot={snapshot}
              disabled={ctx.disabled}
              onApplyAction={applyAction}
              onOpenSheet={setSheet}
              onFinish={() => setConfirmEnd(true)}
              onTutorActivity={() => setTutorDrawer(true)}
              onError={setError}
              queuedQuestion={queuedQuestion}
              onEnterExamMode={requestExamMode}
              examModeRequest={examModeNonce > 0 ? { nonce: examModeNonce } : null}
            />
          </div>

          {/* 右栏：证据笔记（≥1280 常驻） */}
          <div className="order-3 hidden min-h-0 xl:block xl:h-full">
            <EvidenceColumn snapshot={snapshot} onOpenOrder={() => setSheet("order")} />
          </div>
        </div>
      </div>

      {/* 操作面板托管（检查/诊断/治疗/告知/报告；查体已融入对话流） */}
      <SessionSheetHost ctx={ctx} snapshot={snapshot} open={sheet} onOpenChange={setSheet} />

      {/* 结束复盘确认 */}
      <FinishConfirmDialog sessionId={sessionId} snapshot={snapshot} open={confirmEnd} onOpenChange={setConfirmEnd} />

      {/* 导师抽屉（220ms 抽屉进入） */}
      {tutorDrawer && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="导师启发面板">
          <div className="absolute inset-0 bg-navy-950/45" onClick={() => setTutorDrawer(false)} />
          <div className="drawer-in absolute inset-y-0 right-0 w-full max-w-sm border-l border-border bg-surface shadow-[0_8px_24px_rgba(7,27,49,0.12)]">
            <TutorHintPanel
              sessionId={sessionId}
              tutor={snapshot.tutor}
              safety={snapshot.safety}
              taskLabel={macro.title}
              onClose={() => setTutorDrawer(false)}
            />
          </div>
        </div>
      )}

      {/* 证据抽屉（<1280px） */}
      {evidenceDrawer && (
        <div className="fixed inset-0 z-50 xl:hidden" role="dialog" aria-modal="true" aria-label="证据笔记">
          <div className="absolute inset-0 bg-navy-950/45" onClick={() => setEvidenceDrawer(false)} />
          <div className="drawer-in absolute inset-y-0 right-0 flex w-full max-w-sm flex-col border-l border-border bg-surface shadow-[0_8px_24px_rgba(7,27,49,0.12)]">
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <span className="text-sm font-semibold text-text-primary">证据笔记</span>
              <button
                type="button"
                onClick={() => setEvidenceDrawer(false)}
                className="rounded p-1.5 text-text-secondary hover:bg-bg-page hover:text-text-primary"
                aria-label="关闭证据笔记"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <EvidenceColumn snapshot={snapshot} onOpenOrder={() => { setEvidenceDrawer(false); setSheet("order"); }} />
            </div>
          </div>
        </div>
      )}

      {/* 版本信息弹层 */}
      {showVersions && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/45 p-4"
          onClick={() => setShowVersions(false)}
          role="dialog"
          aria-modal="true"
          aria-label="会话版本信息"
        >
          <div className="w-full max-w-sm rounded-lg bg-surface p-5 shadow-[0_8px_24px_rgba(7,27,49,0.12)]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <FileBadge className="h-4.5 w-4.5 text-navy-900" />
              <h3 className="text-sm font-semibold text-text-primary">本会话锁定的版本</h3>
              <button
                type="button"
                onClick={() => setShowVersions(false)}
                className="ml-auto rounded p-1 text-text-secondary hover:bg-bg-page hover:text-text-primary"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-[11px] text-text-secondary">
              创建会话时锁定，全程沿用同一版本，保证评分与内容可追溯。
            </p>
            <dl className="mt-3 space-y-2">
              {([
                ["病例版本", snapshot.versions.caseVersionId],
                ["评量表版本", snapshot.versions.rubricVersionId],
                ["知识发布包", snapshot.versions.knowledgeReleaseId],
                ["提示词版本", snapshot.versions.promptVersionId],
              ] as const).map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-2 rounded-md bg-bg-page px-3 py-2">
                  <dt className="text-xs text-text-secondary">{label}</dt>
                  <dd className="font-mono text-[11px] font-semibold text-text-primary">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </AppShell>
  );
}

/** 顶栏图标按钮（44px 点击区） */
function TopBarIconButton({
  children, label, onClick,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="flex h-[36px] min-w-[36px] items-center justify-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 text-white/70 transition hover:bg-white/10 hover:text-white"
    >
      {children}
    </button>
  );
}
