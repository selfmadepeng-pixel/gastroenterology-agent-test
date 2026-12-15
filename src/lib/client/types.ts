// 前端共享类型：与服务端 buildSnapshot 白名单 DTO 对齐
import type {
  AnalyteFlag, ClinicalNote, CommRecord, ConditionPhase, DiagnosisRecord, DialogueMessage,
  OrderAnalyte, OrderGroup, OrderPriority, SafetyEvent, ScoreSummary, StageCode, StageReport, StateCode,
  TutorIntervention, Vitals,
} from "../domain/types";

export type { StageCode, StageReport };
export type { AnalyteFlag, OrderAnalyte, OrderGroup };

export interface SnapshotOrder {
  orderId: string;
  name: string;
  priority: OrderPriority;
  placedAt: number;
  released: boolean;
  releasedAt?: number;
  result: string | null;
  secondReleased: boolean;
  secondResult: string | null;
  /** 展示分组（血常规/肝功能/凝血/肾功能/炎症灌注/影像/其他） */
  group: OrderGroup;
  /** 数据来源（开单科室/系统） */
  source: string;
  /** 结构化检测指标（released 才下发；影像/描述类为 null） */
  analytes: OrderAnalyte[] | null;
  /** 二次回报结构化指标（secondReleased 才下发） */
  secondAnalytes: OrderAnalyte[] | null;
  viewed: boolean;
  etaMin: number;
}

export interface SnapshotExam {
  id: string;
  name: string;
  category: "vitals" | "general" | "skin" | "abdominal" | "other";
  subCategory?: string;
  method?: string;
  core: boolean;
  danger: boolean;
  costMin: number;
  performed: boolean;
}

export interface SnapshotTreatment {
  id: string;
  name?: string;
  layer?: string;
  at: number;
  effectNote?: string;
}

export type EvidenceCategory =
  | "history" | "exam" | "result" | "diagnosis" | "treatment" | "communication" | "note" | "report" | "marked";

export interface EvidenceItemDto {
  eventId: string;
  category: EvidenceCategory;
  label: string;
  detail?: string;
  at: number;
}

export interface SessionVersions {
  caseVersionId: string;
  rubricVersionId: string;
  knowledgeReleaseId: string;
  promptVersionId: string;
}

/** 疾病导航路径（面包屑四段：系统 / 一级分类 / 亚类 / 病例导航短名） */
export interface CaseNavPath {
  system: string;
  category: string;
  categoryId: string;
  sub: string;
  subCode: string;
  crumb: string;
}

export interface Snapshot {
  id: string;
  status: "active" | "paused" | "completed" | "aborted";
  state: StateCode;
  stateVersion: number;
  stateTitle?: string;
  stateHint?: string;
  caseId: string;
  caseTitle: string;
  /** 疾病导航面包屑（导航节点名口径；页内病例名仍用中性 caseTitle） */
  casePath?: CaseNavPath | null;
  /** 问诊阶段快捷提问（病例档案下发；null/缺省时前端回退默认问题集） */
  quickInquiry?: { topicId: string; question: string }[] | null;
  /** 明确诊断是否做严重程度分级（false 时诊断面板/报告表单隐藏分级项，如消化性溃疡；缺省视为 true） */
  severityGrading?: boolean;
  /** 并发症评估字段是否展示（仅 noSeverity 病例有意义；false 时诊断报告不展示并发症评估，缺省视为 true） */
  complicationEval?: boolean;
  /** 治疗方案面板病例级提示文案（档案下发；null 不展示） */
  planHint?: string | null;
  /** 灌注指标是否已对学生可见（血气检查回报 或 病情进展强制回报）；false 时前端不得展示灌注指标数值 */
  lactateKnown: boolean;
  /** 已被学生标记为证据的对话消息 id */
  markedMessageIds: string[];
  simMinute: number;
  condition: ConditionPhase;
  /** 学生端体征白名单：灌注指标未可见（lactateKnown=false）时 lactate 为 null，前端显示"未检测" */
  vitals: Omit<Vitals, "lactate"> & { lactate: number | null };
  prevVitals: (Omit<Vitals, "lactate"> & { lactate: number | null }) | null;
  vitalsUpdatedAt: number;
  versions: SessionVersions;
  pausedBy: string | null;
  stage: StageCode;
  reports: StageReport[];
  patient: { name: string; sex: string; age: number; chiefComplaint: string };
  askedTopics: string[];
  examPrepDone: boolean;
  examPrepSteps: string[];
  examClosingDone: boolean;
  topicCoverage: { A: { asked: number; total: number }; B: { asked: number; total: number } };
  exams: SnapshotExam[];
  /** 已执行查体结果（执行顺序），at=虚拟分钟，run=同批执行批次 id */
  examResults: { id: string; name: string; result: string; at: number; run: string }[];
  orders: SnapshotOrder[];
  diagnoses: DiagnosisRecord[];
  treatments: SnapshotTreatment[];
  communications: CommRecord[];
  note: ClinicalNote | null;
  dialogue: DialogueMessage[];
  tutor: TutorIntervention[];
  safety: SafetyEvent[];
  evidence: EvidenceItemDto[];
  lastEventSeq: number;
  completedAt?: string;
  /** 沟通情境引导（最新一批）：nonce 变化时前端自动打开告知面板并高亮 scenarioIds 建议场景 */
  commPrompt?: { nonce: number; scenarioIds: string[]; at: number } | null;
  /** 治疗定稿转归结论（done 阶段任务栏转归卡展示） */
  outcomeNote?: { recovering: boolean; text: string; at: number } | null;
}

export interface ActionResponse {
  snapshot: Snapshot;
  tutor: TutorIntervention | null;
  [key: string]: unknown;
}

export interface CommScenarioDto {
  id: string;
  title: string;
  stageHint: string;
  pointLabels: Record<string, string>;
  completed: boolean;
}

export interface OrderCatalogDto {
  id: string;
  name: string;
  placed: boolean;
  etaMin: number;
}

export interface DebriefData {
  score: ScoreSummary;
  snapshot: Snapshot;
  /** 事件 ID → 可读证据描述（证据链展示） */
  evidenceIndex?: Record<string, { label: string; simMinute: number }>;
  alreadyCompleted?: boolean;
}

export type { ScoreSummary };
