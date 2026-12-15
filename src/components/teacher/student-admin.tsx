"use client";

// ============================================================
// 教师驾驶舱 · 学生管理模块
// 名册学生按 专业 → 班级子夹 组织；每生可展开学情（复用评分详情统计口径：
// 五维均值/均分/真实用时/安全事件）与编辑（姓名/专业/班级/重置密码/停用启用）。
// 与课堂监控同源标记：模拟中（活跃会话）/ 安全风险（活跃会话安全事件或危急状态）。
// ============================================================

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, ChevronDown, ChevronRight, KeyRound, Loader2, Pencil, Radio,
  ShieldAlert, UserRoundX, Users,
} from "lucide-react";
import { apiFetch, fmtSimTime } from "@/lib/client/api";
import { cn } from "@/lib/utils";

interface StudentStats {
  sessions: number; completed: number; avgScore: number | null; bestScore: number | null;
  avgRealMinutes: number | null; safetyCount: number; lastAt: string | null;
  dims: { code: string; title: string; avg: number }[] | null;
}
interface StudentRow {
  id: string; username: string; name: string; major: string; className: string;
  disabled: boolean;
  flags: { simulating: boolean; safetyRisk: boolean };
  active: { sessionId: string; caseTitle: string; simMinute: number; paused: boolean; state: string; safetyCount: number } | null;
  stats: StudentStats;
  recentSessions: {
    id: string; caseTitle: string; status: string; finalScore: number | null;
    realMinutes: number | null; completedAt: string | null; safetyCount: number;
  }[];
}
interface ClassGroup {
  className: string;
  students: StudentRow[];
  summary: { total: number; simulating: number; safetyRisk: number; practiced: number; avgScore: number | null };
}
interface StudentsData {
  groups: { major: string; classes: ClassGroup[] }[];
  summary: { total: number; simulating: number; safetyRisk: number; practiced: number };
}

