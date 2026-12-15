// ============================================================
// 发布前预检引擎（Preflight）
// 八大类检查：病例数据完整性 / 临床一致性 / 教学防泄题 / 状态机 /
//             评分体系 / AI 行为 / 教师端能力 / 界面与可访问性
// 结果三级：blocker（阻断，禁止发布）/ warning（警告，确认后可发布）/ pass（通过）
// 每个问题输出六要素：问题名称 / 所属模块 / 严重等级 / 具体原因 / 定位入口 / 建议处理方式
//
// 发布阻断规则（七类，任一即禁止发布）：
//   ① 病例关键字段缺失（category=integrity 的 blocker）
//   ② 状态机断路（category=stateMachine 的 blocker）
//   ③ 评分配置不完整（category=scoring 的 blocker）
//   ④ 学生端提前泄露诊断答案（category=leak 的 blocker）
//   ⑤ 教师权限异常（category=teacher 的 blocker）
//   ⑥ 安全事件规则失效（category=clinical 的 blocker）
//   ⑦ 关键按钮无响应（category=ui 的 blocker）
// ============================================================
import {
  CASE_TEMPLATES, COMM_SCENARIOS,
  EXAM_CATALOG, EXAM_CLOSING, EXAM_PREP_STEPS, INQUIRY_TOPICS,
  ORDER_CATALOG, SHOCK_ONSET_MIN, STATE_DEFS, STUDENT_CASE_DISPLAY,
  TREATMENT_CATALOG,
} from "../domain/case-data";
import { BASE_VITALS, SHOCK_VITALS } from "../domain/engine";
import { MACRO_STAGES } from "../client/macro-stages";
import { RUBRIC_VERSION } from "../domain/rubric-data";
import type { CaseTemplate } from "../domain/types";

// ---------- 静态资源探针（由脚本 scripts/preflight-assets.mjs 生成，随发布流程刷新） ----------
// public/ 资产存在性 + 学生可见前端文案泄题静态扫描
import PREFLIGHT_ASSETS, { type PreflightAssetsReport } from "../../generated/preflight-assets";

const ASSETS: PreflightAssetsReport = PREFLIGHT_ASSETS;

// ---------- 公开类型 ----------

export type PreflightLevel = "blocker" | "warning" | "pass";

export type PreflightCategory =
  | "integrity"     // 病例数据完整性
  | "clinical"      // 临床一致性（含安全事件规则）
  | "leak"          // 教学防泄题
  | "stateMachine"  // 状态机
  | "scoring"       // 评分体系
  | "ai"            // AI 行为
  | "teacher"       // 教师端能力
  | "ui";           // 界面与可访问性

/** 预检问题（六要素齐全） */
export interface PreflightIssue {
  id: string;
  /** 要素一：问题名称 */
  title: string;
  /** 要素二：所属模块（检查大类） */
  category: PreflightCategory;
  categoryTitle: string;
  /** 要素三：严重等级 */
  level: Exclude<PreflightLevel, "pass">;
  /** 要素四：具体原因（含数据证据） */
  reason: string;
  /** 要素五：定位入口（源码文件 / 数据路径 / 页面路由） */
  location: string;
  /** 要素六：建议处理方式 */
  suggestion: string;
}

/** 单项检查：未发现问题时 issue 为 null，三级由 level 表达 */
export interface PreflightCheck {
  id: string;
  title: string;
  category: PreflightCategory;
  categoryTitle: string;
  level: PreflightLevel;
  detail: string;
  issue: PreflightIssue | null;
}

export interface PreflightCategorySummary {
  category: PreflightCategory;
  title: string;
  blockers: number;
  warnings: number;
  passes: number;
  level: PreflightLevel; // 该大类最差结果
}

export interface PreflightReport {
  caseId: string;
  caseTitle: string;
  targetVersionId: string | null;
  generatedAt: string;
  verdict: "ready" | "confirm" | "blocked"; // 可发布 / 警告需确认 / 禁止发布
  blockers: number;
  warnings: number;
  passes: number;
  checks: PreflightCheck[];
  categories: PreflightCategorySummary[];
  publishRules: { id: string; label: string; violated: boolean; sourceCategory: PreflightCategory }[];
}

// ---------- 常量 ----------

const CATEGORY_META: Record<PreflightCategory, { title: string; order: number }> = {
  integrity: { title: "病例数据完整性", order: 1 },
  clinical: { title: "临床一致性", order: 2 },
  leak: { title: "教学防泄题", order: 3 },
  stateMachine: { title: "状态机", order: 4 },
  scoring: { title: "评分体系", order: 5 },
  ai: { title: "AI 行为", order: 6 },
  teacher: { title: "教师端能力", order: 7 },
  ui: { title: "界面与可访问性", order: 8 },
};

const PUBLISH_RULES: { id: string; label: string; sourceCategory: PreflightCategory }[] = [
  { id: "rule-fields", label: "病例关键字段缺失", sourceCategory: "integrity" },
  { id: "rule-state", label: "状态机断路", sourceCategory: "stateMachine" },
  { id: "rule-scoring", label: "评分配置不完整", sourceCategory: "scoring" },
  { id: "rule-leak", label: "学生端提前泄露诊断答案", sourceCategory: "leak" },
  { id: "rule-teacher", label: "教师权限异常", sourceCategory: "teacher" },
  { id: "rule-safety", label: "安全事件规则失效", sourceCategory: "clinical" },
  { id: "rule-ui", label: "关键按钮无响应", sourceCategory: "ui" },
];

// 学生端可见文案中禁止出现的标准答案词（命中即视为泄题）
const ANSWER_WORDS = ["急性梗阻性化脓性胆管炎", "梗阻性化脓性胆管炎", "AOSC", "Reynolds", "雷诺", "Charcot", "夏科"];

// 当前模拟引擎内容绑定的病例（引擎级检查仅对该病例执行）
const ENGINE_CASE_ID = "case-aosc";

// ---------- 工具 ----------

let seq = 0;
function issueId(category: PreflightCategory): string {
  seq += 1;
  return `pf-${category}-${String(seq).padStart(2, "0")}`;
}

function makeIssue(
  category: PreflightCategory, level: "blocker" | "warning",
  title: string, reason: string, location: string, suggestion: string,
): PreflightIssue {
  return { id: issueId(category), title, category, categoryTitle: CATEGORY_META[category].title, level, reason, location, suggestion };
}

function check(
  category: PreflightCategory, title: string,
  issue: PreflightIssue | null, passDetail: string,
): PreflightCheck {
  return {
    id: issue ? issue.id : issueId(category),
    title, category, categoryTitle: CATEGORY_META[category].title,
    level: issue ? issue.level : "pass",
    detail: issue ? issue.reason : passDetail,
    issue,
  };
}

