"use client";

// UrineStoolScale · 尿色与粪便颜色医学化色阶选择器
// 点击色阶 = 向患者询问对应情况（真实对话动作），患者陈述自动形成结构化证据。
import { cn } from "@/lib/utils";

export interface ColorStep {
  key: string;
  label: string;
  color: string;
  /** 点击后向患者发送的问诊语句 */
  question: string;
}

export const URINE_STEPS: ColorStep[] = [
  { key: "light", label: "浅黄", color: "#F5E9B8", question: "您的小便颜色和平时一样吗？是浅黄色的吗？" },
  { key: "normal", label: "深黄", color: "#E8C96A", question: "您的小便颜色是不是比平时深一些？" },
  { key: "dark", label: "浓茶色", color: "#B07E2E", question: "您的小便颜色是不是深得像浓茶一样？什么时候开始的？" },
  { key: "oliguria", label: "尿量减少", color: "#8A5A1E", question: "您今天小便量是不是明显减少了？大概有多少？" },
];

export const STOOL_STEPS: ColorStep[] = [
  { key: "normal", label: "黄褐色", color: "#9C6B30", question: "您最近大便颜色正常吗？" },
  { key: "pale", label: "色浅", color: "#C9B58C", question: "您的大便颜色有没有变浅？" },
  { key: "clay", label: "陶土色", color: "#D8D2C4", question: "您的大便是不是灰白色的，像陶土一样？" },
];

function Scale({
  title, steps, asked, onAsk, disabled,
}: {
  title: string;
  steps: ColorStep[];
  /** 已形成证据的 key 列表 */
  asked: string[];
  onAsk: (step: ColorStep) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <p className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-text-secondary">
        {title}
        {asked.length > 0 && <span className="font-mono text-[10px] text-teal-600">{asked.length} 条陈述</span>}
      </p>
      <div className="flex gap-1.5">
        {steps.map((s) => {
          const done = asked.includes(s.key);
          return (
            <button
              key={s.key}
              type="button"
              disabled={disabled}
              onClick={() => onAsk(s)}
              title={done ? `${s.label} · 已形成患者陈述证据` : `询问患者：${s.label}`}
              aria-pressed={done}
              className={cn(
                "hover-lift btn-press group flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-md border px-1 py-1",
                done ? "border-teal-600/50 bg-teal-050" : "border-border bg-surface hover:border-teal-500/40",
                disabled && "cursor-not-allowed opacity-50",
              )}
            >
              <span
                className="h-3.5 w-6 rounded-sm border border-black/10"
                style={{ backgroundColor: s.color }}
              />
              <span className={cn("text-[10px] leading-3", done ? "font-semibold text-teal-600" : "text-text-secondary")}>
                {s.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function UrineStoolScale({
  urineAsked, stoolAsked, onAskUrine, onAskStool, disabled,
}: {
  urineAsked: string[];
  stoolAsked: string[];
  onAskUrine: (step: ColorStep) => void;
  onAskStool: (step: ColorStep) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2.5">
      <Scale title="尿色 / 尿量（询问患者形成陈述证据）" steps={URINE_STEPS} asked={urineAsked} onAsk={onAskUrine} disabled={disabled} />
      <Scale title="粪便颜色" steps={STOOL_STEPS} asked={stoolAsked} onAsk={onAskStool} disabled={disabled} />
    </div>
  );
}
