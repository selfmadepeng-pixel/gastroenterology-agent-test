import { hasSimulationContent } from "../domain/case-data";
import type { CaseTemplate } from "../domain/types";
import { runPreflight } from "./preflight";

export interface PublishCheck {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

/** 预检（preflight）检查 id → 旧六格展示名（相同检查内容的聚合视图） */
const LEGACY_NAME: Record<string, string> = {
  conflict: "跨来源数据一致性",
  fields: "病例资料完整性",
  state: "状态机完整性（S0-S8 出口/可达性）",
  rubric: "量表结构完整（五维雷达 v2.0）",
  leak: "隐藏字段与泄题检查",
  safety: "安全红线覆盖",
};

function pickDetail(items: { level: string; detail: string }[]): string {
  const blocker = items.find((x) => x.level === "blocker");
  if (blocker) return blocker.detail;
  const warning = items.find((x) => x.level === "warning");
  if (warning) return `警告：${warning.detail}`;
  return items.map((x) => x.detail).join("；");
}

/**
 * 发布前检查（旧六格视图，发布门禁的唯一口径）。
 * 自预检引擎（preflight.ts 八大类）派生：门禁只看 blocker，warning 不阻断发布（教师确认后可发）。
 * 传入 targetVersionId 时，冲突检查只针对目标版本（常规发布与冲突确认流同源）；
 * 未传入时检查全部未归档版本（病例详情页总览口径）。
 */
export function buildPublishChecks(c: CaseTemplate, targetVersionId?: string): PublishCheck[] {
  const report = runPreflight(c, targetVersionId);
  const by = (pred: (x: (typeof report.checks)[number]) => boolean) => report.checks.filter(pred);

  const conflict = by((x) => x.title === "跨来源数据冲突");
  const fields = by((x) => x.title.startsWith("病例关键字段"));
  const engineBound = hasSimulationContent(c.id);
  const fieldsDetail = fields.length === 0
    ? "（无对应检查项）"
    : fields.every((x) => x.level === "pass")
      ? engineBound
        ? "病例资料完整，已绑定五环节模拟引擎内容"
        : "病例资料完整（未绑定模拟引擎，发布后支持病例学习）"
      : pickDetail(fields);
  const state = by((x) => x.category === "stateMachine");
  const rubric = by((x) => x.category === "scoring" && (x.title.includes("维度") || x.title.includes("原始分")));
  const leak = by((x) => x.category === "leak");
  const safety = by((x) => x.category === "clinical" && x.title.includes("安全事件规则"));

  const toLegacy = (key: keyof typeof LEGACY_NAME, items: typeof report.checks): PublishCheck => ({
    id: `chk-${key}`,
    name: LEGACY_NAME[key],
    passed: items.every((x) => x.level !== "blocker"),
    detail: items.length === 0 ? "（无对应检查项）" : pickDetail(items),
  });

  const rows: PublishCheck[] = [
    toLegacy("conflict", conflict),
    {
      id: "chk-fields", name: LEGACY_NAME.fields,
      passed: fields.every((x) => x.level !== "blocker"),
      detail: fieldsDetail,
    },
    toLegacy("state", state),
    toLegacy("rubric", rubric),
    toLegacy("leak", leak),
    toLegacy("safety", safety),
  ];
  return rows;
}