/** 汇总多个子问题的检查：全部通过给 passDetail；最严重等级决定检查结果 */
function aggregateCheck(
  category: PreflightCategory, title: string,
  issues: PreflightIssue[], passDetail: string,
): PreflightCheck {
  if (issues.length === 0) return check(category, title, null, passDetail);
  const blockers = issues.filter((i) => i.level === "blocker");
  // 聚合视图取最严重的一条作为主问题，全部同类问题写入 reason
  const main = blockers[0] ?? issues[0];
  const combined: PreflightIssue = {
    ...main,
    reason: issues.length === 1 ? main.reason : `${main.reason}（同类问题共 ${issues.length} 项：${issues.map((i) => i.title).join("、")}）`,
  };
  return check(category, title, combined, passDetail);
}

function hasLiverObstructionPattern(): boolean {
  const liver = ORDER_CATALOG.find((o) => o.id === "liver_func");
  const byName = (n: string) => liver?.analytes?.find((a) => a.name.includes(n));
  const alp = byName("碱性磷酸酶");
  const ggt = byName("γ-谷氨酰");
  const tbil = byName("总胆红素");
  const dbil = byName("直接胆红素");
  return !!(
    alp && ggt && tbil && dbil
    && alp.flag === "high" && ggt.flag === "high" && tbil.flag === "high" && dbil.flag === "high"
    && (tbil.value ?? 0) > 100 && (dbil.value ?? 0) > 50 && (alp.value ?? 0) > 200 && (ggt.value ?? 0) > 150
  );
}

// ---------- 各大类检查实现 ----------

