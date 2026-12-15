// 客户端环节元数据（与服务端 domain/reports.ts 的 STAGE_DEFS 对齐）
import type { StageCode } from "./types";

export const STAGES: { code: StageCode; title: string; hint: string }[] = [
  { code: "inquiry", title: "问诊", hint: "采集病史后可提交问诊报告" },
  { code: "exam", title: "查体", hint: "完成查体后提交初步诊断报告" },
  { code: "workup", title: "辅助检查", hint: "开立并判读检查后进入诊断" },
  { code: "diagnosis", title: "诊断", hint: "提交明确诊断报告" },
  { code: "treatment", title: "治疗", hint: "提交治疗方案（最多两次）" },
];

const ORDER: StageCode[] = ["inquiry", "exam", "workup", "diagnosis", "treatment", "done"];

export function stageRank(code: StageCode): number {
  return ORDER.indexOf(code);
}

// 当前环节的结束动作
export function stageCta(stage: StageCode, planRounds: number): string {
  switch (stage) {
    case "inquiry": return "问诊结束 · 提交问诊报告";
    case "exam": return "查体结束 · 提交初步诊断";
    case "workup": return "检查完成 · 进入诊断";
    case "diagnosis": return "提交明确诊断报告";
    case "treatment": return planRounds === 0 ? "提交治疗方案（第 1/2 次）" : "补充治疗方案（第 2/2 次）";
    default: return "已完结";
  }
}
