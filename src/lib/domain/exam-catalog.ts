// ============================================================
// 病例级查体目录解析（唯一权威入口）
//
// 背景：EXAM_CATALOG 原为全病例共用（AOSC 腹部四诊导向），扩展病例需要
// 病例特异的查体项集合（如食管癌的锁骨上淋巴结/消瘦贫血貌、精简腹部）。
// 档案 SimProfile.exams 存在时整体替代全局目录；缺省沿用 EXAM_CATALOG。
//
// 结果文本解析优先级：
//   通用病例：examOverrides[id] → 档案自带目录的条目双相位文案 → GENERIC_EXAM_FALLBACK
//   AOSC（prof=null）：EXAM_CATALOG 条目 resultStable/resultShock（休克相位切换）
//
// 注意：case-data.ts 反向 import sim-profiles（hasSimProfile），
// 故本模块独立成文件，避免 sim-profiles ↔ case-data 循环依赖。
// ============================================================
import { EXAM_CATALOG } from "./case-data";
import { GENERIC_EXAM_FALLBACK, getSimProfile } from "./sim-profiles";
import type { ExamItem } from "./types";

/** 该病例实际使用的查体目录（档案 exams 覆盖全局 EXAM_CATALOG） */
export function examCatalogFor(caseId: string): ExamItem[] {
  return getSimProfile(caseId)?.exams ?? EXAM_CATALOG;
}

/** 查体结果文本解析；examId 不在目录中返回 null */
export function examResultFor(caseId: string, condition: string, examId: string): string | null {
  const prof = getSimProfile(caseId);
  const def = examCatalogFor(caseId).find((x) => x.id === examId);
  if (!def) return null;
  if (prof) {
    // 通用模式恶化相位为 compensated/shock（无 AOSC 休克相位）
    const worse = condition === "compensated" || condition === "shock";
    const override = prof.examOverrides[examId];
    if (override) return worse ? override.worse : override.stable;
    // 档案自带查体目录：条目文案即为病例特异观察，直接用双相位文案
    if (prof.exams) return worse ? def.resultShock : def.resultStable;
    // 沿用全局目录的通用病例：疾病中性的通用观察
    return worse ? GENERIC_EXAM_FALLBACK.worse : GENERIC_EXAM_FALLBACK.stable;
  }
  return condition === "shock" ? def.resultShock : def.resultStable;
}
