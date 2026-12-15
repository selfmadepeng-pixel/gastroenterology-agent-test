// ============================================================
// AOSC 虚拟病人智能体 — 领域类型定义
// 规则引擎是病情状态、结果释放、评分与安全红线的唯一权威。
// ============================================================

export type UserRole = "student" | "teacher";

export interface User {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  className?: string;
  /** 专业（名册学生有；演示账号可缺省） */
  major?: string;
  /** 教师端学生管理停用标记：true 时禁止登录 */
  disabled?: boolean;
  /** 管理员教师：可管理其他教师账号（仅内置主管理账号持有；普通教师缺省 false） */
  isAdmin?: boolean;
}

// ---------- 病例与状态机 ----------

export type StateCode =
  | "S0" | "S1" | "S2" | "S3" | "S4" | "S5" | "S6" | "S7A" | "S7B" | "S8";

export type ModuleCode =
  | "inquiry" | "exam" | "orders" | "diagnosis" | "treatment" | "communication" | "notes";

export interface Vitals {
  tempC: number;        // 体温
  hr: number;           // 心率
  sbp: number;          // 收缩压
  dbp: number;          // 舒张压
  rr: number;           // 呼吸
  spo2: number;         // 血氧
  gcs: number;          // 意识 (15=清, 13-14=淡漠, <13=障碍)
  urineMlH: number;     // 尿量 ml/h
  lactate: number;      // 灌注指标（内部字段；AOSC 病例不向学生展示乳酸概念）
}

export type ConditionPhase =
  | "baseline"       // 入院基线（感染、未休克）
  | "compensated"    // 初始治疗有效、未源控制
  | "shock"          // 感染性休克（S7A）
  | "resuscitated"   // 复苏后部分纠正
  | "recovering";    // 源控制后好转（S7B）

export interface CaseIdentity {
  name: string;
  age: number;
  sex: "男" | "女";
  occupation: string;
  chiefComplaint: string;
}

export interface InquiryTopic {
  id: string;
  label: string;          // 话题名（学生侧在完成度中只显示已采集类别）
  tier: "A" | "B" | "C";  // 信息层级：A 关键 / B 重要 / C 补充
  actor: "patient" | "family" | "both";
  keywords: string[];     // 语义抽取（确定性关键词匹配）
  patientFact: string;    // 患者口径事实（仅当问到才可见）
  familyFact: string;     // 家属口径事实
  secret?: boolean;       // 不向学生标识为"遗漏点"的具体内容
}

export type ExamCategory = "vitals" | "general" | "skin" | "abdominal" | "other";

export interface ExamItem {
  id: string;
  name: string;
  category: ExamCategory; // 一级目录：生命体征/全身状态/皮肤/腹部/其他部位
  subCategory?: string;   // 二级目录（腹部：视诊/听诊/叩诊/触诊；其他部位：淋巴结/胸部/脊柱四肢/神经系统）
  method?: string;        // 检查方法提示（规范操作教学）
  core?: boolean;         // AOSC 核心体征项目（评分 EXM-01 覆盖口径）
  sequenceGroup: number;  // 腹部四诊顺序组：视1 听2 叩3 触4，其他 0
  danger?: boolean;       // 危险操作（可被 Level3 阻断）
  resultStable: string;   // 稳定期结果（勾选执行后才可见）
  resultShock: string;    // 休克期结果
  costMin: number;        // 虚拟耗时
}

export type OrderPriority = "essential" | "reasonable" | "optional" | "unreasonable" | "dangerous_delay";

/** 检查结果分组（展示层六组 + other 兜底） */
export type OrderGroup = "blood" | "liver" | "coagulation" | "renal" | "inflammation" | "imaging" | "other";

/** 单项检测指标异常状态（value=null 时前端按"未回报"展示） */
export type AnalyteFlag = "normal" | "high" | "low" | "critical";

/** 结构化检测指标：数值/单位/参考范围/异常状态（单位可缺失，如 pH 无量纲） */
export interface OrderAnalyte {
  name: string;
  value: number | null;
  unit?: string;
  refRange?: string;
  flag: AnalyteFlag;
  group?: OrderGroup;      // 子项分组覆盖（如肝功套餐中的 PT 属凝血功能）
}