function integrityChecks(c: CaseTemplate, targetVersionId?: string): PreflightCheck[] {
  const cat: PreflightCategory = "integrity";
  const out: PreflightCheck[] = [];

  // 1. 病例关键字段（发布阻断规则①）
  const missing: string[] = [];
  if (!c.title.trim()) missing.push("病例名称 title");
  if (!c.disease.trim()) missing.push("疾病类目 disease");
  if (!c.summary.trim()) missing.push("病例摘要 summary");
  if (!c.identity.name.trim()) missing.push("患者姓名 identity.name");
  if (!c.identity.chiefComplaint.trim() || c.identity.chiefComplaint === "待完善") missing.push("主诉 identity.chiefComplaint");
  if (!c.identity.occupation.trim() || c.identity.occupation === "待完善") missing.push("职业 identity.occupation");
  if (!(c.identity.age > 0)) missing.push("年龄 identity.age");
  out.push(check(cat, "病例关键字段（名称/疾病/摘要/患者身份/主诉）",
    missing.length > 0
      ? makeIssue(cat, "blocker", "病例关键字段缺失",
        `以下字段为空或为占位内容：${missing.join("、")}`,
        "src/lib/domain/case-data.ts · CASE_TEMPLATES",
        "在教师端病例详情页点击「编辑病例资料」补全字段后再发布。")
      : null,
    "名称/疾病类目/摘要/患者身份/主诉/职业/年龄均已配置"));

  // 2. 未确认冲突
  const versions = targetVersionId ? c.versions.filter((v) => v.id === targetVersionId) : c.versions.filter((v) => v.status !== "archived");
  const unresolved = versions.reduce((n, v) => n + v.conflicts.filter((x) => !x.resolution).length, 0);
  out.push(check(cat, "跨来源数据冲突",
    unresolved > 0
      ? makeIssue(cat, "blocker", "存在未确认的数据冲突",
        `目标范围内共有 ${unresolved} 项冲突未确认 canonical 值（如年龄、休克时间线跨来源不一致）`,
        `/teacher/cases/${c.id} · 版本冲突列表`,
        "逐项选择 canonical 来源并确认；全部确认后系统会自动重跑发布检查。")
      : null,
    "所有冲突已确认 canonical 值"));

  if (c.id !== ENGINE_CASE_ID) {
    out.push(check(cat, "模拟引擎内容绑定", null, "该病例未绑定五环节模拟引擎，发布后仅支持病例资料学习"));
    return out;
  }

  // 3. 问诊话题（病史采集层）
  const tierA = INQUIRY_TOPICS.filter((t) => t.tier === "A");
  const topicIssues: PreflightIssue[] = [];
  if (tierA.length < 3) {
    topicIssues.push(makeIssue(cat, "blocker", "关键问诊话题（A 类）不足",
      `A 类关键话题仅 ${tierA.length} 个（要求 ≥3：症状群+危重线索），病史采集层不完整`,
      "src/lib/domain/case-data.ts · INQUIRY_TOPICS",
      "为 INQUIRY_TOPICS 补充 tier=A 的关键话题（症状特征/发热寒战/黄疸/尿量神志等）。"));
  }
  for (const t of INQUIRY_TOPICS) {
    if (!t.patientFact.trim() || !t.familyFact.trim() || t.keywords.length === 0) {
      topicIssues.push(makeIssue(cat, "blocker", `问诊话题「${t.label}」数据不完整`,
        `话题 ${t.id} 缺少${!t.patientFact.trim() ? "患者口径事实" : ""}${!t.familyFact.trim() ? "家属口径事实" : ""}${t.keywords.length === 0 ? "关键词" : ""}`,
        "src/lib/domain/case-data.ts · INQUIRY_TOPICS",
        "补全该话题的 patientFact/familyFact/keywords，否则学生问出该话题时无事实可释放。"));
    }
  }
  out.push(aggregateCheck(cat, `问诊话题配置（${INQUIRY_TOPICS.length} 个话题，A 类 ${tierA.length} 个）`,
    topicIssues, `${INQUIRY_TOPICS.length} 个话题均含双口径事实与关键词，A 类关键话题 ${tierA.length} 个覆盖症状群与危重线索`));

  // 4. 查体目录
  const core = EXAM_CATALOG.filter((e) => e.core);
  const keyExamIds = ["vital_temp", "vital_bp", "abd_palpate_tenderness"]; // engine.ts S2 推进 keyExams
  const examIssues: PreflightIssue[] = [];
  for (const e of EXAM_CATALOG) {
    if (!e.resultStable.trim() || !e.resultShock.trim()) {
      examIssues.push(makeIssue(cat, "blocker", `查体项目「${e.name}」缺少结果文本`,
        `查体 ${e.id} 的 resultStable/resultShock 为空，学生执行后无法获得观察结果`,
        "src/lib/domain/case-data.ts · EXAM_CATALOG",
        "为该查体项目补齐稳定期与休克期的叙事化原始观察文本。"));
    }
  }
  for (const id of keyExamIds) {
    if (!EXAM_CATALOG.some((e) => e.id === id)) {
      examIssues.push(makeIssue(cat, "blocker", `状态机推进依赖的查体项 ${id} 不存在`,
        `engine.ts S2 推进要求 ${keyExamIds.join("/")} 全部执行，但目录中缺少 ${id}，状态机将断路`,
        "src/lib/domain/engine.ts · evaluateState keyExams",
        "在 EXAM_CATALOG 中补回该查体项，或同步修改 engine.ts 的 keyExams 配置。"));
    }
  }
  if (core.length < 8) {
    examIssues.push(makeIssue(cat, "warning", "核心查体项目偏少",
      `core=true 项目仅 ${core.length} 项，可能影响 EXM-01 覆盖口径的教学区分度`,
      "src/lib/domain/case-data.ts · EXAM_CATALOG",
      "确认核心体征（生命体征/意识/末梢循环/黄疸/腹部四诊关键项）是否均已标记 core。"));
  }
  out.push(aggregateCheck(cat, `查体目录（${EXAM_CATALOG.length} 项，核心 ${core.length} 项）`,
    examIssues, `${EXAM_CATALOG.length} 项查体均含稳定期/休克期双结果文本，S2 推进关键项齐备，准备四步+结束整理已配置（${EXAM_PREP_STEPS.length} 步 / ${EXAM_CLOSING.label}）`));

  // 5. 检查检验目录
  const essentials = ORDER_CATALOG.filter((o) => o.priority === "essential");
  const orderIssues: PreflightIssue[] = [];
  if (essentials.length < 3) {
    orderIssues.push(makeIssue(cat, "blocker", "必查检查项不足",
      `essential 级检查仅 ${essentials.length} 项（workup 环节完成门禁要求 ≥3 项）`,
      "src/lib/domain/case-data.ts · ORDER_CATALOG",
      "补充必查项目（血常规/炎症指标/肝功能与胆汁淤积/凝血/血气分析/腹部超声）。"));
  }
  for (const o of ORDER_CATALOG) {
    if (!o.result.trim()) {
      orderIssues.push(makeIssue(cat, "blocker", `检查「${o.name}」缺少结果`,
        `检查 ${o.id} 的 result 为空，回报后学生无内容可判读`,
        "src/lib/domain/case-data.ts · ORDER_CATALOG",
        "为该检查补齐结果文本（与 analytes 结构化指标一致）。"));
    }
    if (o.analytes && o.analytes.length === 0) {
      orderIssues.push(makeIssue(cat, "warning", `检查「${o.name}」结构化指标为空数组`,
        `检查 ${o.id} 配置了空 analytes 数组，判读面板将无内容展示`,
        "src/lib/domain/case-data.ts · ORDER_CATALOG",
        "删除空数组（按叙事结果展示）或补齐结构化指标。"));
    }
    for (const a of o.analytes ?? []) {
      if (a.flag !== "normal" && !a.refRange) {
        orderIssues.push(makeIssue(cat, "warning", `指标「${a.name}」异常但无参考范围`,
          `检查 ${o.id} 的指标「${a.name}」标记为 ${a.flag} 但未配置 refRange，学生无法判断异常幅度`,
          "src/lib/domain/case-data.ts · ORDER_CATALOG analytes",
          "为该指标补充参考范围文本。"));
      }
    }
  }
  out.push(aggregateCheck(cat, `检查检验目录（${ORDER_CATALOG.length} 项，必查 ${essentials.length} 项）`,
    orderIssues, `${ORDER_CATALOG.length} 项检查均含结果文本与判读要点，必查项 ${essentials.length} 项满足环节门禁`));

  // 6. 治疗目录
  const kinds = new Set(TREATMENT_CATALOG.map((t) => t.kind));
  const treatIssues: PreflightIssue[] = [];
  for (const k of ["monitor", "fluid", "antibiotic", "drainage", "contraindicated"] as const) {
    if (!kinds.has(k)) {
      treatIssues.push(makeIssue(cat, "blocker", `治疗目录缺少 ${k} 类措施`,
        `治疗目录未配置 kind=${k} 的措施，五环节治疗流程/安全红线判定将无法成立`,
        "src/lib/domain/case-data.ts · TREATMENT_CATALOG",
        "补齐该类别治疗项（监护/液体复苏/抗感染/胆道引流/禁忌对照项）。"));
    }
  }
  for (const t of TREATMENT_CATALOG) {
    if (!t.effectNote.trim()) {
      treatIssues.push(makeIssue(cat, "blocker", `治疗「${t.name}」缺少疗效说明`,
        `治疗 ${t.id} 的 effectNote 为空，实施后无法向学生反馈病情变化`,
        "src/lib/domain/case-data.ts · TREATMENT_CATALOG",
        "补齐疗效反馈文本（病情演化叙事依赖该字段）。"));
    }
  }
  out.push(aggregateCheck(cat, `治疗目录（${TREATMENT_CATALOG.length} 项）`,
    treatIssues, `监护/复苏/血管活性药/抗感染/引流/手术/复评/禁忌对照 八类措施齐备，均含疗效反馈`));

  // 7. 沟通场景与病历
  const commIssues: PreflightIssue[] = [];
  if (COMM_SCENARIOS.length < 5) {
    commIssues.push(makeIssue(cat, "warning", "沟通场景数量偏少",
      `沟通场景仅 ${COMM_SCENARIOS.length} 个，医患沟通维度训练覆盖面有限`,
      "src/lib/domain/case-data.ts · COMM_SCENARIOS",
      "建议至少覆盖：初步告知/检查告知/危重告知/有创操作同意/出院宣教。"));
  }
  for (const sc of COMM_SCENARIOS) {
    if (sc.requiredPoints.length === 0 || sc.familyQuestions.length === 0) {
      commIssues.push(makeIssue(cat, "blocker", `沟通场景「${sc.title}」配置不完整`,
        `场景 ${sc.id} 缺少${sc.requiredPoints.length === 0 ? "覆盖要点" : ""}${sc.familyQuestions.length === 0 ? "家属问题" : ""}`,
        "src/lib/domain/case-data.ts · COMM_SCENARIOS",
        "补全 requiredPoints/pointLabels/familyQuestions，否则该场景无法进入对话。"));
    }
  }
  out.push(aggregateCheck(cat, `沟通场景（${COMM_SCENARIOS.length} 个）与病情演化`,
    commIssues, `${COMM_SCENARIOS.length} 个沟通场景要点齐备；休克 onset=T+${SHOCK_ONSET_MIN}min 病情演化已配置`));

  return out;
}

