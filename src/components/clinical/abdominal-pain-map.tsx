"use client";

// AbdominalPainMap · 腹痛区域交互图（模拟人体腹部九分法）
// 人体躯干轮廓 + 3×3 分区线；可选：右上腹/上腹部/脐周/右下腹/左下腹/全腹
// 选中区域：2px 青绿描边 + 半透明填充；已有证据区域显示标记点。区域文字标签保持原口径不变。
import { cn } from "@/lib/utils";

export type PainRegion = "ruq" | "epigastric" | "periumbilical" | "rlq" | "llq" | "whole";

export const PAIN_REGION_LABEL: Record<PainRegion, string> = {
  ruq: "右上腹",
  epigastric: "上腹部",
  periumbilical: "脐周",
  rlq: "右下腹",
  llq: "左下腹",
  whole: "全腹",
};

// 躯干轮廓（患者视角：画面左侧 = 患者右侧；上窄肋缘 → 收腰 → 髋部外展）
const TORSO_D =
  "M58 8 C46 30 56 46 66 62 C58 90 40 130 30 190 L190 190 " +
  "C180 130 162 90 154 62 C164 46 174 30 162 8 Z";

// 单元格定义：fx/fy/fw/fh 为填充矩形（全出血，经躯干轮廓裁剪）；lx/ly 为标签锚点（按躯干边缘内缩）
const CELLS: {
  key: string; region?: PainRegion; label: string;
  fx: number; fy: number; fw: number; fh: number; lx: number; ly: number;
}[] = [
  { key: "ruq", region: "ruq", label: "右上腹", fx: 30, fy: 8, fw: 66, fh: 54, lx: 80, ly: 41 },
  { key: "epi", region: "epigastric", label: "上腹部", fx: 96, fy: 8, fw: 28, fh: 54, lx: 110, ly: 41 },
  { key: "luq", label: "左上腹", fx: 124, fy: 8, fw: 66, fh: 54, lx: 140, ly: 41 },
  { key: "rflank", label: "右侧腹", fx: 30, fy: 62, fw: 66, fh: 56, lx: 77, ly: 94 },
  { key: "umb", region: "periumbilical", label: "脐周", fx: 96, fy: 62, fw: 28, fh: 56, lx: 110, ly: 101 },
  { key: "lflank", label: "左侧腹", fx: 124, fy: 62, fw: 66, fh: 56, lx: 143, ly: 94 },
  { key: "rlq", region: "rlq", label: "右下腹", fx: 30, fy: 118, fw: 66, fh: 74, lx: 68, ly: 159 },
  { key: "supra", label: "下腹部", fx: 96, fy: 118, fw: 28, fh: 74, lx: 110, ly: 159 },
  { key: "llq", region: "llq", label: "左下腹", fx: 124, fy: 118, fw: 66, fh: 74, lx: 151, ly: 159 },
];

export function AbdominalPainMap({
  selected,
  highlighted = [],
  onSelect,
  disabled,
  compact,
}: {
  selected?: PainRegion | null;
  /** 已有证据指向的区域（显示青绿标记点） */
  highlighted?: PainRegion[];
  onSelect?: (region: PainRegion) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={cn("select-none", compact && "max-w-[240px]")}>
      <svg viewBox="0 0 220 200" className="w-full" role="group" aria-label="腹痛定位图">
        <defs>
          <linearGradient id="ap-skin" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F8E7D7" />
            <stop offset="100%" stopColor="#F0D2B8" />
          </linearGradient>
          <clipPath id="ap-torso">
            <path d={TORSO_D} />
          </clipPath>
        </defs>

        {/* 躯干轮廓 */}
        <path d={TORSO_D} fill="url(#ap-skin)" stroke="#D9B79A" strokeWidth={1.5} />

        {/* 九个分区（填充经躯干裁剪，边缘贴合皮肤） */}
        {CELLS.map((c) => {
          const clickable = !!c.region && !disabled;
          const isSel = c.region && selected === c.region;
          const isHl = c.region && highlighted.includes(c.region);
          return (
            <g
              key={c.key}
              clipPath="url(#ap-torso)"
              onClick={() => clickable && c.region && onSelect?.(c.region)}
              onKeyDown={(e) => {
                if (clickable && c.region && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelect?.(c.region);
                }
              }}
              tabIndex={clickable ? 0 : -1}
              role={clickable ? "button" : undefined}
              aria-label={c.region ? `选择${c.label}` : undefined}
              aria-pressed={isSel ?? undefined}
              style={{ cursor: clickable ? "pointer" : "default" }}
            >
              <rect
                x={c.fx} y={c.fy} width={c.fw} height={c.fh}
                fill={isSel ? "rgb(10 143 152 / 0.22)" : isHl ? "rgb(19 163 166 / 0.10)" : "transparent"}
                stroke={isSel ? "#0A8F98" : "none"}
                strokeWidth={isSel ? 2 : 0}
              />
              <text
                x={c.lx} y={c.ly}
                textAnchor="middle" fontSize={10}
                fill={isSel ? "#0A8F98" : c.region ? "#1C2A3A" : "#8A97A3"}
                fontWeight={isSel ? 700 : 400}
              >
                {c.label}
              </text>
              {isHl && !isSel && (
                <circle cx={c.lx + (c.lx > 110 ? -20 : 20)} cy={c.ly - 12} r={3} fill="#13A3A6" />
              )}
            </g>
          );
        })}

        {/* 九分法分隔线（裁剪到躯干） */}
        <g clipPath="url(#ap-torso)" stroke="#C29B7E" strokeWidth={1}>
          <line x1={96} y1={8} x2={96} y2={192} />
          <line x1={124} y1={8} x2={124} y2={192} />
          <line x1={20} y1={62} x2={200} y2={62} />
          <line x1={20} y1={118} x2={200} y2={118} />
        </g>

        {/* 肚脐标记 */}
        <g stroke="#B08A6E" strokeWidth={1} fill="none">
          <circle cx={110} cy={80} r={2.2} />
          <path d="M106 76 q4 -4 8 0" />
        </g>
      </svg>
      {/* 全腹 */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => onSelect?.("whole")}
        aria-pressed={selected === "whole"}
        className={cn(
          "hover-lift mt-1.5 w-full rounded-md border px-2 py-1.5 text-[11px] btn-press",
          selected === "whole"
            ? "border-teal-600 bg-teal-600/15 font-semibold text-teal-600 ring-1 ring-teal-600"
            : "border-border bg-surface text-text-secondary hover:border-teal-500/50",
          disabled && "cursor-not-allowed opacity-50",
        )}
      >
        全腹不适 / 弥漫性腹痛
      </button>
    </div>
  );
}