export interface OrderItem {
  id: string;
  name: string;
  priority: OrderPriority;
  group: OrderGroup;          // 展示分组
  source: string;             // 数据来源（开单科室/系统）
  releaseAfterMin: number;   // 回报所需虚拟分钟
  dynamicSecondReleaseMin?: number; // 血培养等动态二次回报
  result: string;
  secondResult?: string;
  analytes?: OrderAnalyte[];        // 结构化检测指标（影像/描述类可无）
  secondAnalytes?: OrderAnalyte[];  // 二次回报结构化指标
  interpretationHint: string; // 判读要点（复盘引用）
  costMin: number;            // 开立耗时
}

export interface TreatmentItem {
  id: string;
  name: string;
  layer: "L1" | "L2" | "L3" | "L4" | "L5";
  kind: "monitor" | "fluid" | "vasopressor" | "antibiotic" | "drainage" | "surgery" | "reassess" | "contraindicated";
  effectNote: string;
  costMin: number;
  requiresDiagnosis?: boolean;
}

export interface CommunicationScenario {
  id: string;
  title: string;
  stageHint: string;
  requiredPoints: string[];   // 覆盖要点 key
  pointLabels: Record<string, string>;
  familyQuestions: string[];
}

export interface StateDefinition {
  code: StateCode;
  title: string;          // 学生可见阶段名（不含泄题）
  studentHint: string;
}

// ---------- 五环节流程（问诊→查体→辅助检查→诊断→治疗） ----------

export type StageCode = "inquiry" | "exam" | "workup" | "diagnosis" | "treatment" | "done";

export type StageReportType =
  | "inquiry_report"       // 问诊报告（主诉/现病史/既往史）
  | "prelim_diagnosis"     // 初步诊断报告（查体后）
  | "confirmed_diagnosis"  // 明确诊断报告（检查后）
  | "treatment_plan";      // 治疗方案（最多两轮迭代）

export interface ReportEvaluation {
  score: number;           // 0-100，确定性评分
  pass: boolean;           // 是否达到环节要求
  hits: string[];          // 命中要点
  missing: string[];       // 缺失要点（学生可见反馈）
  comment: string;         // 评语（模板生成，可被 LLM 润色）
}

export interface StageReport {
  id: string;
  type: StageReportType;
  round: number;                 // 治疗方案第几轮（其余恒为 1）
  at: number;                    // simMinute
  content: Record<string, string>;
  evaluation: ReportEvaluation;
}

// ---------- 会话与事件 ----------

export type EventType =
  | "SESSION_STARTED" | "QUESTION_ASKED" | "FACT_REVEALED" | "TUTOR_INTERVENED"
  | "EXAM_PREP_DONE" | "EXAM_PERFORMED" | "EXAM_CLOSING_DONE"
  | "ORDER_PLACED" | "RESULT_RELEASED" | "RESULT_VIEWED"
  | "DIAGNOSIS_SUBMITTED" | "TREATMENT_ORDERED" | "COMMUNICATION_COMPLETED"
  | "NOTE_SAVED" | "SAFETY_EVENT_RAISED" | "STATE_TRANSITIONED" | "SESSION_COMPLETED"
  | "STAGE_ADVANCED" | "REPORT_SUBMITTED"
  | "SESSION_PAUSED" | "SESSION_RESUMED" | "TUTOR_ACK" | "EVIDENCE_MARKED"
  | "COMM_PROMPT_PUSHED";

export interface SessionEvent {
  id: string;
  seq: number;
  type: EventType;
  actor?: string;
  simMinute: number;
  payload: Record<string, unknown>;
  serverAt: string;
}

export interface PlacedOrder {
  orderId: string;
  placedAt: number;       // simMinute
  priority: OrderPriority;
  released: boolean;
  releasedAt?: number;
  secondReleased?: boolean;
  viewed: boolean;
}

export interface DiagnosisRecord {
  id: string;
  at: number;
  primary: string;
  severity: "mild" | "moderate" | "severe" | "";
  etiology: string;
  differentials: string[];
  /** 结构化鉴别诊断条目（诊断名 + 对应依据）；导出报告时按「名称：依据；名称：依据。」中文分号连接 */
  differentialItems?: { name: string; basis: string }[];
  evidence: string[];
  correct: boolean;
}

export interface TreatmentRecord {
  treatmentId: string;
  at: number;
}

export interface CommRecord {
  scenarioId: string;
  at: number;
  coveredPoints: string[];
  confirmedUnderstanding: boolean;
  studentText: string;
}

export interface ClinicalNote {
  chiefComplaint: string;
  presentHistory: string;
  physicalExam: string;
  investigations: string;
  diagnosis: string;
  treatment: string;
  communication: string;
  savedAt: number;
}