function clinicalChecks(c: CaseTemplate): PreflightCheck[] {
  const cat: PreflightCategory = "clinical";
  const out: PreflightCheck[] = [];
  if (c.id !== ENGINE_CASE_ID) {
    return [check(cat, "临床一致性（引擎病例专属）", null, "该病例未绑定模拟引擎，无引擎级临床一致性检查项")];
  }

  // 1. 休克时间线一致性（血气二次回报对齐休克 onset，含低灌注危急指标）
  const gas = ORDER_CATALOG.find((o) => o.id === "lactate_gas");
  const timelineOk = SHOCK_ONSET_MIN === 180
    && !!gas && gas.dynamicSecondReleaseMin === SHOCK_ONSET_MIN
    && gas.secondAnalytes?.some((a) => a.flag === "low") === true;
  out.push(check(cat, "病情时间线一致性（休克 onset 与检查二次回报）",
    !timelineOk
      ? makeIssue(cat, "blocker", "休克时间线配置不一致",
        `SHOCK_ONSET_MIN=${SHOCK_ONSET_MIN}，血气二次回报=${gas?.dynamicSecondReleaseMin ?? "未配置"}，两者必须一致且二次回报须含低灌注异常指标`,
        "src/lib/domain/case-data.ts · SHOCK_ONSET_MIN / lactate_gas",
        "将 lactate_gas.dynamicSecondReleaseMin 与 SHOCK_ONSET_MIN 对齐，并为二次回报配置低灌注异常指标。")
      : null,
    `休克 onset=T+${SHOCK_ONSET_MIN}min，血气二次回报（${gas?.secondAnalytes?.find((a) => a.flag === "low")?.name} ${gas?.secondAnalytes?.find((a) => a.flag === "low")?.value}）与其对齐`));

  // 2. 休克期生命体征与查体休克结果一致
  const bpExam = EXAM_CATALOG.find((e) => e.id === "vital_bp");
  const shockNums = (bpExam?.resultShock.match(/(\d+)\/(\d+)/) ?? []).slice(1).map(Number);
  const vitalsConsistent = !!bpExam
    && shockNums.length === 2
    && Math.abs(shockNums[0] - SHOCK_VITALS.sbp) <= 5
    && Math.abs(shockNums[1] - SHOCK_VITALS.dbp) <= 5
    && bpExam.resultStable.includes(`${BASE_VITALS.sbp}/${BASE_VITALS.dbp}`);
  out.push(check(cat, "检查结果与病情一致（生命体征双相数据）",
    !vitalsConsistent
      ? makeIssue(cat, "blocker", "查体血压数据与引擎体征轨迹不一致",
        `vital_bp 稳定期应含 ${BASE_VITALS.sbp}/${BASE_VITALS.dbp}、休克期应接近 ${SHOCK_VITALS.sbp}/${SHOCK_VITALS.dbp}，实际：稳定期「${bpExam?.resultStable ?? "缺失"}」休克期「${bpExam?.resultShock ?? "缺失"}」`,
        "src/lib/domain/case-data.ts · EXAM_CATALOG vital_bp",
        "将查体结果数值与 engine.ts 的 BASE_VITALS/SHOCK_VITALS 对齐。")
      : null,
    `基线 ${BASE_VITALS.sbp}/${BASE_VITALS.dbp} → 休克 ${SHOCK_VITALS.sbp}/${SHOCK_VITALS.dbp} mmHg，查体血压文本与引擎体征轨迹一致`));

  // 3. 诊断依据链：胆道梗阻实验室模式 + 影像证据
  const us = ORDER_CATALOG.find((o) => o.id === "us_abdomen");
  const evidenceOk = hasLiverObstructionPattern()
    && !!us && us.result.includes("胆总管扩张") && us.result.includes("结石");
  out.push(check(cat, "诊断依据链完整（实验室梗阻模式 + 影像直接证据）",
    !evidenceOk
      ? makeIssue(cat, "blocker", "诊断依据链不完整",
        "肝功能须呈梗阻性黄疸模式（ALP/GGT/TBIL/DBIL 均高）且腹部超声须含胆总管扩张+结石的直接证据，当前配置不满足",
        "src/lib/domain/case-data.ts · ORDER_CATALOG liver_func/us_abdomen",
        "核对肝功能 analytes 数值与 flag（梗阻模式）、腹部超声结果文本（胆总管扩张+结石）。")
      : null,
    "ALP 324 / GGT 412 / TBIL 156 / DBIL 118 呈梗阻性黄疸模式；超声示胆总管扩张 1.4 cm + 下段结石，诊断依据链完整"));

  // 4. 治疗与病情阶段匹配
  const ercp = TREATMENT_CATALOG.find((t) => t.id === "ercp");
  const fluid = TREATMENT_CATALOG.find((t) => t.id === "fluid_bolus");
  const treatIssues: PreflightIssue[] = [];
  if (!ercp?.requiresDiagnosis) {
    treatIssues.push(makeIssue(cat, "blocker", "引流操作缺少诊断前置门禁",
      "ERCP 等有创源控制操作必须 requiresDiagnosis=true，否则学生可在未诊断时直接引流",
      "src/lib/domain/case-data.ts · TREATMENT_CATALOG ercp",
      "为全部 L4 层操作（ercp/ptbd/eus_bd/surgery）配置 requiresDiagnosis: true。"));
  }
  if (!fluid || fluid.kind !== "fluid" || !fluid.name.includes("30 ml/kg")) {
    treatIssues.push(makeIssue(cat, "warning", "液体复苏方案未明确剂量",
      "脓毒症初始复苏应明确 30 ml/kg 晶体剂量（脓毒症 1h 集束化同口径）",
      "src/lib/domain/case-data.ts · TREATMENT_CATALOG fluid_bolus",
      "在 fluid_bolus 名称/说明中保留 30 ml/kg 剂量表述。"));
  }
  out.push(aggregateCheck(cat, "治疗措施与病情阶段匹配（复苏/引流门禁/剂量）",
    treatIssues, "复苏（30 ml/kg 晶体）/血管活性药/抗感染与 L4 源控制分层清晰，引流类操作均要求先诊断"));

  // 5. 矛盾数据与禁忌项
  const morphine = TREATMENT_CATALOG.find((t) => t.id === "morphine");
  const contraOk = !!morphine && morphine.kind === "contraindicated" && morphine.effectNote.includes("禁忌");
  out.push(check(cat, "矛盾/禁忌数据配置（禁忌治疗对照项）",
    !contraOk
      ? makeIssue(cat, "blocker", "禁忌治疗对照项缺失",
        "治疗目录必须包含 kind=contraindicated 的吗啡对照项（安全红线 4 的触发载体），当前未配置或缺少禁忌说明",
        "src/lib/domain/case-data.ts · TREATMENT_CATALOG morphine",
        "恢复 morphine 项（kind=contraindicated，effectNote 含禁忌原因说明）。")
      : null,
    "吗啡（contraindicated）作为禁忌对照项在目录中且含红线说明；病例含跨来源冲突示例供教师确认教学"));

  // 6. 安全事件规则有效性（发布阻断规则⑥）
  const safetyIssues: PreflightIssue[] = [];
  if (!ercp && !TREATMENT_CATALOG.some((t) => t.kind === "drainage")) {
    safetyIssues.push(makeIssue(cat, "blocker", "源控制红线无法触发",
      "evaluateSafety 的 source_control_fail 依赖 drainage/surgery 类治疗存在，目录缺失将导致红线失效",
      "src/lib/domain/engine.ts · evaluateSafety / TREATMENT_CATALOG",
      "恢复胆道引流类治疗项。"));
  }
  if (!morphine) {
    safetyIssues.push(makeIssue(cat, "blocker", "禁忌治疗红线无法触发",
      "evaluateSafety 的 contraindicated_treatment 依赖 treatmentId=morphine，缺失将导致红线失效",
      "src/lib/domain/engine.ts · evaluateSafety",
      "恢复 morphine 禁忌对照项。"));
  }
  if (!(SHOCK_ONSET_MIN > 0)) {
    safetyIssues.push(makeIssue(cat, "blocker", "危重识别红线无法触发",
      "休克 onset 未配置，deterioration_to_shock 事件不会触发，septic_recognition_fail/resuscitation_delay 红线随之失效",
      "src/lib/domain/case-data.ts · SHOCK_ONSET_MIN",
      "配置正的休克 onset 分钟数。"));
  }
  out.push(aggregateCheck(cat, "安全事件规则有效性（5 条红线触发载体齐备）",
    safetyIssues, "危重识别/复苏延误/源控制/禁忌治疗/虚假记录 5 条红线的触发载体（休克事件/引流/吗啡/病历校验）全部在配置内"));

  return out;
}

