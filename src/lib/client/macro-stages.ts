// ============================================================
// 宏观五阶段（学生端唯一流程导航源）
// 后端保留 StageCode（inquiry→exam→workup→diagnosis→treatment→done）
// 与 S0–S8 病情状态机；学生界面只暴露五个可理解的宏观阶段：
//   1 病情采集（问诊+查体） 2 证据确认（辅助检查） 3 临床判断（诊断）
//   4 治疗决策（初始治疗/抗感染/源控制） 5 病情演变与复盘
// 本文件同时提供"当前任务"配置：任务名/说明/完成条件/推理链步骤/主操作。
// ============================================================
import type { Snapshot, StageCode } from "./types";

export interface MacroStage {
  index: number; // 0-4
  code: "COLLECT" | "CONFIRM" | "JUDGE" | "TREAT" | "REVIEW";
  title: string;
  desc: string;
}

export const MACRO_STAGES: MacroStage[] = [
  { index: 0, code: "COLLECT", title: "病情采集", desc: "接诊、病史与查体" },
  { index: 1, code: "CONFIRM", title: "证据确认", desc: "辅助检查与结果判读" },
  { index: 2, code: "JUDGE", title: "临床判断", desc: "诊断、鉴别与严重度分级" },
  { index: 3, code: "TREAT", title: "治疗决策", desc: "初始方案制定与疗效再评估" },
  { index: 4, code: "REVIEW", title: "病情演变与复盘", desc: "病情变化、再评估与总结" },
];

/** 后端环节 → 宏观阶段序号（0-4） */
export function stageToMacroIndex(stage: StageCode): number {
  switch (stage) {
    case "inquiry":
    case "exam":
      return 0;
    case "workup":
      return 1;
    case "diagnosis":
      return 2;
    case "treatment":
      return 3;
    case "done":
      return 4;
  }
}

export function macroOf(stage: StageCode): MacroStage {
  return MACRO_STAGES[stageToMacroIndex(stage)];
}

/** 顶栏阶段进度："2 / 5"（done 视为 5/5） */
export function macroProgress(stage: StageCode): { current: number; total: number } {
  return { current: Math.min(stageToMacroIndex(stage) + 1, 5), total: 5 };
}

// ---------- 当前任务配置 ----------

export interface TaskCondition {
  label: string;
  done: boolean;
}

export interface ReasoningStep {
  key: string;
  label: string;
  /** current=当前展开 / done=已完成 / todo=未展开 */
  status: "done" | "current" | "todo";
  hint?: string;
}

export interface StageTask {
  /** 当前任务名称 */
  name: string;
  /** 一句话任务说明 */
  desc: string;
  /** 完成条件（实时计算） */
  conditions: TaskCondition[];
  /** 三步推理链（默认只展开当前步） */
  steps: ReasoningStep[];
  /** 主操作按钮文案 */
  cta: string;
  /** 主操作禁用原因（null=可提交）；仅真实硬门禁（服务端会拒绝的）才禁用 */
  blockReason: string | null;
}

const REPORT_LABEL: Record<string, string> = {
  inquiry_report: "问诊报告",
  prelim_diagnosis: "初步诊断报告",
  confirmed_diagnosis: "明确诊断报告",
  treatment_plan: "治疗方案",
};

function hasReport(s: Snapshot, type: string): boolean {
  return s.reports.some((r) => r.type === type);
}