export interface TutorIntervention {
  id: string;
  level: 1 | 2 | 3;
  triggerType: string;
  reasonCode: string;
  message: string;
  at: number;
  /** 介入发生时的诊疗环节（评分事件追溯用） */
  stage?: string;
  source: "ai" | "template" | "teacher";
  /** 教师人工介入时的教师姓名（source=teacher 时存在） */
  teacherName?: string;
  /** 学生已查看（simMinute） */
  viewedAt?: number;
  /** 学生已采纳（simMinute） */
  adoptedAt?: number;
}

export interface SafetyEvent {
  id: string;
  code: string;
  title: string;
  severity: "warning" | "critical";
  capScore?: number;       // 70 / 60
  zeroItemCodes?: string[];
  evidenceEventIds: string[];
  at: number;
}

export interface DialogueMessage {
  id: string;
  role: "student" | "patient" | "family" | "tutor" | "system";
  content: string;
  at: number;
  topicsHit?: string[];
}

export interface ScoreItem {
  itemId: string;
  code: string;
  title: string;
  maxPoints: number;
  rawScore: number;
  finalScore: number;
  rationale: string;
  evidenceEventIds: string[];
  /** 来源诊疗阶段（问诊/查体/辅助检查/诊断/治疗/全流程） */
  stageLabel?: string;
}

/** 五维岗位胜任力维度（雷达图）：原始分归一化到 0-100 */
export interface ScoreDimension {
  code: string;           // FLOW / KNOW / DECIDE / THINK / COMM
  title: string;
  raw: number;            // 原始得分
  rawMax: number;         // 原始满分（40/31/25/18/任务数）
  score: number;          // 归一化 0-100
  items: ScoreItem[];     // 维度细目（证据可追溯）
}

// ============================================================
// 统一评分事件（可追溯：每个得分/扣分/安全封顶/提示/未覆盖/不适用一条）
// 由 scoreSession 在评分时一次性派生，不改变任何分数口径
// ============================================================
export type ScoreEventType = "得分" | "扣分" | "安全封顶" | "提示扣分" | "未覆盖" | "不适用";

export interface ScoreEvent {
  scoreEventId: string;
  studentId: string;
  sessionId: string;
  /** 诊疗环节 code：inquiry/exam/workup/diagnosis/treatment/global/safety/autonomy */
  stageId: string;
  /** 环节中文名（问诊/查体/辅助检查/诊断/治疗/全流程） */
  stageLabel: string;
  /** 能力维度 code：FLOW/KNOW/DECIDE/THINK/COMM；安全事件为 SAFETY，提示为 AUTONOMY */
  abilityDimension: string;
  dimensionTitle: string;
  /** 量表规则 id（rubric moduleItem.id，如 d1-01；安全事件为安全码，提示为 TUTOR-Ln） */
  ruleId: string;
  /** 细目 code（如 FLOW-INQ-STRUCT） */
  ruleCode: string;
  ruleName: string;
  eventType: ScoreEventType;
  /** 细目原始分口径的分数变化（得分正/扣分负；安全封顶/提示/未覆盖/不适用为 0，效果见 explanation） */
  scoreDelta: number;
  /** 触发证据的客观描述（含操作与判读依据） */
  triggerEvidence: string;
  /** 主关联学生操作/事件 id（evidenceEventIds 首个），无则为 null */
  operationId: string | null;
  /** 完整证据链事件 id 列表 */
  evidenceEventIds: string[];
  /** 评分生成时刻 ISO 时间 */
  timestamp: string;
  /** 判定说明（为什么得/扣/清零/封顶） */
  explanation: string;
  /** 改进建议（扣分/未覆盖时给出） */
  advice?: string;
}

export interface ScoreSummary {
  /** 五维岗位胜任力（唯一统计口径，各 0-100，综合总分 = 五维平均） */
  dimensions: ScoreDimension[];
  autonomy: {
    tutorL1: number; tutorL2: number; tutorL3: number;
    autonomyRate: number;
  };
  processMetrics: {
    simMinutes: number;
    keyOmissions: string[];
    repeatedQuestions: number;
    diagnosisUpdates: number;
    commCoverageRate: number;
  };
  safetyEvents: SafetyEvent[];
  capScore: number | null;
  finalScore: number;
  /** 统一评分事件流（得分/扣分/安全封顶/提示扣分/未覆盖/不适用，逐条可追溯） */
  events: ScoreEvent[];
  feedback: string;
  completedAt: string;
}