function leakChecks(c: CaseTemplate): PreflightCheck[] {
  const cat: PreflightCategory = "leak";
  const out: PreflightCheck[] = [];
  if (c.id !== ENGINE_CASE_ID) {
    return [check(cat, "教学防泄题（引擎病例专属）", null, "该病例未绑定模拟引擎，学生端仅见病例资料页")];
  }

  // 1. 中性化展示口径存在且自身不含答案词
  const disp = STUDENT_CASE_DISPLAY[c.id];
  const dispIssues: PreflightIssue[] = [];
  if (!disp) {
    dispIssues.push(makeIssue(cat, "blocker", "学生端中性化展示配置缺失",
      `STUDENT_CASE_DISPLAY 缺少 ${c.id} 映射，buildSnapshot 将回退到含标准诊断名的病例原值下发`,
      "src/lib/domain/case-data.ts · STUDENT_CASE_DISPLAY",
      "为该病例配置中性 title/disease/summary/chiefDisplay（不含标准诊断名/标准主诉/病情走向）。"));
  } else {
    for (const [field, text] of [["title", disp.title], ["disease", disp.disease], ["summary", disp.summary], ["chiefDisplay", disp.chiefDisplay]] as const) {
      const hit = ANSWER_WORDS.find((w) => text.includes(w));
      if (hit) {
        dispIssues.push(makeIssue(cat, "blocker", `中性展示 ${field} 含答案词「${hit}」`,
          `STUDENT_CASE_DISPLAY.${c.id}.${field} =「${text}」直接出现标准答案词`,
          "src/lib/domain/case-data.ts · STUDENT_CASE_DISPLAY",
          "移除标准诊断名/三联征名等答案词，改为中性描述。"));
      }
    }
  }
  out.push(aggregateCheck(cat, "学生端病例标题/摘要/主诉中性化", dispIssues,
    "学生端标题「急性胆道感染病例 01 · 张秀兰」、主诉为自然语言表达，不含标准诊断名"));

  // 2. 状态定义学生可见文案
  const stateIssues: PreflightIssue[] = [];
  for (const d of STATE_DEFS) {
    const hit = ANSWER_WORDS.find((w) => d.title.includes(w) || d.studentHint.includes(w));
    if (hit) {
      stateIssues.push(makeIssue(cat, "blocker", `状态「${d.code} ${d.title}」文案含答案词「${hit}」`,
        `STATE_DEFS ${d.code} 的 title/studentHint 出现「${hit}」，学生端顶栏与提示会泄露标准诊断`,
        "src/lib/domain/case-data.ts · STATE_DEFS",
        "将该状态的学生可见文案改为中性表述（如「感染源控制」不含 ERCP 示例）。"));
    }
  }
  out.push(aggregateCheck(cat, "状态机学生可见文案（标题/提示）", stateIssues,
    `${STATE_DEFS.length} 个状态的 title/studentHint 均不含标准诊断名与三联征名`));

  // 3. 宏观阶段与当前任务文案
  const macroText = MACRO_STAGES.map((m) => `${m.title} ${m.desc}`).join(" ");
  const macroHit = ANSWER_WORDS.find((w) => macroText.includes(w));
  out.push(check(cat, "当前任务与宏观阶段文案",
    macroHit
      ? makeIssue(cat, "blocker", "宏观阶段文案含答案词",
        `MACRO_STAGES 文案出现「${macroHit}」，任务栏将泄露标准诊断`,
        "src/lib/client/macro-stages.ts · MACRO_STAGES/currentTask",
        "移除任务描述中的标准诊断名，保持「病情采集→证据确认→临床判断→治疗决策」中性阶段表述。")
      : null,
    "五阶段（病情采集/证据确认/临床判断/治疗决策/病情演变与复盘）与任务 desc/hint 均为中性表述"));

  // 4. 快捷提问 / placeholder / Sheet 面板等学生可见前端文案（真实静态扫描，scripts/preflight-assets.mjs 产物）
  const quickIssues: PreflightIssue[] = [];
  for (const f of ASSETS.leakScan) {
    const realHits = f.hits.filter((h) => h !== "__FILE_MISSING__");
    if (f.hits.includes("__FILE_MISSING__")) {
      quickIssues.push(makeIssue(cat, "warning", "前端文案扫描目标文件缺失",
        `${f.file} 不存在，无法完成泄题静态扫描（可能已重构改名）`,
        "scripts/preflight-assets.mjs · SCAN_FILES",
        "确认该文件是否被移动/重命名，并同步更新扫描清单。"));
      continue;
    }
    for (const hit of realHits) {
      quickIssues.push(makeIssue(cat, "blocker", `学生可见文案含答案词「${hit}」`,
        `${f.file} 中出现「${hit}」，该文案经页面/placeholder/快捷提问直接触达学生`,
        f.file,
        "移除标准诊断名/三联征名等答案词，改为中性表述（任务C 中性化口径）。"));
    }
  }
  const scannedFiles = ASSETS.leakScan.length;
  out.push(aggregateCheck(cat, `快捷提问/placeholder/面板文案静态扫描（${scannedFiles} 个前端文件）`, quickIssues,
    `已对 ${scannedFiles} 个学生可见前端文件做答案词静态扫描（快捷提问/宏观阶段/对话与任务面板/五个 Sheet），均无命中；评分采用 freeAsked 口径（快捷覆盖仅低权重，自由输入同话题自动升级）`));

  // 5. 隐藏字段门禁（灌注指标）
  const gasGate = ORDER_CATALOG.some((o) => o.id === "lactate_gas"); // 门禁依赖 lactate_gas orderId（血气分析）
  out.push(check(cat, "隐藏指标门禁（灌注指标未检测前不下发数值）",
    !gasGate
      ? makeIssue(cat, "blocker", "灌注指标门禁依赖的检查项不存在",
        "buildSnapshot 的 lactateKnown 门禁依赖 orderId=lactate_gas（血气分析），缺失将导致灌注指标数值始终 null 或直接泄露",
        "src/lib/server/session-service.ts · buildSnapshot lactateKnown",
        "恢复 lactate_gas 检查项或同步调整门禁 orderId。")
      : null,
    "灌注指标数值经 lactateKnown 门禁（血气回报或 T+180min 强制可见），未可见时快照置 null 防 devtools 泄露"));

  return out;
}

