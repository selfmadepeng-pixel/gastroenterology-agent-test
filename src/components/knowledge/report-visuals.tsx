"use client";

import type { KnowledgeNode } from "@/lib/domain/types";

// ============================================================
// 知识图谱导入报告 · 可视化图表组（纯 SVG/CSS，无第三方依赖）
// 数据来源：《整合消化病学-课程知识点.xlsx》解析产物
// ============================================================

const TEAL = "#0F766E";
const NAVY = "#17365D";
const AMBER = "#A15C00";
const SLATE = "#64748B";

export function useCounts(nodes: KnowledgeNode[]) {
  const byCode = new Map(nodes.map((n) => [n.code, n]));
  const children = new Map<string, KnowledgeNode[]>();
  for (const n of nodes) {
    if (!n.parent) continue;
    const arr = children.get(n.parent) ?? [];
    arr.push(n);
    children.set(n.parent, arr);
  }
  // 统计每个一级疾病的后代知识点数
  const countPoints = (code: string): number => {
    let sum = 0;
    for (const c of children.get(code) ?? []) {
      sum += c.kind === "point" ? 1 : countPoints(c.code);
    }
    return sum;
  };
  const diseases = nodes
    .filter((n) => n.level === 1 && n.kind === "category")
    .map((d) => ({
      code: d.code,
      title: d.title,
      points: countPoints(d.code),
      subs: (children.get(d.code) ?? []).filter((c) => c.kind === "category").length,
    }))
    .sort((a, b) => b.points - a.points);
  const categories = nodes.filter((n) => n.kind === "category").length;
  const points = nodes.filter((n) => n.kind === "point").length;
  const tagCount = (t: string) => nodes.filter((n) => n.tags.includes(t)).length;
  const kcCount = (t: string) => nodes.filter((n) => n.type === t).length;
  return { byCode, diseases, categories, points, tagCount, kcCount };
}

type Counts = ReturnType<typeof useCounts>;

/** 疾病图谱规模 Top8（按知识点数降序，其余合并） */
export function DiseaseBars({ counts }: { counts: Counts }) {
  const top = counts.diseases.slice(0, 8);
  const rest = counts.diseases.slice(8);
  const restPoints = rest.reduce((a, d) => a + d.points, 0);
  const max = top[0]?.points ?? 1;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-sm font-semibold text-foreground">疾病图谱规模 Top 8</p>
      <p className="mb-3 mt-0.5 text-[11px] text-slate-500">按知识点数量排序（共 {counts.diseases.length} 个疾病图谱）</p>
      <div className="space-y-1.5">
        {top.map((d) => (
          <div key={d.code} className="flex items-center gap-2">
            <span className="w-28 shrink-0 truncate text-right text-[11px] text-slate-600" title={d.title}>{d.title}</span>
            <div className="flex h-4 flex-1 overflow-hidden rounded-sm bg-slate-100">
              <div className="h-full" style={{ width: `${(d.points / max) * 100}%`, backgroundColor: TEAL }} />
            </div>
            <span className="w-10 shrink-0 font-mono text-[11px] text-slate-600">{d.points}</span>
          </div>
        ))}
        {rest.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="w-28 shrink-0 text-right text-[11px] text-slate-400">其余 {rest.length} 个疾病</span>
            <div className="flex h-4 flex-1 overflow-hidden rounded-sm bg-slate-100">
              <div className="h-full bg-slate-300" style={{ width: `${(restPoints / max) * 100}%` }} />
            </div>
            <span className="w-10 shrink-0 font-mono text-[11px] text-slate-400">{restPoints}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** 节点构成环图：分类 vs 知识点 */
export function KindDonut({ counts }: { counts: Counts }) {
  const total = counts.categories + counts.points;
  const catPct = total > 0 ? counts.categories / total : 0;
  const R = 52;
  const C = 2 * Math.PI * R;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-sm font-semibold text-foreground">节点构成</p>
      <p className="mb-3 mt-0.5 text-[11px] text-slate-500">课程图谱分类与知识点占比</p>
      <div className="flex items-center gap-5">
        <svg width="120" height="120" viewBox="0 0 120 120">
          <circle cx="60" cy="60" r={R} fill="none" stroke="#E2E8F0" strokeWidth="14" />
          <circle
            cx="60" cy="60" r={R} fill="none" stroke={NAVY} strokeWidth="14"
            strokeDasharray={`${catPct * C} ${C}`} transform="rotate(-90 60 60)"
          />
          <text x="60" y="56" textAnchor="middle" fontSize="18" fontWeight="700" fill={NAVY} className="font-mono">{total}</text>
          <text x="60" y="72" textAnchor="middle" fontSize="9" fill={SLATE}>总节点</text>
        </svg>
        <div className="space-y-1.5 text-[11px]">
          <p className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: NAVY }} />分类节点 <span className="font-mono text-slate-600">{counts.categories}</span></p>
          <p className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />知识点 <span className="font-mono text-slate-600">{counts.points}</span></p>
        </div>
      </div>
    </div>
  );
}

/** 教学标记分布 */
export function TagBars({ counts }: { counts: Counts }) {
  const items = [
    { label: "重点", value: counts.tagCount("重点"), color: TEAL },
    { label: "考点", value: counts.tagCount("考点"), color: AMBER },
    { label: "难点", value: counts.tagCount("难点"), color: SLATE },
    { label: "课程思政", value: counts.tagCount("课程思政"), color: NAVY },
  ];
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-sm font-semibold text-foreground">教学标记分布</p>
      <p className="mb-3 mt-0.5 text-[11px] text-slate-500">重点 / 考点 / 难点 / 课程思政</p>
      <div className="space-y-1.5">
        {items.map((i) => (
          <div key={i.label} className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-right text-[11px] text-slate-600">{i.label}</span>
            <div className="h-4 flex-1 rounded-sm bg-slate-100">
              <div className="h-full rounded-sm" style={{ width: `${(i.value / max) * 100}%`, backgroundColor: i.color }} />
            </div>
            <span className="w-8 shrink-0 font-mono text-[11px] text-slate-600">{i.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 知识点分类分布（概念性 / 程序性 / 事实性） */
export function KcBars({ counts }: { counts: Counts }) {
  const items = [
    { label: "概念性", value: counts.kcCount("概念性"), color: NAVY },
    { label: "程序性", value: counts.kcCount("程序性"), color: TEAL },
    { label: "事实性", value: counts.kcCount("事实性"), color: SLATE },
  ];
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-sm font-semibold text-foreground">知识点分类</p>
      <p className="mb-3 mt-0.5 text-[11px] text-slate-500">课程知识点的认知类型分布</p>
      <div className="space-y-1.5">
        {items.map((i) => (
          <div key={i.label} className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-right text-[11px] text-slate-600">{i.label}</span>
            <div className="h-4 flex-1 rounded-sm bg-slate-100">
              <div className="h-full rounded-sm" style={{ width: `${(i.value / max) * 100}%`, backgroundColor: i.color }} />
            </div>
            <span className="w-8 shrink-0 font-mono text-[11px] text-slate-600">{i.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export { useCounts as computeKnowledgeCounts };
