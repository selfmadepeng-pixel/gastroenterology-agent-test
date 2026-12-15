"use client";

// ============================================================
// 学生端 · 疾病导航（直达：一级疾病分类 → 亚类 → 病例）
// 进入即显示一级疾病分类（不再经过「消化系统疾病」中间层）；
// 数据全部来自 GET /api/student/catalog（course-nav.ts 配置 + 知识树 + 已发布病例派生）；
// 无已发布病例的分类/亚类不显示状态徽章，不生成虚假病例。
// 深链：/student/catalog?cat=biliary&sub=C01（面包屑/外部入口直达对应层级）
// ============================================================
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BookOpen, ChevronRight, Construction, FolderOpen, Loader2, PlayCircle,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PageError } from "@/components/page-error";
import { ActiveSessionDialog } from "@/components/active-session-dialog";
import { apiFetch } from "@/lib/client/api";
import { requestStartSession, type SessionConflict } from "@/lib/client/start-session";
import { useRequireRole } from "@/lib/client/use-auth";
import { cn } from "@/lib/utils";

// ---------- 与 /api/student/catalog 响应对齐的 DTO ----------
interface NavCaseDto {
  id: string; navName: string; title: string; disease: string; summary: string;
  difficulty: number; playable: boolean; publishedAt: string | null;
}
type NavStatus = "ready" | "learning" | "building";
interface NavSubDto { code: string; name: string; kpCount: number; status: NavStatus; cases: NavCaseDto[] }
interface NavCategoryDto {
  id: string; name: string; status: NavStatus;
  caseCount: number; playableCount: number; subs: NavSubDto[];
}
interface CatalogDto {
  course: string; system: string;
  totals: { categories: number; publishedCases: number; playableCases: number };
  categories: NavCategoryDto[];
}
interface PretestState { total: number; bestScore: number | null; passed: boolean; attempts: number; lastScore: number | null }

const STATUS_META: Record<NavStatus, { label: string; cls: string }> = {
  ready: { label: "可推演", cls: "bg-teal-050 text-teal-600" },
  learning: { label: "资料学习", cls: "bg-navy-900/5 text-navy-700" },
  building: { label: "", cls: "" }, // 「建设中」不显示徽章字样
};

const DIFFICULTY_TEXT: Record<number, string> = { 1: "基础", 2: "基础", 3: "进阶", 4: "危重", 5: "危重" };

function StatusBadge({ status }: { status: NavStatus }) {
  // 「建设中」状态不再渲染任何徽章（隐藏字样），仅 ready/learning 显示
  if (status === "building") return null;
  const meta = STATUS_META[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium", meta.cls)}>
      {meta.label}
    </span>
  );
}

function CatalogInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { me, authError } = useRequireRole("student");
  const [catalog, setCatalog] = useState<CatalogDto | null>(null);
  const [pretest, setPretest] = useState<Record<string, PretestState>>({});

  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SessionConflict | null>(null);

  // 导航层级状态（由 URL 深链初始化；面包屑/卡片点击驱动）
  const [catId, setCatId] = useState<string | null>(null);
  const [subCode, setSubCode] = useState<string | null>(null);

  useEffect(() => {
    const cat = searchParams.get("cat");
    const sub = searchParams.get("sub");
    if (cat) {
      setCatId(cat);
      setSubCode(sub);
    }
    // 仅初始化一次（深链进入）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [catRes, preRes] = await Promise.all([
        apiFetch<CatalogDto>("/api/student/catalog"),
        apiFetch<{ states: Record<string, PretestState> }>("/api/student/pretest").catch(() => null),
      ]);
      setCatalog(catRes);
      if (preRes) { setPretest(preRes.states); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "疾病导航加载失败");
    }
  }, []);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  const category = useMemo(
    () => catalog?.categories.find((c) => c.id === catId) ?? null,
    [catalog, catId],
  );
  const sub = useMemo(
    () => category?.subs.find((s) => s.code === subCode) ?? null,
    [category, subCode],
  );
  // 层级（直达分类，无中间层）：0 分类网格 / 1 分类（亚类列表）/ 2 亚类（病例列表）
  const level = !category ? 0 : !sub ? 1 : 2;

  function navigate(nextLevel: number, nextCat?: string | null, nextSub?: string | null) {
    setStartError(null);
    if (nextLevel <= 0) {
      setCatId(null); setSubCode(null);
      router.replace("/student/catalog");
      return;
    }
    setCatId(nextCat ?? null);
    setSubCode(nextSub ?? null);
    const qs = nextCat
      ? `?cat=${encodeURIComponent(nextCat)}${nextSub ? `&sub=${encodeURIComponent(nextSub)}` : ""}`
      : "";
    router.replace(`/student/catalog${qs}`);
  }

  async function startSession(caseId: string, abandonActive = false) {
    setStarting(caseId);
    setStartError(null);
    const r = await requestStartSession(caseId, abandonActive);
    if (r.kind === "ok") {
      router.push(`/student/session/${r.sessionId}`);
      return;
    }
    setStarting(null);
    if (r.kind === "conflict") setConflict(r.conflict);
    else setStartError(r.message);
  }

  if (authError) return <PageError message={authError} />;
  if (error) return <PageError message={error} onRetry={() => void load()} />;
  if (!me || !catalog) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-page">
        <Loader2 className="h-6 w-6 animate-spin text-navy-900/50" />
      </div>
    );
  }

  // 面包屑段（当前层不可点击；根层为「疾病分类」首页）
  const crumbs: { label: string; level: number; cat?: string | null; sub?: string | null }[] = [
    { label: "疾病分类", level: 0 },
    ...(level >= 1 && category ? [{ label: category.name, level: 1, cat: category.id }] : []),
    ...(level >= 2 && sub ? [{ label: sub.name, level: 2, cat: category?.id, sub: sub.code }] : []),
  ];

  return (
    <AppShell role="student" userName={me.name}>
      {/* 面包屑（课程路径，逐级可点回跳） */}
      <nav aria-label="课程导航路径" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
        {crumbs.map((c, i) => {
          const current = i === crumbs.length - 1;
          return (
            <span key={`${c.level}-${c.label}`} className="flex items-center gap-1">
              {current ? (
                <span aria-current="page" className="font-semibold text-text-primary">{c.label}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(c.level, c.cat, c.sub)}
                  className="hover-lift text-text-secondary transition-colors hover:text-teal-600 hover:underline"
                >
                  {c.label}
                </button>
              )}
              {!current && <ChevronRight className="h-3.5 w-3.5 text-text-secondary/50" aria-hidden />}
            </span>
          );
        })}
      </nav>

      {startError && (
        <p className="mt-4 rounded-md border border-danger/30 bg-danger/5 px-4 py-2 text-xs text-danger" role="alert">{startError}</p>
      )}

      {/* Level 0：一级疾病分类网格（进入直达，无中间层） */}
      {level === 0 && (
        <div className="mt-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[22px] font-bold leading-7 text-text-primary">{catalog.course} · 疾病分类</h1>
              <p className="mt-1 text-sm text-text-secondary">
                选择疾病分类逐级进入：病例学习（含该病专科前置学习）→ 模拟诊疗 · 已发布病例 {catalog.totals.publishedCases} 个 · 可推演 {catalog.totals.playableCases} 个
              </p>
            </div>
          </div>
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {catalog.categories.map((cat) => (
              <li key={cat.id}>
                <button
                  type="button"
                  onClick={() => navigate(1, cat.id)}
                  className={cn(
                    "hover-lift btn-press group flex h-full w-full flex-col rounded-lg border border-border bg-surface p-4 text-left transition-colors",
                    cat.status === "building" ? "opacity-80 hover:border-warning/40" : "hover:border-teal-600/40",
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                      <FolderOpen className={cn("h-4 w-4", cat.status === "building" ? "text-warning" : "text-teal-600")} />
                      {cat.name}
                    </span>
                    <StatusBadge status={cat.status} />
                  </span>
                  <span className="mt-2 block text-xs leading-5 text-text-secondary">
                    {cat.subs.length} 个疾病亚类
                    {cat.caseCount > 0 ? ` · ${cat.caseCount} 个已发布病例` : ""}
                    {cat.playableCount > 0 ? ` · ${cat.playableCount} 个可推演` : ""}
                  </span>
                  <span className="mt-1.5 block truncate text-[11px] text-text-secondary/70">
                    {cat.subs.map((s) => s.name).join(" / ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Level 1：分类层 → 疾病亚类列表 */}
      {level === 1 && category && (
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-[22px] font-bold leading-7 text-text-primary">
                {category.name} <StatusBadge status={category.status} />
              </h1>
              <p className="mt-1 text-sm text-text-secondary">
                {category.subs.length} 个疾病亚类 · 选择亚类查看病例与学习内容
              </p>
            </div>
          </div>
          <ul className="mt-4 overflow-hidden rounded-lg border border-border bg-surface">
            {category.subs.map((s, i) => (
              <li key={s.code} className={cn(i > 0 && "border-t border-border")}>
                <button
                  type="button"
                  onClick={() => navigate(2, category.id, s.code)}
                  className="hover-lift flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-muted/60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-text-primary">{s.name}</span>
                      <StatusBadge status={s.status} />
                    </span>
                    <span className="mt-0.5 block text-xs text-text-secondary">
                      课程知识点 {s.kpCount} 个
                      {s.cases.length > 0 ? ` · 病例 ${s.cases.length} 个` : ""}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary/60" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Level 2：亚类层 → 病例列表（无病例为空态，不生成虚假病例） */}
      {level === 2 && category && sub && (
        <div className="mt-5">
          <h1 className="flex flex-wrap items-center gap-2 text-[22px] font-bold leading-7 text-text-primary">
            {sub.name} <StatusBadge status={sub.status} />
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            {category.name} · 课程知识点 {sub.kpCount} 个 · 病例 {sub.cases.length} 个
          </p>

          {sub.cases.length === 0 ? (
            <div className="mt-4 flex items-center gap-3 rounded-lg border border-dashed border-border bg-muted/40 px-5 py-6">
              <Construction className="h-5 w-5 shrink-0 text-text-secondary/60" />
              <div>
                <p className="mt-0.5 text-xs leading-5 text-text-secondary">
                  该疾病亚类暂无虚拟病人病例，可先在「课程知识」中学习相关知识点。
                </p>
              </div>
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {sub.cases.map((c) => (
                <li key={c.id} className="rounded-lg border border-border bg-surface p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-text-primary">{c.navName}</span>
                    <span className="rounded-full bg-navy-900/5 px-2 py-0.5 text-[10px] font-medium text-navy-700">
                      {DIFFICULTY_TEXT[c.difficulty] ?? "进阶"}
                    </span>
                    <span className="font-mono text-[10px] text-text-secondary/70">{"★".repeat(c.difficulty)}</span>
                    <StatusBadge status={c.playable ? "ready" : "learning"} />
                  </div>
                  <p className="mt-1 text-xs text-text-secondary">{c.disease}</p>
                  <p className="mt-1.5 line-clamp-2 max-w-3xl text-xs leading-5 text-text-secondary/80">{c.summary}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => router.push(`/student/cases/${c.id}`)}
                      className="btn-press flex h-[36px] items-center gap-1.5 rounded-md bg-teal-600 px-3.5 text-xs font-semibold text-white transition hover:bg-teal-600/90"
                    >
                      <BookOpen className="h-3.5 w-3.5" /> 病例学习与前置测试
                    </button>
                    {c.playable && (pretest[c.id]?.passed ? (
                      <button
                        type="button"
                        disabled={starting === c.id}
                        onClick={() => void startSession(c.id)}
                        className="hover-lift btn-press flex h-[36px] items-center gap-1.5 rounded-md border border-border px-3 text-xs text-text-secondary transition-colors hover:border-navy-700/30 hover:text-text-primary disabled:opacity-50"
                      >
                        {starting === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
                        直接开始模拟
                      </button>
                    ) : (
                      <button
                        type="button"
                        title="通过该病 5 题前置知识测试（≥3 题）后可直接开始模拟"
                        onClick={() => router.push(`/student/cases/${c.id}`)}
                        className="hover-lift btn-press flex h-[36px] items-center gap-1.5 rounded-md border border-dashed border-border px-3 text-xs text-text-secondary/70 transition-colors hover:border-teal-600/40 hover:text-teal-600"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        {pretest[c.id]?.attempts
                          ? `前置测试未通过（最好 ${pretest[c.id].bestScore}/${pretest[c.id].total}）`
                          : "通过前置测试后可模拟"}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {conflict && (
        <ActiveSessionDialog
          conflict={conflict}
          busy={starting !== null}
          onResume={() => router.push(`/student/session/${conflict.activeSessionId}`)}
          onAbandon={() => { const c = conflict; setConflict(null); void startSession(c.caseId, true); }}
          onClose={() => setConflict(null)}
        />
      )}
    </AppShell>
  );
}

export default function StudentCatalogPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-bg-page">
          <Loader2 className="h-6 w-6 animate-spin text-navy-900/50" />
        </div>
      }
    >
      <CatalogInner />
    </Suspense>
  );
}