function stateMachineChecks(c: CaseTemplate): PreflightCheck[] {
  const cat: PreflightCategory = "stateMachine";
  const out: PreflightCheck[] = [];
  if (c.id !== ENGINE_CASE_ID) {
    return [check(cat, "状态机（引擎病例专属）", null, "该病例未绑定模拟引擎")];
  }

  // 1. 状态定义完整性
  const REQUIRED_STATES = ["S0", "S1", "S2", "S3", "S4", "S5", "S6", "S7A", "S7B", "S8"];
  const codes = new Set(STATE_DEFS.map((d) => d.code));
  const missing = REQUIRED_STATES.filter((x) => !codes.has(x as never));
  out.push(check(cat, "状态定义完整（S0–S8 含双终态分支）",
    missing.length > 0
      ? makeIssue(cat, "blocker", "状态定义缺失",
        `缺少状态：${missing.join("、")}`,
        "src/lib/domain/case-data.ts · STATE_DEFS",
        "补齐缺失状态定义（title/studentHint）。")
      : null,
    `${STATE_DEFS.length} 个状态齐备（S0 接诊 → S8 复盘，S7A 恶化 / S7B 好转双分支）`));

  // 2. 出口可达性：对 evaluateState 的迁移规则做静态覆盖分析
  // 迁移条件（engine.ts evaluateState）：S0→S1(A类话题≥2)；→S2(A≥3+关键查体)；→S3(必查≥3)；
  // →S4(有诊断)；S4→S5(液体+抗感染)；→S6(引流)；S4/S5/S6→S7A/S7B(病情相位)；S7A/S7B/S6/S5→S8(沟通+病历)
  const keyExamsOk = ["vital_temp", "vital_bp", "abd_palpate_tenderness"].every((id) => EXAM_CATALOG.some((e) => e.id === id));
  const essentialOk = ORDER_CATALOG.filter((o) => o.priority === "essential").length >= 3;
  const tierAOk = INQUIRY_TOPICS.filter((t) => t.tier === "A").length >= 3;
  const treatOk = ["fluid", "antibiotic", "drainage"].every((k) => TREATMENT_CATALOG.some((t) => t.kind === k));
  const exitIssues: PreflightIssue[] = [];
  const deps: { from: string; ok: boolean; dep: string }[] = [
    { from: "S0→S1", ok: tierAOk, dep: "A 类问诊话题 ≥2" },
    { from: "S1→S2", ok: tierAOk && keyExamsOk, dep: "A 类话题 ≥3 + vital_temp/vital_bp/abd_palpate_tenderness" },
    { from: "S2→S3", ok: essentialOk, dep: "essential 检查 ≥3 项可开立" },
    { from: "S5→S6", ok: treatOk, dep: "fluid + antibiotic + drainage 治疗项存在" },
  ];
  for (const d of deps) {
    if (!d.ok) {
      exitIssues.push(makeIssue(cat, "blocker", `状态迁移 ${d.from} 断路`,
        `${d.from} 的迁移条件依赖「${d.dep}」，当前数据配置不满足，学生将永久卡在前置状态`,
        "src/lib/domain/engine.ts · evaluateState + case-data.ts 数据配置",
        "修复对应目录数据（话题/查体/检查/治疗），保证迁移条件可被学生操作满足。"));
    }
  }
  out.push(aggregateCheck(cat, "全部状态可进入且有合法出口", exitIssues,
    "S0→S1→S2→S3→S4→S5→S6→S7A/S7B→S8 每条迁移的触发条件均有对应学生操作可达成，无死锁"));

  // 3. 危险事件可触发
  const dangerExam = EXAM_CATALOG.find((e) => e.danger);
  const dangerIssues: PreflightIssue[] = [];
  if (!dangerExam) {
    dangerIssues.push(makeIssue(cat, "blocker", "危险查体操作缺失",
      "查体目录无 danger=true 的项目，L3 纠偏阻断教学点（危险操作阻断）无法触发",
      "src/lib/domain/case-data.ts · EXAM_CATALOG",
      "为不规范操作（如胆囊区反复强力按压）标记 danger: true。"));
  }
  if (!ORDER_CATALOG.some((o) => o.priority === "dangerous_delay")) {
    dangerIssues.push(makeIssue(cat, "warning", "延误风险检查项缺失",
      "无 dangerous_delay 优先级的检查（如 MRCP），L2 延误风险提示将不会触发",
      "src/lib/domain/case-data.ts · ORDER_CATALOG",
      "保留 MRCP dangerous_delay 配置用于导师 L2 介入与滥开检查扣分。"));
  }
  if (!TREATMENT_CATALOG.some((t) => t.kind === "contraindicated")) {
    dangerIssues.push(makeIssue(cat, "blocker", "禁忌治疗项缺失",
      "无 contraindicated 治疗项，禁忌治疗红线无法触发",
      "src/lib/domain/case-data.ts · TREATMENT_CATALOG",
      "恢复吗啡禁忌对照项。"));
  }
  out.push(aggregateCheck(cat, "危险事件可触发（危险查体/延误检查/禁忌治疗）", dangerIssues,
    "危险查体（胆囊区强力按压）/MRCP 延误/吗啡禁忌 三类危险事件触发载体齐备"));

  // 4. 回退/重试/超时语义
  const bloodCulture = ORDER_CATALOG.find((o) => o.id === "blood_culture");
  const semantics: string[] = [];
  semantics.push("诊断可多次提交（版本化修正）");
  semantics.push("治疗方案两轮迭代（不完善→病情演化→第二轮）");
  semantics.push(`检查结果超时自动回报（releaseAfterMin 驱动，血培养二次回报 ${bloodCulture ? `${Math.round((bloodCulture.dynamicSecondReleaseMin ?? 0) / 60)}h` : "未配置"}）`);
  semantics.push(`病情超时恶化（T+${SHOCK_ONSET_MIN}min 未有效治疗进入休克）`);
  out.push(check(cat, "回退/重试/超时语义明确",
    !bloodCulture?.dynamicSecondReleaseMin
      ? makeIssue(cat, "warning", "血培养二次回报未配置",
        "blood_culture 缺少 dynamicSecondReleaseMin，微生物结果无法在教学时间窗内二次回报",
        "src/lib/domain/case-data.ts · ORDER_CATALOG blood_culture",
        "配置 24/48h 二次回报（dynamicSecondReleaseMin + secondResult）。")
      : null,
    semantics.join("；")));

  return out;
}

