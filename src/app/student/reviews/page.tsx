"use client";

// 学生端 · 我的复盘（全部已完成模拟的复盘报告列表）
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ClipboardCheck, Loader2, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PageError } from "@/components/page-error";
import { apiFetch, fmtSimTime } from "@/lib/client/api";
import { useRequireRole } from "@/lib/client/use-auth";
import { cn } from "@/lib/utils";

interface SessionRow {
  id: string; status: "active" | "paused" | "completed" | "aborted"; state: string; simMinute: number;
  createdAt: string; completedAt: string | null; finalScore: number | null;
  capScore: number | null; safetyCount: number;
}

export default function StudentReviewsPage() {
  const router = useRouter();
  const { me, authError } = useRequireRole("student");
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const d = await apiFetch<{ sessions: SessionRow[] }>("/api/sessions");
      setSessions(d.sessions);
    } catch (e) {
      setError(e instanceof Error ? e.message : "复盘记录加载失败");
    }
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  const completed = useMemo(
    () => (sessions ?? []).filter((s) => s.status === "completed").reverse(),
    [sessions],
  );
  const best = completed.reduce<number | null>(
    (acc, s) => (s.finalScore === null ? acc : acc === null ? s.finalScore : Math.max(acc, s.finalScore)),
    null,
  );

  if (authError) return <PageError message={authError} />;
  if (error) return <PageError message={error} onRetry={() => void load()} />;
  if (!me || !sessions) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-navy-900/50" />
      </div>
    );
  }

  return (
    <AppShell role="student" userName={me.name}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[22px] font-bold leading-7 text-text-primary">
            <ClipboardCheck className="h-6 w-6 text-teal-600" /> 我的复盘
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            已完成 {completed.length} 次模拟{best !== null && ` · 最好成绩 `}
            {best !== null && <span className="font-mono font-semibold text-teal-600">{best}</span>}
          </p>
        </div>
      </div>

      <div className="mt-5 overflow-hidden rounded-lg border border-border bg-surface">
        {completed.length === 0 ? (
          <p className="px-6 py-12 text-center text-sm text-text-secondary">
            尚无已完成的模拟。到"临床推演"开始你的第一次诊疗推演。
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {completed.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => router.push(`/student/session/${s.id}/debrief`)}
                  className="hover-lift flex w-full items-center gap-4 px-5 py-4 text-left"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-navy-900/5 font-mono text-xs font-semibold text-navy-700">
                    {completed.length - i}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-text-primary">
                      复盘报告 · {s.completedAt ? new Date(s.completedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-text-secondary">
                      <span className="font-mono">病程 T+{fmtSimTime(s.simMinute)}</span>
                      {s.safetyCount > 0 ? (
                        <span className="flex items-center gap-0.5 text-danger">
                          <ShieldAlert className="h-3 w-3" /> {s.safetyCount} 起安全事件
                        </span>
                      ) : (
                        <span className="text-success">无安全事件</span>
                      )}
                      {s.capScore !== null && <span className="text-warning">安全封顶 {s.capScore}</span>}
                    </span>
                  </span>
                  <span className={cn(
                    "shrink-0 font-mono text-[28px] font-bold leading-8",
                    (s.finalScore ?? 0) >= 80 ? "text-teal-600" : (s.finalScore ?? 0) >= 60 ? "text-warning" : "text-danger",
                  )}>
                    {s.finalScore ?? "—"}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-text-secondary/50" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
