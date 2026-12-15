"use client";

// BiliaryEvidenceChip · 证据标签
// 只展示已从真实证据/体征采集到的标签；Charcot 三联征、Reynolds 五联征组合标签
// 仅在学生提交明确诊断后显示（诊断完成前不展示组合命名，避免提前泄露答案框架）。
import { ShieldAlert, Zap } from "lucide-react";
import type { Snapshot } from "@/lib/client/types";
import { cn } from "@/lib/utils";

export interface BiliaryFlags {
  fever: boolean; chills: boolean; ruqPain: boolean; jaundice: boolean;
  wbc: boolean; crp: boolean; tbil: boolean; dbil: boolean; alpGgt: boolean;
  ductDilate: boolean; obstruction: boolean;
  hypotension: boolean; consciousness: boolean; oliguria: boolean;
}

// 病史/标记证据中的口语化表达（“迷糊/前言不搭后语/想睡觉/尿很少”）与话题标签（“尿量与神志变化”）
// 均应点亮标签——不必等待体征客观恶化；体征兜底仍保留。
// 标签点亮即青绿（采集语义）；低血压/意识改变/少尿的"恶化警示"归位于生命体征列表，
// 证据标签不再因体征客观恶化转红（红色仅保留给 Reynolds 五联征组合徽章与真实安全风险）。
const HYPOTENSION_RE = /低血压/;
const CONSCIOUSNESS_RE = /意识|神志|迷糊|嗜睡|昏睡|谵妄|胡言乱语|说胡话|前言不搭后语|想睡|睡不醒|叫不醒|反应迟钝|精神萎靡/;
const OLIGURIA_RE = /少尿|尿.{0,2}少|小便.{0,2}少|尿量减少|尿量.{0,3}变化|没几次尿/;

/** 由快照证据文本 + 当前体征推导已采集的胆道感染证据标志 */
export function collectBiliaryFlags(s: Snapshot): BiliaryFlags {
  const text = s.evidence.map((e) => `${e.label} ${e.detail ?? ""}`).join("\n");
  const has = (re: RegExp) => re.test(text);
  return {
    fever: has(/发热|发烧|高热/) || s.vitals.tempC >= 38.3,
    chills: has(/寒战/),
    ruqPain: has(/右上腹/),
    jaundice: has(/黄疸|黄染/),
    wbc: has(/WBC|白细胞/),
    crp: has(/CRP|C反应蛋白/),
    tbil: has(/TBil|总胆红素|胆红素/),
    dbil: has(/DBil|直接胆红素/),
    alpGgt: has(/ALP|GGT|碱性磷酸酶/),
    ductDilate: has(/胆管扩张/),
    obstruction: has(/梗阻/),
    hypotension: has(HYPOTENSION_RE) || s.vitals.sbp < 90,
    consciousness: has(CONSCIOUSNESS_RE) || s.vitals.gcs < 15,
    oliguria: has(OLIGURIA_RE) || s.vitals.urineMlH < 30,
  };
}

const CHIP_LABEL: Record<keyof BiliaryFlags, string> = {
  fever: "发热", chills: "寒战", ruqPain: "右上腹痛", jaundice: "黄疸",
  wbc: "WBC 升高", crp: "CRP 升高", tbil: "TBil 升高", dbil: "DBil 升高",
  alpGgt: "ALP/GGT 升高", ductDilate: "胆管扩张", obstruction: "胆道梗阻",
  hypotension: "低血压", consciousness: "意识改变", oliguria: "少尿",
};

// 展示顺序：感染表现 → 胆道梗阻 → 器官灌注（严重度）
const CHIP_ORDER: (keyof BiliaryFlags)[] = [
  "fever", "chills", "ruqPain", "jaundice",
  "wbc", "crp", "tbil", "dbil", "alpGgt", "ductDilate", "obstruction",
  "hypotension", "consciousness", "oliguria",
];

export function BiliaryEvidenceChip({ label }: { label: string }) {
  return (
    <span className={cn(
      "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium",
      "border-teal-600/30 bg-teal-050 text-teal-600",
    )}>
      {label}
    </span>
  );
}

/** 证据标签组（组合标签仅在明确诊断提交后显示，诊断前只呈现散在证据） */
export function BiliaryEvidenceChips({ snapshot }: { snapshot: Snapshot }) {
  const flags = collectBiliaryFlags(snapshot);
  const collected = CHIP_ORDER.filter((k) => flags[k]);
  // 诊断完成判定：已提交明确诊断报告 或 流程已进入治疗/复盘环节
  const dxDone = snapshot.reports.some((r) => r.type === "confirmed_diagnosis")
    || snapshot.stage === "treatment" || snapshot.stage === "done";
  const charcot = dxDone && flags.fever && flags.ruqPain && flags.jaundice;
  const reynolds = dxDone && charcot && flags.hypotension && flags.consciousness;

  if (collected.length === 0) {
    return <p className="text-[11px] leading-4 text-text-secondary">尚未采集到相关证据——通过问诊、查体与检查获取。</p>;
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {collected.map((k) => (
        <BiliaryEvidenceChip key={k} label={CHIP_LABEL[k]} />
      ))}
      {reynolds ? (
        <span className="inline-flex items-center gap-1 rounded-full border border-danger/50 bg-danger/10 px-2 py-0.5 text-[10px] font-bold text-danger">
          <ShieldAlert className="h-3 w-3" /> Reynolds 五联征
        </span>
      ) : charcot ? (
        <span className="inline-flex items-center gap-1 rounded-full border border-warning/50 bg-warning/10 px-2 py-0.5 text-[10px] font-bold text-warning">
          <Zap className="h-3 w-3" /> Charcot 三联征
        </span>
      ) : null}
    </div>
  );
}