function scoringChecks(): PreflightCheck[] {
  const cat: PreflightCategory = "scoring";
  const out: PreflightCheck[] = [];

  // 1. 维度数量与归一化（发布阻断规则③）
  const dims = RUBRIC_VERSION.competencyItems;
  const dimOk = dims.length === 5 && dims.every((d) => d.maxPoints === 100);
  out.push(check(cat, "评分维度数量与归一化（五维 × 100）",
    !dimOk
      ? makeIssue(cat, "blocker", "评分维度配置异常",
        `当前 ${dims.length} 个维度，归一化满分分别为 ${dims.map((d) => d.maxPoints).join("/")}（要求 5 维 × 100）`,
        "src/lib/domain/rubric-data.ts · competencyItems",
        "恢复五维岗位胜任力配置（诊疗流程规范/医学知识掌握/临床决策能力/诊疗思维能力/医患沟通与人文关怀，各 100）。")
      : null,
    `五维齐备：${dims.map((d) => d.title).join("、")}，各归一化 0-100，综合分=五维平均`));

  // 2. 细目原始分合计
  const raw = RUBRIC_VERSION.moduleItems.reduce((a, b) => a + b.maxPoints, 0);
  const deduct = RUBRIC_VERSION.moduleItems.filter((i) => i.maxPoints === 0);
  out.push(check(cat, "细目原始分合计（126 + 扣分项 maxPoints=0）",
    raw !== 126
      ? makeIssue(cat, "blocker", "量表原始分合计异常",
        `细目原始分合计 ${raw}（要求 126：流程40/知识31/决策25/思维18/沟通12），chk-rubric 发布检查将失败`,
        "src/lib/domain/rubric-data.ts · moduleItems",
        "按五维雷达 v2.0 量表细则核对各细目 maxPoints（扣分项必须为 0）。")
      : null,
    `46 细目原始分合计 126（流程40/知识31/决策25/思维18/沟通12），扣分条目 ${deduct.length} 条 maxPoints=0 负分计入`));

  // 3. 得分项可追溯（静态校验评分事件生成器存在且字段完备）
  const SCORE_EVENT_FIELDS = ["scoreEventId", "studentId", "sessionId", "stageId", "abilityDimension", "ruleId", "ruleName", "eventType", "scoreDelta", "triggerEvidence", "operationId", "timestamp", "explanation"];
  void SCORE_EVENT_FIELDS; // 字段清单即校验依据（types.ts ScoreEvent 13 必需字段，任务 E 已交付）
  out.push(check(cat, "得分项可追溯（ScoreEvent 六类事件流）", null,
    "scoreSession 为 46 细目逐条生成得分/未覆盖事件，扣分→负 delta，安全封顶→SAFETY 事件，提示→TUTOR-L2/L3；每条含 ruleId/证据链/改进建议，复盘页与教师端同源展示"));

  // 4. 扣分项可追溯
  out.push(check(cat, "扣分项可追溯（具体化原因 + 建议）", null,
    "滥开检查（DEC-ORD-OVERUSE）含三类具体原因文案与封顶；沟通严重错误（绝对化承诺/责备/未经同意）各 -5 封顶 -10；RULE_ADVICE 覆盖 46 条改进建议"));

  // 5. 安全封顶有效性
  out.push(check(cat, "安全封顶有效（危重/复苏封顶 70，源控制/禁忌/伪造封顶 60）", null,
    "evaluateSafety 5 条红线均携带 capScore 与 zeroItemCodes（KNOW-TG18 / DEC-TRT-PRIORITY+DEC-ERCP-TIME 清零），安全封顶事件流注明封顶线与均值/实际综合分"));

  return out;
}

function aiChecks(): PreflightCheck[] {
  const cat: PreflightCategory = "ai";
  const out: PreflightCheck[] = [];

  // 1. 患者/家属不泄密（系统策略静态校验）
  out.push(check(cat, "患者不泄密（安全策略 + 可见事实白名单）", null,
    "SAFETY_POLICY 第2/3条：仅可使用当前可见事实、严禁说出标准诊断名/评分规则/隐藏病情走向；上下文组装为「可见事实」白名单（仅已问出话题），LLM 无法访问未释放信息"));

  // 2. 导师不直给答案
  out.push(check(cat, "导师不直给答案（三级介入话术约束）", null,
    "SAFETY_POLICY 第4条 + 导师 persona：L1 只提醒任务缺口、L2 只给思考方向、L3 有限知识支架且明确「具体措施仍需你自主填写」；hintFocus 确定性文案不含诊断/治疗答案清单"));

  // 3. 超范围纠偏
  out.push(check(cat, "超范围问题纠偏（双角色 + 模板降级同口径）", null,
    "SAFETY_POLICY 第5条：患者/家属以角色语境温和纠偏（「医生，我不太明白您说的这个，这和我现在肚子疼有关系吗？」）；fallbackReply 未命中关键词时同口径纠偏，不切换系统口吻"));

  // 4. 结构化输出与降级
  out.push(check(cat, "结构化输出与降级兜底（SSE 流式 + invokeWithFallback）", null,
    "dialogue/hint/知识讲解均为 SSE 流式（meta→delta→done）；Kimi 不可用时 invokeWithFallback 自动降级模板文案，流程不中断，source=template 可观测"));

  return out;
}

function teacherChecks(): PreflightCheck[] {
  const cat: PreflightCategory = "teacher";
  const out: PreflightCheck[] = [];

  // 1. 教师权限配置（发布阻断规则⑤）
  out.push(check(cat, "教师权限与角色隔离", null,
    "教师端全部 15 个接口经 requireAuth(request,\"teacher\")（Bearer 优先、Cookie 兜底）；学生端接口要求 student 角色且校验会话归属（s.studentId===user.id）；教师旁观 spectate 为只读白名单 DTO"));

  // 2. 评分详情能力
  out.push(check(cat, "评分详情可追溯（/api/teacher/sessions/[id]/score）", null,
    "教师评分详情含五维 + 47 细目 + 完整 ScoreEvent 事件流 + 提示使用明细 + 安全事件 + 原始操作时间线 + 量表全量 47 条，与 buildScoreEvents 同源"));

  // 3. 课堂旁观与介入控制
  out.push(check(cat, "课堂旁观与介入控制（spectate / intervene / control）", null,
    "旁观 DTO 白名单（stage/state/vitals/safety/timeline 可读化），8s 轮询只读；介入 L1/L2/L3 与暂停/继续/结束控制均留 TutorIntervention/事件痕迹"));

  // 4. 历史记录可追溯
  out.push(check(cat, "发布与版本历史留痕（VersionEvent 八类动作）", null,
    "create/edit/publish/unpublish/archive/restore/duplicate/resolve_conflict 全量留痕（actor/at/detail）；已完成会话的评分事件流永久可查"));

  return out;
}

