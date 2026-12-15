// ============================================================
// 全站统一状态模型（唯一权威，顶部导航/底部工具/按钮/教师监控同源）
// 依据产品规范：
//  1. 教学模块 TeachingModule（六模块）
//  2. 病情状态 S0-S8/S7A/S7B（只表达病例演化，不作页面流程导航）
//  3. 会话状态 SessionStatus
//  4. 模块状态 ModuleStatus
//  5. 病例版本状态 CaseVersionStatus
// 本文件同时提供 Adapter：把领域层 StageCode / Session.status /
// CaseVersion.status 映射到统一模型，不改动后端业务语义。
// ============================================================
import type { StageCode } from "./types";
import type { Snapshot } from "./types";
import type { StageReportType } from "../domain/types";

// ---------- 1. 教学模块 ----------
export type TeachingModule =
  | "QUESTIONING"
  | "PHYSICAL_EXAM"
  | "AUXILIARY_TESTS"
  | "DIAGNOSIS"
  | "TREATMENT"
  | "COMMUNICATION";

export const TEACHING_MODULES: TeachingModule[] = [
  "QUESTIONING",
  "PHYSICAL_EXAM",
  "AUXILIARY_TESTS",
  "DIAGNOSIS",
  "TREATMENT",
  "COMMUNICATION",
];

export const MODULE_META: Record<TeachingModule, { label: string; short: string }> = {
  QUESTIONING: { label: "问诊", short: "问诊" },
  PHYSICAL_EXAM: { label: "查体", short: "查体" },
  AUXILIARY_TESTS: { label: "辅助检查", short: "检查" },
  DIAGNOSIS: { label: "诊断", short: "诊断" },
  TREATMENT: { label: "治疗", short: "治疗" },
  COMMUNICATION: { label: "病情告知", short: "告知" },
};

// ---------- 2. 会话状态 ----------
export type SessionStatus = "NOT_STARTED" | "IN_PROGRESS" | "PAUSED" | "COMPLETED" | "ABORTED";

export const SESSION_STATUS_META: Record<SessionStatus, { label: string; tone: "muted" | "teal" | "amber" | "success" | "danger" }> = {
  NOT_STARTED: { label: "未开始", tone: "muted" },
  IN_PROGRESS: { label: "进行中", tone: "teal" },
  PAUSED: { label: "已暂停", tone: "amber" },
  COMPLETED: { label: "已完成", tone: "success" },
  ABORTED: { label: "已中止", tone: "danger" },
};

// ---------- 3. 模块状态 ----------
export type ModuleStatus =
  | "LOCKED"
  | "AVAILABLE"
  | "ACTIVE"
  | "SUBMITTABLE"
  | "COMPLETED"
  | "REWORK";

export const MODULE_STATUS_META: Record<ModuleStatus, { label: string; hint: string }> = {
  LOCKED: { label: "未开放", hint: "完成前置环节后开放" },
  AVAILABLE: { label: "可进入", hint: "已进入本模块" },
  ACTIVE: { label: "进行中", hint: "正在本模块采集信息" },
  SUBMITTABLE: { label: "可提交", hint: "已满足提交条件" },
  COMPLETED: { label: "已完成", hint: "报告已提交" },
  REWORK: { label: "需返工", hint: "方案不完善，需修订后重新提交" },
};

// ---------- 4. 病例版本状态 ----------
export type CaseVersionStatus =
  | "DRAFT"
  | "CHECK_FAILED"
  | "READY_TO_PUBLISH"
  | "PUBLISHED"
  | "ARCHIVED";

export const VERSION_STATUS_META: Record<CaseVersionStatus, { label: string; tone: "muted" | "amber" | "teal" | "success" | "danger" }> = {
  DRAFT: { label: "草稿", tone: "muted" },
  CHECK_FAILED: { label: "发布检查未通过", tone: "danger" },
  READY_TO_PUBLISH: { label: "待发布", tone: "teal" },
  PUBLISHED: { label: "已发布", tone: "success" },
  ARCHIVED: { label: "已归档", tone: "muted" },
};

// ============================================================
// Adapter：领域模型 → 统一状态模型
// ============================================================

/** 当前环节(StageCode)对应的教学模块；done 表示五环节全部走完 */
export function stageToModule(stage: StageCode): TeachingModule | null {
  switch (stage) {
    case "inquiry": return "QUESTIONING";
    case "exam": return "PHYSICAL_EXAM";
    case "workup": return "AUXILIARY_TESTS";
    case "diagnosis": return "DIAGNOSIS";
    case "treatment": return "TREATMENT";
    case "done": return null;
  }
}

const STAGE_ORDER: StageCode[] = ["inquiry", "exam", "workup", "diagnosis", "treatment", "done"];
function rank(stage: StageCode): number {
  return STAGE_ORDER.indexOf(stage);
}

/** 模块对应的环节门槛（COMMUNICATION 横贯全程，无门槛） */
function moduleStageGate(m: TeachingModule): StageCode | null {
  switch (m) {
    case "QUESTIONING": return "inquiry";
    case "PHYSICAL_EXAM": return "exam";
    case "AUXILIARY_TESTS": return "workup";
    case "DIAGNOSIS": return "diagnosis";
    case "TREATMENT": return "treatment";
    case "COMMUNICATION": return null;
  }
}