export function StudentAdmin() {
  const router = useRouter();
  const [data, setData] = useState<StudentsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openClasses, setOpenClasses] = useState<Set<string>>(new Set());
  const [openStudent, setOpenStudent] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const d = await apiFetch<StudentsData>("/api/teacher/students");
      setData(d);
      // 首次加载默认展开所有班级子夹
      setOpenClasses((prev) => prev.size > 0 ? prev : new Set(d.groups.flatMap((g) => g.classes.map((c) => c.className))));
    } catch (e) {
      setError(e instanceof Error ? e.message : "学生管理数据加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const toggleClass = (cls: string) => {
    setOpenClasses((prev) => {
      const next = new Set(prev);
      if (next.has(cls)) next.delete(cls); else next.add(cls);
      return next;
    });
  };

  return (
    <section className="mt-5 rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3.5">
        <Users className="h-4 w-4 text-teal-600" aria-hidden />
        <h2 className="text-sm font-semibold text-text-primary">学生管理</h2>
        {data && (
          <span className="ml-1 flex flex-wrap items-center gap-2 font-mono text-xs text-text-secondary">
            <span>{data.summary.total} 人</span>
            {data.summary.simulating > 0 && (
              <span className="flex items-center gap-1 text-teal-600">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-500 opacity-60" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-teal-600" />
                </span>
                模拟中 {data.summary.simulating}
              </span>
            )}
            {data.summary.safetyRisk > 0 && (
              <span className="text-danger">安全风险 {data.summary.safetyRisk}</span>
            )}
            <span>已练习 {data.summary.practiced}</span>
          </span>
        )}
        <button
          type="button"
          onClick={() => void load(true)}
          className="ml-auto text-xs text-teal-600 transition-colors duration-150 hover:text-teal-500"
        >
          刷新
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-text-secondary" />
        </div>
      ) : error ? (
        <div className="px-5 py-8 text-center">
          <p className="text-sm text-danger">{error}</p>
          <button type="button" onClick={() => void load()} className="mt-2 text-xs text-teal-600 hover:text-teal-500">重试</button>
        </div>
      ) : !data ? null : (
        <div className="divide-y divide-border">
          {data.groups.map((g) => (
            <div key={g.major}>
              <p className="bg-bg-page px-5 py-2 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                {g.major}
                <span className="ml-2 font-mono font-normal">
                  {g.classes.reduce((n, c) => n + c.summary.total, 0)} 人 · {g.classes.length} 个班
                </span>
              </p>
              {g.classes.map((c) => (
                <ClassBlock
                  key={c.className}
                  group={c}
                  open={openClasses.has(c.className)}
                  onToggle={() => toggleClass(c.className)}
                  openStudent={openStudent}
                  onToggleStudent={(id) => setOpenStudent((cur) => (cur === id ? null : id))}
                  onChanged={() => void load(true)}
                  onGoLive={() => router.push("/teacher/live")}
                  onGoSession={(sid) => router.push(`/teacher/sessions/${sid}`)}
                  onSpectate={(sid) => router.push(`/teacher/live/${sid}`)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------- 班级子夹 ----------
function ClassBlock({
  group, open, onToggle, openStudent, onToggleStudent, onChanged, onGoLive, onGoSession, onSpectate,
}: {
  group: ClassGroup;
  open: boolean;
  onToggle: () => void;
  openStudent: string | null;
  onToggleStudent: (id: string) => void;
  onChanged: () => void;
  onGoLive: () => void;
  onGoSession: (sessionId: string) => void;
  onSpectate: (sessionId: string) => void;
}) {
  const { summary } = group;
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-5 py-3 text-left transition-colors duration-150 hover:bg-bg-page"
      >
        {open
          ? <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden />
          : <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden />}
        <span className="text-sm font-medium text-text-primary">{group.className}</span>
        <span className="ml-auto flex flex-wrap items-center justify-end gap-2 font-mono text-[11px] text-text-secondary">
          <span>{summary.total} 人</span>
          {summary.simulating > 0 && <span className="text-teal-600">模拟中 {summary.simulating}</span>}
          {summary.safetyRisk > 0 && <span className="text-danger">风险 {summary.safetyRisk}</span>}
          <span>已练习 {summary.practiced}</span>
          {summary.avgScore !== null && <span>班均分 {summary.avgScore}</span>}
        </span>
      </button>
      {open && (
        <ul className="divide-y divide-border border-t border-border">
          {group.students.map((s) => (
            <StudentItem
              key={s.id}
              student={s}
              open={openStudent === s.id}
              onToggle={() => onToggleStudent(s.id)}
              onChanged={onChanged}
              onGoLive={onGoLive}
              onGoSession={onGoSession}
              onSpectate={onSpectate}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- 学生行 + 展开详情 ----------
function StudentItem({
  student: s, open, onToggle, onChanged, onGoLive, onGoSession, onSpectate,
}: {
  student: StudentRow;
  open: boolean;
  onToggle: () => void;
  onChanged: () => void;
  onGoLive: () => void;
  onGoSession: (sessionId: string) => void;
  onSpectate: (sessionId: string) => void;
}) {
  const st = s.stats;
  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
        className="flex cursor-pointer flex-wrap items-center gap-3 px-5 py-2.5 transition-colors duration-150 hover:bg-bg-page"
      >
        <span className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold",
          s.disabled ? "bg-bg-page text-text-secondary/60" : "bg-teal-050 text-teal-600",
        )}>
          {s.name.slice(0, 1)}
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium text-text-primary">
            {s.name}
            {s.disabled && <span className="rounded bg-bg-page px-1.5 py-0.5 text-[10px] text-text-secondary">已停用</span>}
          </p>
          <p className="font-mono text-[11px] text-text-secondary">{s.username}</p>
        </div>
        {/* 与课堂监控同源标记 */}
        <span className="flex items-center gap-1.5">
          {s.flags.simulating && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onGoLive(); }}
              title={s.active ? `${s.active.caseTitle} · ${s.active.paused ? "已暂停" : "进行中"}` : "进行中"}
              className="flex items-center gap-1 rounded bg-teal-050 px-2 py-0.5 text-[10px] font-medium text-teal-600 transition-colors hover:bg-teal-600 hover:text-white"
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-500 opacity-60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-teal-600" />
              </span>
              模拟中
            </button>
          )}
          {s.flags.safetyRisk && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onGoLive(); }}
              title="活跃会话存在安全事件或危急病情，点击前往课堂监控"
              className="flex items-center gap-1 rounded bg-danger/10 px-2 py-0.5 text-[10px] font-medium text-danger transition-colors hover:bg-danger hover:text-white"
            >
              <ShieldAlert className="h-3 w-3" aria-hidden />
              安全风险
            </button>
          )}
        </span>
        <span className="ml-auto font-mono text-[11px] text-text-secondary">
          {st.sessions === 0
            ? "未练习"
            : `练习 ${st.sessions} 次 · 完成 ${st.completed}${st.avgScore !== null ? ` · 均分 ${st.avgScore}` : ""}${st.safetyCount > 0 ? ` · 安全×${st.safetyCount}` : ""}`}
        </span>
        {open
          ? <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden />
          : <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden />}
      </div>
      {open && (
        <StudentDetail student={s} onChanged={onChanged} onGoSession={onGoSession} onSpectate={onSpectate} />
      )}
    </li>
  );
}

// ---------- 学生详情：学情（复用评分详情统计口径）+ 编辑 ----------
function StudentDetail({
  student: s, onChanged, onGoSession, onSpectate,
}: {
  student: StudentRow;
  onChanged: () => void;
  onGoSession: (sessionId: string) => void;
  onSpectate: (sessionId: string) => void;
}) {
  const st = s.stats;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(s.name);
  const [major, setMajor] = useState(s.major);
  const [className, setClassName] = useState(s.className);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const patch = async (body: Record<string, unknown>, busyKey: string, okText: string) => {
    try {
      setBusy(busyKey);
      setEditError(null);
      setNotice(null);
      await apiFetch(`/api/teacher/students/${s.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setNotice(okText);
      onChanged();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(null);
    }
  };

  const kpis = [
    { label: "练习会话", value: st.sessions },
    { label: "已完成", value: st.completed },
    { label: "平均分", value: st.avgScore ?? "—" },
    { label: "最好成绩", value: st.bestScore ?? "—" },
    { label: "平均用时", value: st.avgRealMinutes !== null ? `${st.avgRealMinutes}′` : "—" },
    { label: "安全事件", value: st.safetyCount, danger: st.safetyCount > 0 },
  ];

  return (
    <div className="border-t border-border bg-bg-page/50 px-5 py-4">
      <div className="grid items-start gap-4 xl:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          {/* 学情统计（评分详情同口径） */}
          <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
            {kpis.map((k) => (
              <div key={k.label} className="rounded-md border border-border bg-surface p-2.5 text-center">
                <p className={cn(
                  "font-mono text-lg font-bold leading-6",
                  k.danger ? "text-danger" : "text-text-primary",
                )}>
                  {k.value}
                </p>
                <p className="mt-0.5 text-[10px] text-text-secondary">{k.label}</p>
              </div>
            ))}
          </div>

          {/* 五维均值（rubric 五维口径；无完成会话空态） */}
          <div className="mt-3 rounded-md border border-border bg-surface p-3">
            <p className="text-[11px] font-medium text-text-secondary">岗位胜任力五维均值</p>
            {st.dims ? (
              <div className="mt-2 space-y-1.5">
                {st.dims.map((d) => (
                  <div key={d.code} className="flex items-center gap-2 text-[11px]">
                    <span className="w-28 shrink-0 truncate text-text-secondary">{d.title}</span>
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-bg-page">
                      <div
                        className={cn("h-full rounded-full", d.avg >= 85 ? "bg-success" : d.avg >= 60 ? "bg-teal-600" : "bg-warning")}
                        style={{ width: `${Math.min(100, d.avg)}%` }}
                      />
                    </div>
                    <span className="w-10 shrink-0 text-right font-mono text-text-primary">{d.avg}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-text-secondary">暂无练习记录，五维统计将在该生完成首次推演后生成。</p>
            )}
          </div>

          {/* 最近会话 */}
          {s.recentSessions.length > 0 && (
            <div className="mt-3 rounded-md border border-border bg-surface">
              <p className="border-b border-border px-3 py-2 text-[11px] font-medium text-text-secondary">最近会话</p>
              <ul className="divide-y divide-border">
                {s.recentSessions.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                    <span className="min-w-0 flex-1 truncate text-text-primary">{r.caseTitle}</span>
                    {r.safetyCount > 0 && (
                      <span className="rounded bg-danger/10 px-1.5 py-0.5 text-[10px] text-danger">安全×{r.safetyCount}</span>
                    )}
                    <span className="font-mono text-[11px] text-text-secondary">
                      {r.status === "completed"
                        ? `${r.finalScore ?? "—"} 分${r.realMinutes !== null ? ` · ${r.realMinutes}′` : ""}`
                        : "进行中"}
                    </span>
                    <button
                      type="button"
                      onClick={() => (r.status === "completed" ? onGoSession(r.id) : onSpectate(r.id))}
                      className="rounded border border-border px-2 py-0.5 text-[10px] text-text-primary transition-colors hover:bg-bg-page"
                    >
                      {r.status === "completed" ? "评分详情" : "旁观"}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* 编辑管理 */}
        <aside className="rounded-md border border-border bg-surface">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Pencil className="h-3.5 w-3.5 text-teal-600" aria-hidden />
            <p className="text-[11px] font-semibold text-text-primary">账号管理</p>
          </div>
          <div className="space-y-2 p-3">
            {editing ? (
              <>
                <label className="block text-[11px] text-text-secondary">
                  姓名
                  <input value={name} onChange={(e) => setName(e.target.value)}
                    className="mt-0.5 h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-text-primary focus:border-teal-600 focus:outline-none" />
                </label>
                <label className="block text-[11px] text-text-secondary">
                  专业
                  <input value={major} onChange={(e) => setMajor(e.target.value)}
                    className="mt-0.5 h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-text-primary focus:border-teal-600 focus:outline-none" />
                </label>
                <label className="block text-[11px] text-text-secondary">
                  班级
                  <input value={className} onChange={(e) => setClassName(e.target.value)}
                    className="mt-0.5 h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-text-primary focus:border-teal-600 focus:outline-none" />
                </label>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void patch({ name: name.trim(), major: major.trim(), className: className.trim() }, "save", "已保存")
                      .then(() => setEditing(false))}
                    className="flex h-8 flex-1 items-center justify-center rounded-md bg-teal-600 text-xs font-medium text-white transition-colors hover:bg-teal-500 disabled:opacity-50"
                  >
                    {busy === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "保存"}
                  </button>
                  <button type="button" onClick={() => { setEditing(false); setName(s.name); setMajor(s.major); setClassName(s.className); }}
                    className="h-8 rounded-md border border-border px-3 text-xs text-text-secondary transition-colors hover:bg-bg-page">
                    取消
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-[11px] text-text-secondary">
                  登录学号 <span className="font-mono text-text-primary">{s.username}</span>
                  <br />初始密码为学号后 6 位
                </p>
                <button type="button" onClick={() => setEditing(true)}
                  className="flex h-8 w-full items-center justify-center gap-1 rounded-md border border-border text-xs text-text-primary transition-colors hover:bg-bg-page">
                  <Pencil className="h-3 w-3" aria-hidden /> 编辑姓名 / 专业 / 班级
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void patch({ action: "reset_password" }, "reset", "密码已重置为学号后 6 位")}
                  className="flex h-8 w-full items-center justify-center gap-1 rounded-md border border-border text-xs text-text-primary transition-colors hover:bg-bg-page disabled:opacity-50"
                >
                  {busy === "reset" ? <Loader2 className="h-3 w-3 animate-spin" /> : <KeyRound className="h-3 w-3" aria-hidden />}
                  重置密码
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void patch({ action: s.disabled ? "enable" : "disable" }, "toggle", s.disabled ? "已恢复登录" : "已停用该生登录")}
                  className={cn(
                    "flex h-8 w-full items-center justify-center gap-1 rounded-md border text-xs transition-colors disabled:opacity-50",
                    s.disabled
                      ? "border-teal-600/40 text-teal-600 hover:bg-teal-050"
                      : "border-danger/40 text-danger hover:bg-danger/10",
                  )}
                >
                  {busy === "toggle" ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserRoundX className="h-3 w-3" aria-hidden />}
                  {s.disabled ? "恢复登录" : "停用登录"}
                </button>
              </>
            )}
            {editError && <p role="alert" className="text-[11px] text-danger">{editError}</p>}
            {notice && <p role="status" className="text-[11px] text-success">{notice}</p>}
          </div>
        </aside>
      </div>

      {/* 进行中会话快捷入口 */}
      {s.active && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-teal-600/30 bg-teal-050 px-3 py-2 text-xs">
          <Radio className="h-3.5 w-3.5 text-teal-600" aria-hidden />
          <span className="text-text-primary">
            正在模拟「{s.active.caseTitle}」 · {s.active.paused ? "已暂停" : `进度 ${fmtSimTime(s.active.simMinute)}`}
            {s.active.safetyCount > 0 && <span className="text-danger"> · 安全事件×{s.active.safetyCount}</span>}
          </span>
          <button type="button" onClick={() => onSpectate(s.active!.sessionId)}
            className="ml-auto flex items-center gap-1 rounded border border-teal-600/40 px-2 py-0.5 text-[10px] text-teal-600 transition-colors hover:bg-teal-600 hover:text-white">
            <Activity className="h-3 w-3" aria-hidden /> 旁观
          </button>
        </div>
      )}
    </div>
  );
}
