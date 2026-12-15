"use client";

import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ListTree,
  MessageCircleQuestion,
  Network,
  Search,
} from "lucide-react";
import type { KnowledgeNode as DomainNode } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

/* ================= 数据结构 ================= */

export interface KnowledgeNode {
  id: string;
  parent_id: string | null;
  name: string;
  node_type: "category" | "point";
  depth: number;
  path: string;
  tags: string | null;
  category: string | null;
  sort: number;
}

/** 领域层 KnowledgeNode（code/title/level/kind）→ 扁平 KG 结构 */
export function kgFromDomain(nodes: DomainNode[]): KnowledgeNode[] {
  const byCode = new Map(nodes.map((n) => [n.code, n]));
  const pathOf = (n: DomainNode): string => {
    const names: string[] = [];
    let cur: DomainNode | undefined = n;
    let guard = 0;
    while (cur && guard++ < 24) {
      names.unshift(cur.title);
      cur = cur.parent ? byCode.get(cur.parent) : undefined;
    }
    if (names.length > 1) names.shift(); // 去掉课程根名
    return names.join(" / ");
  };
  const chapterOf = (n: DomainNode): string | null => {
    let cur: DomainNode | undefined = n;
    let guard = 0;
    while (cur && guard++ < 24) {
      if (cur.level === 1) return cur.title;
      cur = cur.parent ? byCode.get(cur.parent) : undefined;
    }
    return null;
  };
  const groups = new Map<string | null, DomainNode[]>();
  for (const n of nodes) {
    const key = n.parent && byCode.has(n.parent) ? n.parent : null;
    const l = groups.get(key) ?? [];
    l.push(n);
    groups.set(key, l);
  }
  const out: KnowledgeNode[] = [];
  for (const [parent, list] of groups) {
    list.forEach((n, i) => {
      out.push({
        id: n.code,
        parent_id: parent,
        name: n.title,
        node_type: n.kind === "point" ? "point" : "category",
        depth: n.level,
        path: pathOf(n),
        tags: n.tags.length > 0 ? n.tags.join("；") : null,
        category: chapterOf(n),
        sort: i,
      });
    });
  }
  return out;
}

/* ================= 色板（贴合临床教学视觉体系） ================= */

/** 章节循环色：深海军蓝 / 医学青绿 / 琥珀 / 深青 / 板岩 / 深 teal / 赭棕 */
const CHAPTER_COLORS = ["#17365D", "#0F766E", "#A15C00", "#155E75", "#475569", "#115E59", "#78350F"];
const TAG_ORDER = ["课程思政", "难点", "重点", "考点"] as const;
const TAG_COLORS: Record<string, string> = {
  课程思政: "#9F1239",
  难点: "#A15C00",
  重点: "#17365D",
  考点: "#0F766E",
};
const NO_TAG_COLOR = "#94A3B8";
const ROOT_COLOR = "#17365D";
const LINK_COLOR = "#E2E8F0";
const CENTER_R = 62;
const CHAPTER_R = 46;
const SURFACE_TINT = "#F8FAFC";

/* ================= 工具函数 ================= */

function splitTags(tags: string | null): string[] {
  if (!tags) return [];
  return tags.split(/[;；、,]+/).map((t) => t.trim()).filter(Boolean);
}
function pointColorOf(n: KnowledgeNode): string {
  const ts = splitTags(n.tags);
  for (const t of TAG_ORDER) if (ts.includes(t)) return TAG_COLORS[t];
  return NO_TAG_COLOR;
}
/** 平顶六边形顶点（flat-top：上下为平边） */
function hexPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k;
    pts.push(`${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`);
  }
  return pts.join(" ");
}
/** ≤6 字单行，超长居中两行 */
function splitName(name: string): string[] {
  if (name.length <= 6) return [name];
  const mid = Math.ceil(name.length / 2);
  return [name.slice(0, mid), name.slice(mid)];
}
function truncateName(name: string, max = 9): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/* ================= 主组件 ================= */

interface Ring {
  nodes: KnowledgeNode[];
  r: number;
  phase: number;
}

