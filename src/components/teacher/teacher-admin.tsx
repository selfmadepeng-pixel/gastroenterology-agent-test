"use client";

// ============================================================
// 教师驾驶舱 · 教师账号管理（仅管理员教师可见）
// 管理员（内置主管理账号）可创建教师账号、改名、重置密码、停用/恢复。
// 普通教师调用列表接口返回 403，本组件静默隐藏；内置管理员账号不接受编辑（防锁死）。
// 内存口径与演示数据一致：重启后新建教师与编辑清空，恢复内置账号。
// ============================================================

import { useCallback, useEffect, useState } from "react";
import {
  ChevronDown, ChevronRight, KeyRound, Loader2, Pencil, ShieldCheck,
  UserRoundPlus, UserRoundX, Users,
} from "lucide-react";
import { apiFetch } from "@/lib/client/api";
import { cn } from "@/lib/utils";

interface TeacherRow {
  id: string;
  username: string;
  name: string;
  isAdmin: boolean;
  disabled: boolean;
  source: "builtin" | "custom";
}

export function TeacherAdmin() {
  const [teachers, setTeachers] = useState<TeacherRow[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [openEdit, setOpenEdit] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const d = await apiFetch<{ teachers: TeacherRow[] }>("/api/teacher/teachers");
      setTeachers(d.teachers);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "教师账号数据加载失败";
      if (msg.includes("403") || msg.includes("管理员")) setForbidden(true);
      else setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // 普通教师（非管理员）：整块隐藏
  if (forbidden) return null;

  return (
    <section className="mt-5 rounded-lg border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3.5">
        <Users className="h-4 w-4 text-teal-600" aria-hidden />
        <h2 className="text-sm font-semibold text-text-primary">教师账号管理</h2>
        {teachers && (
          <span className="ml-1 font-mono text-xs text-text-secondary">{teachers.length} 个账号</span>
        )}
        <span className="hidden font-mono text-[10px] text-text-secondary/70 sm:inline">仅管理员可见</span>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="ml-auto flex items-center gap-1 rounded-md bg-teal-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-teal-500"
        >
          <UserRoundPlus className="h-3.5 w-3.5" aria-hidden />
          新增教师账号
        </button>
        <button
          type="button"
          onClick={() => void load(true)}
          className="text-xs text-teal-600 transition-colors duration-150 hover:text-teal-500"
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
      ) : !teachers ? null : (
        <div>
          {creating && (
            <CreateForm
              onDone={() => { setCreating(false); void load(true); }}
              onCancel={() => setCreating(false)}
            />
          )}
          <ul className="divide-y divide-border">
            {teachers.map((t) => (
              <TeacherItem
                key={t.id}
                teacher={t}
                editing={openEdit === t.id}
                onToggleEdit={() => setOpenEdit((v) => (v === t.id ? null : t.id))}
                onChanged={() => void load(true)}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ---------- 新增教师 ----------
function CreateForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      await apiFetch("/api/teacher/teachers", {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), name: name.trim(), password }),
      });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "创建失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-b border-border bg-bg-page/60 px-5 py-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="block text-[11px] text-text-secondary">
          用户名（登录账号）
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="4-32 位字母/数字/_/-"
            className="mt-0.5 h-8 w-full rounded-md border border-border bg-surface px-2 font-mono text-xs text-text-primary focus:border-teal-600 focus:outline-none"
          />
        </label>
        <label className="block text-[11px] text-text-secondary">
          姓名
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="如：王老师"
            className="mt-0.5 h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-text-primary focus:border-teal-600 focus:outline-none"
          />
        </label>
        <label className="block text-[11px] text-text-secondary">
          初始密码
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="6-32 位字符"
            className="mt-0.5 h-8 w-full rounded-md border border-border bg-surface px-2 font-mono text-xs text-text-primary focus:border-teal-600 focus:outline-none"
          />
        </label>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          disabled={busy || !username.trim() || !name.trim() || !password}
          onClick={() => void submit()}
          className="flex h-8 items-center justify-center gap-1 rounded-md bg-teal-600 px-4 text-xs font-medium text-white transition-colors hover:bg-teal-500 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserRoundPlus className="h-3.5 w-3.5" aria-hidden />}
          创建账号
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-8 rounded-md border border-border px-3 text-xs text-text-secondary transition-colors hover:bg-bg-page"
        >
          取消
        </button>
        {err && <p role="alert" className="text-[11px] text-danger">{err}</p>}
      </div>
    </div>
  );
}

// ---------- 教师行 + 行内编辑 ----------
function TeacherItem({
  teacher: t, editing, onToggleEdit, onChanged,
}: {
  teacher: TeacherRow;
  editing: boolean;
  onToggleEdit: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState(t.name);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"save" | "toggle" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function patch(body: Record<string, unknown>, kind: "save" | "toggle", okMsg: string) {
    setBusy(kind);
    setErr(null);
    setNotice(null);
    try {
      await apiFetch(`/api/teacher/teachers/${encodeURIComponent(t.id)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setNotice(okMsg);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(null);
    }
  }

  return (
    <li>
      <div className="flex flex-wrap items-center gap-3 px-5 py-2.5">
        <span className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold",
          t.disabled ? "bg-bg-page text-text-secondary/60" : t.isAdmin ? "bg-teal-600 text-white" : "bg-teal-050 text-teal-600",
        )}>
          {t.name.slice(0, 1)}
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-medium text-text-primary">
            {t.name}
            {t.isAdmin && (
              <span className="flex items-center gap-0.5 rounded bg-teal-050 px-1.5 py-0.5 text-[10px] font-medium text-teal-600">
                <ShieldCheck className="h-3 w-3" aria-hidden />
                管理员
              </span>
            )}
            {t.source === "custom" && (
              <span className="rounded bg-bg-page px-1.5 py-0.5 text-[10px] text-text-secondary">新增</span>
            )}
            {t.disabled && (
              <span className="rounded bg-danger/10 px-1.5 py-0.5 text-[10px] text-danger">已停用</span>
            )}
          </p>
          <p className="font-mono text-[11px] text-text-secondary">{t.username}</p>
        </div>
        {!t.isAdmin && (
          <span className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleEdit}
              aria-expanded={editing}
              className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] text-text-primary transition-colors hover:bg-bg-page"
            >
              <Pencil className="h-3 w-3" aria-hidden />
              编辑
              {editing
                ? <ChevronDown className="h-3 w-3 text-text-secondary" aria-hidden />
                : <ChevronRight className="h-3 w-3 text-text-secondary" aria-hidden />}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void patch({ action: t.disabled ? "enable" : "disable" }, "toggle", t.disabled ? "已恢复登录" : "已停用该账号登录")}
              className={cn(
                "flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] transition-colors disabled:opacity-50",
                t.disabled
                  ? "border-teal-600/40 text-teal-600 hover:bg-teal-050"
                  : "border-danger/40 text-danger hover:bg-danger/10",
              )}
            >
              {busy === "toggle" ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserRoundX className="h-3 w-3" aria-hidden />}
              {t.disabled ? "恢复登录" : "停用登录"}
            </button>
          </span>
        )}
        {t.isAdmin && (
          <span className="ml-auto font-mono text-[10px] text-text-secondary/70">内置主管理账号 · 不可编辑</span>
        )}
      </div>
      {editing && !t.isAdmin && (
        <div className="border-t border-border bg-bg-page/60 px-5 py-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block text-[11px] text-text-secondary">
              姓名
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-0.5 h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-text-primary focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block text-[11px] text-text-secondary">
              重置密码（留空则不修改）
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="6-32 位字符"
                className="mt-0.5 h-8 w-full rounded-md border border-border bg-surface px-2 font-mono text-xs text-text-primary focus:border-teal-600 focus:outline-none"
              />
            </label>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              disabled={busy !== null || (!name.trim() && !password)}
              onClick={() => {
                const body: Record<string, unknown> = {};
                if (name.trim() && name.trim() !== t.name) body.name = name.trim();
                if (password) body.password = password;
                void patch(body, "save", "已保存").then(() => setPassword(""));
              }}
              className="flex h-8 items-center justify-center gap-1 rounded-md bg-teal-600 px-4 text-xs font-medium text-white transition-colors hover:bg-teal-500 disabled:opacity-50"
            >
              {busy === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" aria-hidden />}
              保存
            </button>
            <button
              type="button"
              onClick={() => { onToggleEdit(); setName(t.name); setPassword(""); setErr(null); setNotice(null); }}
              className="h-8 rounded-md border border-border px-3 text-xs text-text-secondary transition-colors hover:bg-bg-page"
            >
              取消
            </button>
            {err && <p role="alert" className="text-[11px] text-danger">{err}</p>}
          </div>
        </div>
      )}
      {notice && !editing && <p role="status" className="px-5 pb-2 text-[11px] text-success">{notice}</p>}
    </li>
  );
}