/** 由 Snapshot 实时推导当前任务（任务名/完成条件/推理链/主操作门禁） */
export function currentTask(s: Snapshot): StageTask {
  const planRounds = s.reports.filter((r) => r.type === "treatment_plan").length;

  switch (s.stage) {
    case "inquiry": {
      const aCov = s.topicCoverage.A;
      const bCov = s.topicCoverage.B;
      return {
        name: "病史采集",
        desc: "通过自主问诊，获取与当前病情有关的关键信息。",
        conditions: [
          { label: `核心症状与病程信息 ${aCov.asked}/${aCov.total}`, done: aCov.asked >= aCov.total },
          { label: `背景与风险信息 ${bCov.asked}/${bCov.total}`, done: bCov.asked >= bCov.total },
        ],
        steps: [
          { key: "symptom", label: "症状与病史", status: "current", hint: "结构化提问 + 自由追问" },
          { key: "exam", label: "查体验证", status: "todo" },
          { key: "judge", label: "初步判断", status: "todo" },
        ],
        cta: `提交${REPORT_LABEL.inquiry_report}`,
        blockReason: null,
      };
    }
    case "exam": {
      const performed = s.exams.filter((e) => e.performed && !e.danger).length;
      const keyDone = ["vital_temp", "vital_bp", "abd_palpate_tenderness"].filter((id) =>
        s.exams.find((e) => e.id === id)?.performed,
      ).length;
      return {
        name: "床旁查体与初步判断",
        desc: "先完成查体前准备，再按规范顺序执行床旁查体，形成初步判断。",
        conditions: [
          { label: "查体前准备（核对身份/说明目的/手卫生/隐私保护）", done: s.examPrepDone },
          { label: `关键查体 3 项（体温/血压/腹部触诊）${keyDone}/3`, done: keyDone >= 3 },
          { label: `已执行查体项目 ${performed} 项`, done: performed >= 6 },
        ],
        steps: [
          { key: "symptom", label: "症状与病史", status: "done" },
          { key: "exam", label: "查体验证", status: "current", hint: "准备 → 勾选执行 → 结束整理" },
          { key: "judge", label: "初步判断", status: "todo" },
        ],
        cta: `提交${REPORT_LABEL.prelim_diagnosis}`,
        blockReason: null,
      };
    }
    case "workup": {
      const placedEss = s.orders.filter((o) => o.priority === "essential").length;
      const released = s.orders.filter((o) => o.released).length;
      const viewed = s.orders.filter((o) => o.viewed).length;
      const lack = Math.max(0, 3 - placedEss);
      return {
        name: "开立并判读关键辅助检查",
        desc: "用实验室与影像学证据验证初步判断，注意必查项目的完整性。",
        conditions: [
          { label: `必查项目开立 ${Math.min(placedEss, 3)}/3 项`, done: placedEss >= 3 },
          { label: `结果回报 ${released} 项 · 已判读 ${viewed} 项`, done: s.orders.length > 0 && viewed >= released && released > 0 },
        ],
        steps: [
          { key: "symptom", label: "症状与体征", status: "done" },
          { key: "lab", label: "实验室与影像证据", status: "current", hint: "开立 → 等待回报 → 逐条判读" },
          { key: "severity", label: "严重度判断", status: "todo" },
        ],
        cta: "完成检查 · 进入临床判断",
        blockReason: lack > 0 ? `还需开立 ${lack} 项必查项目` : null,
      };
    }
    case "diagnosis": {
      const essViewed = s.orders.filter((o) => o.priority === "essential" && o.viewed).length;
      return {
        name: "确立诊断并分级严重度",
        desc: "整合病史、查体与检查证据，提交明确诊断与严重度分级。",
        conditions: [
          { label: `必查结果判读 ${essViewed} 项`, done: essViewed >= 3 },
          { label: "明确诊断 + 严重度分级 + 诊断依据", done: hasReport(s, "confirmed_diagnosis") },
        ],
        steps: [
          { key: "symptom", label: "症状与体征", status: "done" },
          { key: "lab", label: "实验室证据", status: "done" },
          { key: "severity", label: "严重度判断", status: "current", hint: "诊断 → 鉴别 → 严重度分级" },
        ],
        cta: `提交${REPORT_LABEL.confirmed_diagnosis}`,
        blockReason: null,
      };
    }
    case "treatment": {
      const hasResus = s.treatments.length > 0;
      return {
        name: planRounds === 0 ? "制定初始治疗方案" : "根据病情演化完善治疗",
        desc: "围绕当前最紧急的问题组织初始方案；方案不完善时病情将演化。",
        conditions: [
          { label: `已下达治疗措施 ${s.treatments.length} 项`, done: hasResus },
          { label: "已提交完整治疗方案", done: planRounds > 0 },
        ],
        steps: [
          { key: "symptom", label: "病情确认", status: "done" },
          { key: "plan", label: "治疗决策", status: "current", hint: "紧迫问题 → 措施优先级 → 疗效观察" },
          { key: "reeval", label: "再评估", status: "todo" },
        ],
        cta: planRounds === 0 ? "提交治疗方案（第 1/2 次）" : "补充治疗方案（第 2/2 次）",
        blockReason: null,
      };
    }
    case "done":
      return {
        name: "病情演变回顾与复盘",
        desc: "全部环节已完成，查看病程演化并生成完整评估报告。",
        conditions: [{ label: "五环节报告均已提交", done: true }],
        steps: [
          { key: "symptom", label: "诊疗全程", status: "done" },
          { key: "reeval", label: "再评估", status: "done" },
          { key: "review", label: "复盘", status: "current" },
        ],
        cta: "生成评估报告 · 进入复盘",
        blockReason: null,
      };
  }
}