export interface Session {
  id: string;
  studentId: string;
  /** 病例 ID（创建会话时指定，用于病例标题与扩展映射） */
  caseId: string;
  caseVersionId: string;
  rubricVersionId: string;
  knowledgeReleaseId: string;
  promptVersionId: string;
  status: "active" | "paused" | "completed" | "aborted";
  currentState: StateCode;
  stateVersion: number;
  simMinute: number;
  condition: ConditionPhase;
  vitals: Vitals;
  /** 上一次体征（用于趋势箭头/变化值展示） */
  prevVitals?: Vitals;
  /** 体征最近更新的虚拟时刻（simMinute） */
  vitalsUpdatedAt?: number;
  /** 教师暂停信息 */
  pausedBy?: string;
  pausedAt?: string;
  stage: StageCode;             // 当前教学环节
  reports: StageReport[];       // 各环节产出报告
  askedTopics: string[];
  /** 仅经快捷提问覆盖、且未被自由输入覆盖的话题（评分时低权重口径） */
  quickTopics: string[];
  topicAskCounts: Record<string, number>;
  /** 查体前准备已完成的步骤（identity/explain/hand_hygiene/privacy） */
  examPrepSteps: string[];
  /** 查体前准备（核对身份/解释目的/手卫生/隐私遮挡）是否全部完成 */
  examPrepDone: boolean;
  /** 查体前曾被患者提醒（未做准备直接查体） */
  examPrepReminded: boolean;
  /** 查体结束整理（恢复体位/告知结束/感谢配合）是否完成 */
  examClosingDone: boolean;
  performedExams: string[];
  orders: PlacedOrder[];
  diagnoses: DiagnosisRecord[];
  treatments: TreatmentRecord[];
  communications: CommRecord[];
  note: ClinicalNote | null;
  dialogue: DialogueMessage[];
  tutor: TutorIntervention[];
  safety: SafetyEvent[];
  events: SessionEvent[];
  lastKeyActionAt: number;
  /** 沟通情境引导（当前最新一批）：nonce 递增，前端按变化自动打开告知面板并高亮建议场景 */
  commPrompt?: { nonce: number; scenarioIds: string[]; at: number } | null;
  /** 已推送过的引导触发键（幂等，同一触发点只推一次） */
  commPromptsGiven?: string[];
  /** 治疗定稿转归结论（转归观察窗复评后写入；任务栏转归卡与复盘引用） */
  outcomeNote?: { recovering: boolean; text: string; at: number } | null;
  createdAt: string;
  completedAt?: string;
  score?: ScoreSummary;
}

// ---------- 量表 ----------

export interface RubricItem {
  id: string;
  view: "module" | "competency";
  module?: ModuleCode;
  code: string;
  title: string;
  maxPoints: number;
}

export interface RubricVersion {
  id: string;
  name: string;
  status: "published";
  moduleItems: RubricItem[];
  competencyItems: RubricItem[];
}

// ---------- 知识库 ----------

export interface KnowledgeNode {
  code: string;
  parent: string | null;
  level: number;
  title: string;
  kind: "category" | "point";
  type?: string;            // 知识点分类：概念性 / 程序性 / 事实性
  tags: string[];           // 重点 / 考点 / 难点 / 课程思政
  content?: string;
  modules: ModuleCode[];    // 关联教学模块
}

// ---------- 教师端：病例版本与发布检查 ----------

export interface PublishConflict {
  id: string;
  field: string;
  title: string;
  sourceA: { label: string; value: string };
  sourceB: { label: string; value: string };
  resolution?: string;      // 确认后的 canonical 值
  resolvedBy?: string;
  resolvedAt?: string;
}

// 版本操作留痕（发布/撤回/归档/恢复/复制/编辑/冲突确认）
export interface VersionEvent {
  action: "create" | "edit" | "publish" | "unpublish" | "archive" | "restore" | "duplicate" | "resolve_conflict";
  actor: string;
  at: string;
  detail?: string;
}

export interface CaseVersion {
  id: string;
  caseId: string;
  version: string;
  status: "draft" | "blocked" | "validated" | "published" | "archived";
  conflicts: PublishConflict[];
  createdAt: string;
  publishedAt?: string;
  history?: VersionEvent[];
}

export interface CaseTemplate {
  id: string;
  disease: string;
  title: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  identity: CaseIdentity;
  playable: boolean;
  summary: string;
  versions: CaseVersion[];
}
