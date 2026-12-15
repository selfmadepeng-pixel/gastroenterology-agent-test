// ============================================================
// 通用推演引擎 · 病例推演档案注册表（模块化）
//
// - AOSC（case-aosc）保留完整深度模拟引擎（状态机/休克轨迹/胆道引流评分），
//   不在本注册表登记（getSimProfile 返回 null，引擎走 isDeepSimulation 默认路径）。
// - 其余九大分类代表病例登记「通用临床推演档案」：
//   复用疾病无关的五环节 stage 骨架（问诊→查体→辅助检查→诊断→治疗），
//   由档案提供各病例专属的 问诊话题 / 查体结果覆盖 / 检查目录 / 治疗方案 /
//   诊断评分关键词 / 平稳体征轨迹 / 角色 persona / 治疗评估分组。
//   LLM 负责自然语言表达，确定性引擎管状态推进与环节评分（通用评分，见 engine.scoreGenericSession）。
// - 通用模式不引入 AOSC 专属的休克/胆道引流状态机（避免医学错误）；
//   体征按档案在 base→worse→recover 间缓慢演变，病情演化文案由 evolutionRound1 提供。
// ============================================================

import type {
  ExamItem, InquiryTopic, OrderItem, TreatmentItem, Vitals,
} from "./types";

// ---------- 推演档案类型 ----------
export interface SimProfile {
  caseId: string;
  /** 患者身份（对话 persona 与快照 patient） */
  identity: { name: string; age: number; sex: "男" | "女"; occupation: string; chiefComplaint: string };
  /** 学生端首次自然语言主诉（诊断前展示，不泄标准诊断） */
  chiefDisplay: string;
  /** 学科方向描述（病例卡副标题，中性） */
  diseaseLabel: string;

  /** 基础/恶化/好转体征（通用模式平稳缓慢演变，无休克相位） */
  baseVitals: Vitals;
  worseVitals: Vitals;
  recoverVitals: Vitals;
  /** 恶化 onset（虚拟分钟）：未有效治疗时的病情进展点（仅影响体征与演化文案） */
  worsenOnsetMin: number;

  /** 患者/家属角色提示（LLM persona） */
  patientPersona: string;
  familyPersona: string;
  /** 家属称谓（女儿/儿子/丈夫等），用于对话与话题事实 */
  familyRole: string;

  /** 五环节内容 */
  inquiryTopics: InquiryTopic[];
  /** 查体结果覆盖：examId → { stable, worse }（未覆盖的通用项目沿用通用查体默认结果） */
  examOverrides: Record<string, { stable: string; worse: string }>;
  /** 查体目录覆盖：存在时整体替代全局 EXAM_CATALOG（病例特异查体项集合；
   *  结果文本优先 examOverrides，其次条目自身双相位文案；缺省沿用全局目录+GENERIC_EXAM_FALLBACK）。
   *  评分口径：scoreGenericSession 核心查体项仍以 examOverrides 键为准（应包含在本目录内）。 */
  exams?: ExamItem[];
  orders: OrderItem[];
  treatments: TreatmentItem[];

  /** 诊断评分关键词 */
  dx: {
    confirmedFull: string[];     // 明确诊断命中词（满分档）
    confirmedPartial: string[];  // 方向正确但未明确（部分分档）
    prelimDirection: string[];   // 初步诊断方向词
    basisSymptom: string[];      // 诊断依据·症状学词
    basisExam: string[];         // 诊断依据·查体词
    basisLab: string[];          // 诊断依据·实验室词
    basisImaging: string[];      // 诊断依据·影像词
    severityWords: string[];     // 严重度分级词
    canonicalName: string;       // 核心诊断名（提示与复盘用）
    /** 本病例不做严重程度分级（如消化性溃疡）：true 时诊断面板隐藏严重度选择、报告文本不再解析分级、DiagnosisRecord.severity 恒为空 */
    noSeverity?: boolean;
    /** 连「并发症评估」字段也一并移除（需配合 noSeverity）：诊断报告不展示该字段、校验不考核其 25 分项 */
    noComplicationEval?: boolean;
  };

  /** 治疗方案面板病例级提示文案（治疗报告表单顶部展示；缺省不展示） */
  planHint?: string;

  /** 治疗方案评估分组（按各病例治疗原则） */
  planGroups: { key: string; label: string; keys: string[] }[];
  /** 治疗禁忌关键词与原因 */
  contraindicatedWords: string[];
  contraindicatedReason: string;
  /** 方案不完善时的病情演化文案（第一轮） */
  evolutionRound1: string;
  /** 治疗方案通过所需最少命中组数（缺省=组数-1；教学简化病例可设 1——方案命中任一关键治疗组即一轮通过） */
  planMinHits?: number;
  /** 有效治疗 kind 列表（命中即视为"有效治疗"→好转） */
  effectiveTreatmentKinds: string[];

  /** 问诊阶段快捷提问（按优先级排序；前端按未问话题实时过滤取前 5；缺省回退 AOSC 默认问题集） */
  quickInquiry?: { topicId: string; question: string }[];

  /** 沟通情境文案参数（确定性引导与家属追问的病例口吻适配）：
   *  kin = 家属对患者的称谓（默认"我妈"）；procedure = 关键操作口语名（默认"胆道引流手术"）；
   *  scenarioIds = 该病例启用的告知场景 id 白名单（缺省=全部 COMM_SCENARIOS；
   *  白名单外场景不下发面板、不触发引导、不计入遗漏类别）；
   *  scenarios 按场景 id 覆盖告知要点 pointLabels 与家属追问 familyQuestion
   *  （缺省沿用 COMM_SCENARIOS 默认文案，并按 kin 自动替换称谓）。 */
  comm?: {
    kin: string;
    procedure: string;
    scenarioIds?: string[];
    scenarios?: Record<string, { pointLabels?: Record<string, string>; familyQuestion?: string }>;
  };
}

// ---------- 注册表 ----------
const PROFILES = new Map<string, SimProfile>();

export function registerSimProfile(p: SimProfile): void {
  PROFILES.set(p.caseId, p);
}

/** 按 caseId 解析推演档案；AOSC 返回 null（走深度引擎默认路径） */
export function getSimProfile(caseId: string): SimProfile | null {
  return PROFILES.get(caseId) ?? null;
}

/** 是否可推演：AOSC 深度引擎 或 已注册通用推演档案 */
export function hasSimProfile(caseId: string): boolean {
  return caseId === "case-aosc" || PROFILES.has(caseId);
}

/** 全部通用推演病例 id（供批量/测试/预检） */
export function listGenericProfileIds(): string[] {
  return [...PROFILES.keys()];
}

// ---------- 通用查体默认结果 ----------
// 通用模式复用 EXAM_CATALOG 的结构骨架（操作/顺序/耗时/core 标记），
// 结果文本由各病例 examOverrides 覆盖；未覆盖项目给出疾病中性的通用观察。
// 该映射以 EXAM_CATALOG 的 id 为键，保证前端查体操作台与评分口径一致。
export const GENERIC_EXAM_FALLBACK: { stable: string; worse: string } = {
  stable: "按规范完成该项检查，未见明显异常发现。",
  worse: "按规范完成该项检查，患者一般情况较前变差，余未见明显异常发现。",
};

// 数据登记在 sim-profiles-data.ts（按分类拆分以保持可读性）。
// 该文件 import 本模块的类型与 registerSimProfile 完成注册（副作用模块）。
// 为打破 import 环，本模块不 import/re-export 数据文件；
// 由消费方 engine.ts 在使用 getSimProfile 前 `import "./sim-profiles-data"` 触发注册。