/** 模块完成标记对应的报告类型（COMMUNICATION 以告知记录为准） */
function moduleReportType(m: TeachingModule): StageReportType | null {
  switch (m) {
    case "QUESTIONING": return "inquiry_report";
    case "PHYSICAL_EXAM": return "prelim_diagnosis";
    case "AUXILIARY_TESTS": return null; // workup 以环节推进为准
    case "DIAGNOSIS": return "confirmed_diagnosis";
    case "TREATMENT": return "treatment_plan";
    case "COMMUNICATION": return null;
  }
}

/** 模块在当前环节是否已有"可提交"的实质工作量 */
function moduleHasSubstance(m: TeachingModule, snap: Snapshot): boolean {
  switch (m) {
    case "QUESTIONING": return snap.askedTopics.length > 0;
    case "PHYSICAL_EXAM": return snap.exams.some((e) => e.performed);
    case "AUXILIARY_TESTS": return snap.orders.length > 0;
    case "DIAGNOSIS": return snap.diagnoses.length > 0 || true; // 诊断报告可直接书写提交
    case "TREATMENT": return snap.treatments.length > 0;
    case "COMMUNICATION": return snap.communications.length > 0;
  }
}

/** 由 Snapshot 推导任一教学模块的统一模块状态（顶部/底部/教师监控同一状态源） */
export function moduleStatusOf(m: TeachingModule, snap: Snapshot): ModuleStatus {
  // 病情告知：横贯全程，不作环节门禁
  if (m === "COMMUNICATION") {
    return snap.communications.length > 0 ? "COMPLETED" : "AVAILABLE";
  }

  const gate = moduleStageGate(m);
  if (!gate) return "AVAILABLE";
  const r = rank(snap.stage);
  const g = rank(gate);
  if (r < g) return "LOCKED";

  const reportType = moduleReportType(m);
  if (reportType) {
    const submitted = snap.reports.filter((rp) => rp.type === reportType);
    if (submitted.length > 0) {
      // 治疗方案：第一轮未通过 → REWORK（需第二轮迭代）
      if (reportType === "treatment_plan") {
        const last = submitted[submitted.length - 1];
        if (!last.evaluation.pass && submitted.length < 2 && snap.stage !== "done") return "REWORK";
        if (snap.stage === "done") return "COMPLETED";
        return last.evaluation.pass ? "COMPLETED" : "REWORK";
      }
      return "COMPLETED";
    }
  } else if (m === "AUXILIARY_TESTS") {
    // 辅助检查无报告：环节已推进即完成
    if (r > g) return "COMPLETED";
  }

  if (r > g) return "COMPLETED"; // 兜底：环节已过
  // r === g：当前环节
  return moduleHasSubstance(m, snap) ? "SUBMITTABLE" : "ACTIVE";
}

/** 全部六模块状态（供顶部模块导航与底部工具区共用） */
export function moduleStatusMap(snap: Snapshot): Record<TeachingModule, ModuleStatus> {
  return {
    QUESTIONING: moduleStatusOf("QUESTIONING", snap),
    PHYSICAL_EXAM: moduleStatusOf("PHYSICAL_EXAM", snap),
    AUXILIARY_TESTS: moduleStatusOf("AUXILIARY_TESTS", snap),
    DIAGNOSIS: moduleStatusOf("DIAGNOSIS", snap),
    TREATMENT: moduleStatusOf("TREATMENT", snap),
    COMMUNICATION: moduleStatusOf("COMMUNICATION", snap),
  };
}

/** 会话状态 Adapter：Snapshot.status → 统一会话状态 */
export function sessionStatusOf(status: Snapshot["status"]): SessionStatus {
  switch (status) {
    case "active": return "IN_PROGRESS";
    case "paused": return "PAUSED";
    case "completed": return "COMPLETED";
    case "aborted": return "ABORTED";
    default: return "NOT_STARTED";
  }
}

/** 病例版本状态 Adapter：领域 status → 统一版本状态 */
export function caseVersionStatusOf(
  status: "draft" | "blocked" | "validated" | "published" | "archived",
): CaseVersionStatus {
  switch (status) {
    case "draft": return "DRAFT";
    case "blocked": return "CHECK_FAILED";
    case "validated": return "READY_TO_PUBLISH";
    case "published": return "PUBLISHED";
    case "archived": return "ARCHIVED";
  }
}

// ---------- 风险状态（病情维度，非流程导航） ----------
export type RiskLevel = "stable" | "watch" | "critical";

export const RISK_META: Record<RiskLevel, { label: string; tone: "success" | "amber" | "danger" }> = {
  stable: { label: "生命体征平稳", tone: "success" },
  watch: { label: "病情需关注", tone: "amber" },
  critical: { label: "危重 · 立即处置", tone: "danger" },
};

/** 由病情状态推导风险等级（S 状态只表达演化，此函数仅用于风险呈现） */
export function riskLevelOf(state: string): RiskLevel {
  if (state === "S7B" || state === "S8") return "critical";
  if (state === "S5" || state === "S6") return "critical";
  if (state === "S3" || state === "S4") return "watch";
  return "stable";
}