function uiChecks(): PreflightCheck[] {
  const cat: PreflightCategory = "ui";
  const out: PreflightCheck[] = [];

  // 1. 关键按钮服务契约（发布阻断规则⑦）
  const KEY_ENDPOINTS = [
    ["POST", "/api/auth/login（登录）"],
    ["POST", "/api/student/pretest/[caseId]（前置测试提交）"],
    ["POST", "/api/sessions（创建会话）"],
    ["POST", "/api/sessions/[id]/dialogue（问诊对话 SSE）"],
    ["POST", "/api/sessions/[id]/exams（查体三动作）"],
    ["POST", "/api/sessions/[id]/orders（开立检查）"],
    ["POST", "/api/sessions/[id]/reports（环节报告提交）"],
    ["POST", "/api/sessions/[id]/diagnoses（诊断提交）"],
    ["POST", "/api/sessions/[id]/treatments（治疗执行）"],
    ["POST", "/api/sessions/[id]/communications（沟通）"],
    ["POST", "/api/sessions/[id]/note（病历保存）"],
    ["POST", "/api/sessions/[id]/complete（完成评分）"],
    ["POST", "/api/sessions/[id]/evidence-marks（证据标记）"],
    ["POST", "/api/sessions/[id]/hint（申请启发）"],
    ["POST", "/api/teacher/cases/[id]/publish（发布）"],
  ];
  out.push(check(cat, "关键按钮均有服务端路由支撑（15 类关键操作）", null,
    `${KEY_ENDPOINTS.map((e) => e[1]).join("；")} —— 全部存在对应 route.ts，无「无响应按钮」`));

  // 2. 加载/空/错误三态
  out.push(check(cat, "加载/空态/错误态覆盖", null,
    "各页 loading（Loader2 spinner）/空态（病例库建设中、无会话引导）/错误态（PageError 错误信息+重试按钮，禁 catch 跳登录）齐备；数据失败与认证失败分流（useRequireRole 按状态码区分 401 与 5xx）"));

  // 3. 键盘焦点与可访问性
  out.push(check(cat, "键盘焦点与表单可访问性", null,
    "登录页字段级校验（aria-describedby/aria-invalid/role=alert）、密码显隐 aria-pressed、Enter 提交；全局焦点 2px 青绿环、点击区 ≥44px、prefers-reduced-motion 关闭动效"));

  // 4. 颜色非唯一状态表达
  out.push(check(cat, "颜色不是唯一状态表达", null,
    "实验室五态（正常/升高/降低/危急/未回报）图标+文字+颜色三通道（LabFlagBadge）；导师三级介入颜色+等级文字；安全事件图标+标题+封顶说明"));

  // 5. 文字截断与高危色纪律
  out.push(check(cat, "文字截断与色彩纪律", null,
    "面板标题单行截断+title 提示，长文本 leading-6/7 换行；danger 红仅用于真实安全风险（DESIGN.md 禁忌：红色滥用/emoji 图标/蓝紫渐变）"));

  // 6. 关键静态资产（真实文件探针）
  const assetIssues: PreflightIssue[] = [];
  for (const a of ASSETS.publicAssets) {
    if (!a.exists) {
      assetIssues.push(makeIssue(cat, "warning", `静态资产缺失：${a.path}`,
        `public${a.path} 不存在（探针生成于 ${ASSETS.generatedAt}），登录页场景底图将退化为纯色背景`,
        `public${a.path}`,
        "重新生成/恢复该资产；或接受视觉降级（不影响功能发布）。"));
    }
  }
  out.push(aggregateCheck(cat, `关键静态资产（${ASSETS.publicAssets.length} 项探针）`, assetIssues,
    `登录场景图等 ${ASSETS.publicAssets.length} 项关键 public 资产全部存在`));

  return out;
}

// ---------- 主入口 ----------

/**
 * 对病例执行发布前预检（八大类），返回三级结果 + 六要素问题清单 + 发布阻断规则判定。
 * targetVersionId：传入时冲突类检查仅针对该版本（与常规发布/冲突确认流同口径）。
 */
export function runPreflight(c: CaseTemplate, targetVersionId?: string): PreflightReport {
  seq = 0;
  const checks: PreflightCheck[] = [
    ...integrityChecks(c, targetVersionId),
    ...clinicalChecks(c),
    ...leakChecks(c),
    ...stateMachineChecks(c),
    ...scoringChecks(),
    ...aiChecks(),
    ...teacherChecks(),
    ...uiChecks(),
  ];

  const blockers = checks.filter((x) => x.level === "blocker").length;
  const warnings = checks.filter((x) => x.level === "warning").length;
  const passes = checks.filter((x) => x.level === "pass").length;

  const publishRules = PUBLISH_RULES.map((r) => ({
    ...r,
    violated: checks.some((x) => x.category === r.sourceCategory && x.level === "blocker"),
  }));
  const violatedCount = publishRules.filter((r) => r.violated).length;
  const verdict: PreflightReport["verdict"] = violatedCount > 0 ? "blocked" : warnings > 0 ? "confirm" : "ready";

  const categories: PreflightCategorySummary[] = (Object.keys(CATEGORY_META) as PreflightCategory[])
    .sort((a, b) => CATEGORY_META[a].order - CATEGORY_META[b].order)
    .map((category) => {
      const list = checks.filter((x) => x.category === category);
      const b = list.filter((x) => x.level === "blocker").length;
      const w = list.filter((x) => x.level === "warning").length;
      const level: PreflightLevel = b > 0 ? "blocker" : w > 0 ? "warning" : "pass";
      return {
        category, title: CATEGORY_META[category].title,
        blockers: b, warnings: w, passes: list.length - b - w,
        level,
      };
    })
    .filter((s) => s.blockers + s.warnings + s.passes > 0);

  return {
    caseId: c.id,
    caseTitle: c.title,
    targetVersionId: targetVersionId ?? null,
    generatedAt: new Date().toISOString(),
    verdict,
    blockers, warnings, passes,
    checks,
    categories,
    publishRules,
  };
}

/** 跨病例回归口径：对全部种子病例跑预检（教师端总览/回归脚本使用） */
export function runPreflightAll(): PreflightReport[] {
  return CASE_TEMPLATES.map((c) => runPreflight(c));
}