export function KnowledgeGraphView({
  nodes,
  onAsk,
  courseName,
  className,
}: {
  nodes: KnowledgeNode[];
  onAsk?: (question: string, node: KnowledgeNode) => void;
  courseName?: string;
  className?: string;
}) {
  const [chain, setChain] = useState<string[]>([]);
  const [view, setView] = useState<"graph" | "list">("graph");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string>("全部");
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const childrenMap = useMemo(() => {
    const m = new Map<string, KnowledgeNode[]>();
    for (const n of nodes) {
      if (!n.parent_id) continue;
      const l = m.get(n.parent_id) ?? [];
      l.push(n);
      m.set(n.parent_id, l);
    }
    for (const l of m.values()) l.sort((a, b) => a.sort - b.sort);
    return m;
  }, [nodes]);
  const root = useMemo(
    () => (nodes.length > 0 ? nodes.reduce((a, b) => (a.depth < b.depth ? a : b)) : null),
    [nodes],
  );

  // 下钻链（过滤因数据变化失效的 id）
  const validChain = useMemo(() => chain.filter((id) => byId.has(id)), [chain, byId]);
  const current = validChain.length > 0 ? byId.get(validChain[validChain.length - 1]) ?? root : root;
  const orbit = current ? childrenMap.get(current.id) ?? [] : [];

  /* ---------- 取色 ---------- */
  const chapterNodeOf = (n: KnowledgeNode): KnowledgeNode | null => {
    let cur: KnowledgeNode | undefined = n;
    let guard = 0;
    while (cur && guard++ < 24) {
      if (cur.depth === 1) return cur;
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return null;
  };
  const chapterColorOf = (n: KnowledgeNode): string | null => {
    const ch = chapterNodeOf(n);
    if (!ch || !ch.parent_id) return null;
    const idx = (childrenMap.get(ch.parent_id) ?? []).findIndex((x) => x.id === ch.id);
    return CHAPTER_COLORS[((idx % CHAPTER_COLORS.length) + CHAPTER_COLORS.length) % CHAPTER_COLORS.length];
  };
  const nodeColor = (n: KnowledgeNode, siblingIdx: number): string => {
    if (n.node_type === "point") return pointColorOf(n);
    const inherited = chapterColorOf(n);
    if (inherited) return inherited;
    return CHAPTER_COLORS[((siblingIdx % CHAPTER_COLORS.length) + CHAPTER_COLORS.length) % CHAPTER_COLORS.length];
  };

  const themeColor = validChain.length > 0 && current ? nodeColor(current, 0) : ROOT_COLOR;

  /* ---------- 布局：单环 / 双环防挤压 ---------- */
  const layout = useMemo(() => {
    const isChapterRing = orbit.some((n) => n.node_type === "category" && n.depth === 1);
    const maxPerRing = isChapterRing ? 16 : 10;
    const arc = isChapterRing ? 100 : 150; // 每节点所需弧长（防重叠）
    if (orbit.length <= maxPerRing) {
      const r = Math.max(190, Math.min(orbit.length * 26, 278));
      return {
        w: 1200, h: 800, cx: 600, cy: 400,
        rings: [{ nodes: orbit, r, phase: -Math.PI / 2 }] as Ring[],
      };
    }
    // 双环交错：奇数内环、偶数外环，外环相位偏移半格
    const inner: KnowledgeNode[] = [];
    const outer: KnowledgeNode[] = [];
    orbit.forEach((n, i) => (i % 2 === 0 ? inner : outer).push(n));
    const innerR = Math.max(200, Math.ceil((inner.length * arc) / (2 * Math.PI)));
    const outerR = Math.max(innerR + 145, Math.ceil((outer.length * arc) / (2 * Math.PI)));
    const pad = isChapterRing ? 125 : 95;
    const S = 2 * (outerR + pad);
    return {
      w: S, h: S, cx: S / 2, cy: S / 2,
      rings: [
        { nodes: inner, r: innerR, phase: -Math.PI / 2 },
        { nodes: outer, r: outerR, phase: -Math.PI / 2 + Math.PI / outer.length },
      ] as Ring[],
    };
  }, [orbit]);

  const posOf = (ring: Ring, i: number) => {
    const angle = ring.phase + (i * 2 * Math.PI) / ring.nodes.length;
    return { x: layout.cx + ring.r * Math.cos(angle), y: layout.cy + ring.r * Math.sin(angle) };
  };

  /* ---------- 统计 ---------- */
  const stats = useMemo(() => {
    const s = { chapters: 0, categories: 0, points: 0, 重点: 0, 考点: 0, 难点: 0, 课程思政: 0 };
    for (const n of nodes) {
      if (n.node_type === "category") {
        if (n.depth === 1) s.chapters += 1;
        else if (n.depth > 1) s.categories += 1;
      } else {
        s.points += 1;
        for (const t of splitTags(n.tags)) {
          if (t === "重点" || t === "考点" || t === "难点" || t === "课程思政") s[t] += 1;
        }
      }
    }
    return s;
  }, [nodes]);

  /* ---------- 搜索 / 筛选 ---------- */
  const q = query.trim();
  const filtering = q !== "" || tag !== "全部";
  const hits = useMemo(
    () =>
      nodes.filter(
        (n) =>
          n.node_type === "point" &&
          (tag === "全部" || splitTags(n.tags).includes(tag)) &&
          (q === "" || n.name.includes(q) || n.path.includes(q)),
      ),
    [nodes, q, tag],
  );

  /* ---------- 列表树 ---------- */
  const isOpen = (n: KnowledgeNode): boolean =>
    openMap[n.id] ?? (n.node_type === "category" ? n.depth < 3 : true);
  const treeRows = useMemo(() => {
    if (!root) return [];
    const rows: { node: KnowledgeNode; depth: number; hasChildren: boolean; open: boolean }[] = [];
    const walk = (n: KnowledgeNode, d: number) => {
      const kids = childrenMap.get(n.id) ?? [];
      const open = isOpen(n);
      rows.push({ node: n, depth: d, hasChildren: kids.length > 0, open });
      if (open) for (const k of kids) walk(k, d + 1);
    };
    walk(root, 0);
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, childrenMap, openMap]);

  /* ---------- 行为 ---------- */
  const ask = (node: KnowledgeNode) => {
    const question = `请讲解「${node.path}」这一知识点：先给出核心定义，再讲清机制与临床要点，最后给出一个便于记忆的提示。`;
    onAsk?.(question, node);
  };
  const drill = (node: KnowledgeNode) => {
    const kids = childrenMap.get(node.id) ?? [];
    if (node.node_type === "category" && kids.length > 0) setChain([...validChain, node.id]);
    else if (node.node_type === "point") ask(node);
  };

  /* ---------- 图谱渲染 ---------- */
  const renderLink = (node: KnowledgeNode, ring: Ring, i: number, gIdx: number) => {
    const { x, y } = posOf(ring, i);
    const dx = x - layout.cx;
    const dy = y - layout.cy;
    const len = Math.hypot(dx, dy) || 1;
    const off = Math.min(24, len * 0.16);
    const cxp = (layout.cx + x) / 2 + (-dy / len) * off;
    const cyp = (layout.cy + y) / 2 + (dx / len) * off;
    return (
      <path
        key={`lk-${node.id}`}
        d={`M ${layout.cx} ${layout.cy} Q ${cxp} ${cyp} ${x} ${y}`}
        fill="none"
        stroke={LINK_COLOR}
        strokeWidth={node.node_type === "category" ? 1.5 : 1.1}
        className="kg-link"
        style={{ animationDelay: `${gIdx * 16}ms` }}
      />
    );
  };

  const renderOrbitNode = (node: KnowledgeNode, ring: Ring, i: number, gIdx: number) => {
    const { x, y } = posOf(ring, i);
    const kids = childrenMap.get(node.id) ?? [];
    const color = nodeColor(node, gIdx);
    const tags = splitTags(node.tags);
    const isChapter = node.node_type === "category" && node.depth === 1;
    const tip = [
      node.path,
      `类型：${node.node_type === "category" ? "分类" : "知识点"}`,
      kids.length > 0 ? `子节点：${kids.length} 个` : null,
      tags.length > 0 ? `标签：${tags.join("、")}` : null,
      node.node_type === "category"
        ? kids.length > 0
          ? "▶ 点击下钻查看下级内容"
          : "暂无可展开内容"
        : "▶ 点击让 AI 助教讲解该知识点",
    ]
      .filter(Boolean)
      .join("\n");
    const animStyle = {
      animationDelay: `${gIdx * 16}ms`,
      transformBox: "fill-box",
      transformOrigin: "center",
    } as const;

    if (isChapter) {
      const lines = splitName(truncateName(node.name, 12));
      return (
        <g key={node.id} className="kg-node kg-hover" style={animStyle} onClick={() => drill(node)}>
          <title>{tip}</title>
          <polygon points={hexPoints(x, y, CHAPTER_R)} fill={`${color}14`} stroke={color} strokeWidth={1.5} />
          {lines.map((ln, li) => (
            <text
              key={li}
              x={x}
              y={y + (lines.length === 1 ? 4.5 : li === 0 ? -3 : 13)}
              textAnchor="middle"
              fontSize={12}
              fontWeight={600}
              fill={color}
            >
              {ln}
            </text>
          ))}
          {kids.length > 0 && (
            <text x={x} y={y + CHAPTER_R - 12} textAnchor="middle" fontSize={9} fill={color} opacity={0.7}>
              {kids.length} 项
            </text>
          )}
        </g>
      );
    }

    const label = truncateName(node.name);
    const w = Math.max(62, Math.min(label.length * 12 + 36, 150));
    const h = node.node_type === "category" ? 32 : 29;
    return (
      <g key={node.id} className="kg-node kg-hover" style={animStyle} onClick={() => drill(node)}>
        <title>{tip}</title>
        <rect
          x={x - w / 2}
          y={y - h / 2}
          width={w}
          height={h}
          rx={h / 2}
          fill="#FFFFFF"
          stroke={color}
          strokeWidth={node.node_type === "category" ? 1.5 : 1.1}
        />
        <text
          x={x}
          y={y + 4}
          textAnchor="middle"
          fontSize={12}
          fontWeight={node.node_type === "category" ? 600 : 400}
          fill={color}
        >
          {label}
        </text>
        {node.node_type === "category" && kids.length > 0 && (
          <g>
            <circle cx={x + w / 2 - 2} cy={y - h / 2 + 2} r={8.5} fill={color} />
            <text x={x + w / 2 - 2} y={y - h / 2 + 5.5} textAnchor="middle" fontSize={9} fontWeight={700} fill="#FFFFFF">
              {kids.length}
            </text>
          </g>
        )}
      </g>
    );
  };

  const centerName = truncateName(
    validChain.length > 0 && current ? current.name : courseName ?? root?.name ?? "课程图谱",
    12,
  );
  const centerLines = splitName(centerName);

  // 拍平渲染顺序（连线先、节点后），动画索引全局递增
  const flat = layout.rings.flatMap((ring) => ring.nodes.map((n, i) => ({ node: n, ring, i })));

  /* ================= 渲染 ================= */
  return (
    <div
      className={cn("overflow-hidden rounded-xl border border-slate-200", className)}
      style={{ background: `color-mix(in srgb, ${themeColor} 4%, ${SURFACE_TINT})` }}
    >
      <style>{`
        @keyframes kg-pop { from { transform: scale(.3); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        @keyframes kg-fade { from { opacity: 0; } to { opacity: 1; } }
        .kg-node { animation: kg-pop .38s cubic-bezier(.34,1.56,.64,1) both; }
        .kg-link { animation: kg-fade .3s ease-out both; }
        .kg-hover { transition: transform .16s ease-out; cursor: pointer; }
        .kg-hover:hover { transform: scale(1.06); }
      `}</style>

      {/* 顶部工具条：视图切换 + 统计 + 搜索 + 标签筛选 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-white/60 px-4 py-2.5">
        <div className="flex overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
          <button
            onClick={() => setView("graph")}
            className={cn("flex items-center gap-1 px-3 py-1.5", view === "graph" ? "text-white" : "text-slate-500 hover:bg-slate-50")}
            style={view === "graph" ? { background: themeColor } : undefined}
          >
            <Network className="h-3.5 w-3.5" /> 图谱
          </button>
          <button
            onClick={() => setView("list")}
            className={cn("flex items-center gap-1 px-3 py-1.5", view === "list" ? "text-white" : "text-slate-500 hover:bg-slate-50")}
            style={view === "list" ? { background: themeColor } : undefined}
          >
            <ListTree className="h-3.5 w-3.5" /> 列表
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-500">
          <span>章 <b className="text-navy">{stats.chapters}</b></span>
          <span>分类 <b className="text-navy">{stats.categories}</b></span>
          <span>知识点 <b className="text-navy">{stats.points}</b></span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: TAG_COLORS.重点 }} />重点 <b>{stats.重点}</b></span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: TAG_COLORS.考点 }} />考点 <b>{stats.考点}</b></span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: TAG_COLORS.难点 }} />难点 <b>{stats.难点}</b></span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full" style={{ background: TAG_COLORS.课程思政 }} />思政 <b>{stats.课程思政}</b></span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索名称 / 路径…"
              className="h-8 w-44 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs outline-none focus:border-slate-400"
            />
          </div>
          <div className="flex items-center gap-1">
            {["全部", "重点", "考点", "难点", "课程思政"].map((t) => (
              <button
                key={t}
                onClick={() => setTag(t)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                  tag === t ? "text-white" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50",
                )}
                style={tag === t ? { background: t === "全部" ? themeColor : TAG_COLORS[t], borderColor: "transparent" } : undefined}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 主体 */}
      {filtering ? (
        /* 命中知识点平铺 */
        <div className="max-h-[560px] overflow-y-auto p-4">
          <p className="mb-3 text-xs text-slate-500">
            命中知识点 <span className="font-mono font-semibold text-navy">{hits.length}</span> 条
            {q && <span>（关键词「{q}」）</span>}
            {tag !== "全部" && <span>（标签「{tag}」）</span>}
          </p>
          {hits.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-6 py-10 text-center text-sm text-slate-400">
              没有匹配的知识点
            </p>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              {hits.map((n) => {
                const color = pointColorOf(n);
                return (
                  <div key={n.id} className="rounded-lg border border-slate-200 bg-white p-3">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium" style={{ color }}>
                      {n.name}
                      {splitTags(n.tags).map((t) => (
                        <span key={t} className="rounded-full px-1.5 py-0.5 text-[10px] text-white" style={{ background: TAG_COLORS[t] ?? NO_TAG_COLOR }}>
                          {t}
                        </span>
                      ))}
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-slate-400">{n.path}</p>
                    <button
                      onClick={() => ask(n)}
                      className="mt-2 flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors hover:bg-slate-50"
                      style={{ borderColor: color, color }}
                    >
                      <MessageCircleQuestion className="h-3 w-3" /> 问 AI
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : view === "graph" ? (
        /* 图谱视图 */
        <div className="relative">
          {/* 面包屑 */}
          <div className="absolute left-3 top-3 z-10 flex max-w-[70%] flex-wrap items-center gap-1 rounded-full bg-white/85 px-3 py-1.5 text-xs shadow-sm backdrop-blur">
            <button
              onClick={() => setChain([])}
              className={cn("font-medium", validChain.length === 0 ? "text-slate-800" : "hover:underline")}
              style={validChain.length === 0 ? undefined : { color: themeColor }}
            >
              {courseName ?? root?.name ?? "课程图谱"}
            </button>
            {validChain.map((id, i) => {
              const node = byId.get(id);
              if (!node) return null;
              const last = i === validChain.length - 1;
              return (
                <span key={id} className="flex items-center gap-1">
                  <ChevronRight className="h-3 w-3 text-slate-300" />
                  <button
                    onClick={() => setChain(validChain.slice(0, i + 1))}
                    className={cn(last ? "font-medium text-slate-800" : "hover:underline")}
                    style={last ? undefined : { color: themeColor }}
                  >
                    {truncateName(node.name, 10)}
                  </button>
                </span>
              );
            })}
          </div>

          <svg viewBox={`0 0 ${layout.w} ${layout.h}`} className="block w-full" style={{ height: "auto" }}>
            {/* 连线层 */}
            {flat.map(({ node, ring, i }, gIdx) => renderLink(node, ring, i, gIdx))}
            {/* 环绕节点层 */}
            {flat.map(({ node, ring, i }, gIdx) => renderOrbitNode(node, ring, i, gIdx))}
            {/* 中心六边形 */}
            <g
              className="kg-node kg-hover"
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
              onClick={() => validChain.length > 0 && setChain(validChain.slice(0, -1))}
            >
              <title>
                {validChain.length > 0 && current
                  ? `${current.path}\n▶ 点击返回上一级`
                  : `${centerName}\n▶ 点击环绕节点开始下钻`}
              </title>
              <polygon points={hexPoints(layout.cx, layout.cy, CENTER_R + 5)} fill="none" stroke={themeColor} strokeWidth={2} opacity={0.4} />
              <polygon points={hexPoints(layout.cx, layout.cy, CENTER_R)} fill={themeColor} />
              {centerLines.map((ln, li) => (
                <text
                  key={li}
                  x={layout.cx}
                  y={layout.cy + (centerLines.length === 1 ? 5 : li === 0 ? -4 : 14)}
                  textAnchor="middle"
                  fontSize={14}
                  fontWeight={700}
                  fill="#FFFFFF"
                >
                  {ln}
                </text>
              ))}
              {validChain.length > 0 && (
                <text x={layout.cx} y={layout.cy + CENTER_R - 14} textAnchor="middle" fontSize={9} fill="#FFFFFF" opacity={0.75}>
                  点击返回
                </text>
              )}
            </g>
          </svg>

          {/* 左下角图例 */}
          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full bg-white/80 px-3 py-1.5 text-[10px] text-slate-500 shadow-sm backdrop-blur">
            {TAG_ORDER.map((t) => (
              <span key={t} className="flex items-center gap-1">
                <i className="h-2 w-2 rounded-full" style={{ background: TAG_COLORS[t] }} />
                {t}
              </span>
            ))}
            <span className="text-slate-400">点击分类下钻 · 点击中心返回 · 点击知识点问 AI</span>
          </div>
        </div>
      ) : (
        /* 列表视图：树缩进 + 折叠 */
        <div className="max-h-[560px] overflow-y-auto p-3">
          {treeRows.map(({ node, depth, hasChildren, open }) => {
            const color = node.node_type === "point" ? pointColorOf(node) : nodeColor(node, 0);
            return (
              <div
                key={node.id}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/70"
                style={{ paddingLeft: `${depth * 18 + 8}px` }}
              >
                {node.node_type === "category" && hasChildren ? (
                  <button
                    onClick={() => setOpenMap((m) => ({ ...m, [node.id]: !open }))}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  </button>
                ) : (
                  <span className="w-3.5" />
                )}
                <span
                  className={cn("h-2 w-2 shrink-0", node.node_type === "point" ? "rounded-full" : "rounded-[3px]")}
                  style={{ background: color }}
                />
                <span className={cn("truncate text-sm", node.node_type === "category" ? "font-medium" : "")} style={{ color }}>
                  {node.name}
                </span>
                {splitTags(node.tags).map((t) => (
                  <span key={t} className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] text-white" style={{ background: TAG_COLORS[t] ?? NO_TAG_COLOR }}>
                    {t}
                  </span>
                ))}
                {node.node_type === "category" && hasChildren && (
                  <span className="shrink-0 font-mono text-[10px] text-slate-400">{childrenMap.get(node.id)?.length ?? 0} 项</span>
                )}
                {node.node_type === "point" && (
                  <button
                    onClick={() => ask(node)}
                    className="ml-auto flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors hover:bg-slate-50"
                    style={{ borderColor: color, color }}
                  >
                    <MessageCircleQuestion className="h-3 w-3" /> 问 AI
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
