// ============================================================
// 消化系统疾病导航配置层（数据驱动，页面组件不得写死分类）
// 导航路径：消化病学 → 消化系统疾病 → 一级疾病分类 → 疾病亚类 → 病例
//
// 数据权威来源：
// - 一级分类 → 亚类的从属关系：本文件配置（subs 为课程知识树一级类目编码 Cxx）
// - 亚类名称 / 知识点：knowledge-course.ts（课程知识点 xlsx 转换产物）
// - 病例挂载：case-data.ts CASE_KNOWLEDGE_ROOT（取编码首段归位亚类）
// - 「建设中」状态：由 API 按"该节点下无已发布病例"动态派生，不生成虚假病例
// ============================================================

export const COURSE_TITLE = "消化病学";
export const SYSTEM_TITLE = "消化系统疾病";

export interface DiseaseCategoryDef {
  /** 稳定 id（路由/深链参数用） */
  id: string;
  /** 一级疾病分类名 */
  name: string;
  /** 下辖疾病亚类：课程知识树一级类目编码（knowledge-course.ts 的 Cxx） */
  subs: string[];
}

/** 一级疾病分类（至少覆盖要求的 9 类；其余知识树类目归入"其他消化系统疾病"） */
export const DISEASE_CATEGORIES: DiseaseCategoryDef[] = [
  { id: "esophagus", name: "食管疾病", subs: ["C31", "C28"] },
  { id: "gastro-duodenal", name: "胃与十二指肠疾病", subs: ["C33"] },
  { id: "small-intestine", name: "小肠疾病", subs: ["C34"] },
  { id: "colorectal", name: "结直肠疾病", subs: ["C27", "C35", "C36"] },
  { id: "liver", name: "肝脏疾病", subs: ["C14", "C23", "C06", "C10", "C12", "C07", "C08", "C16", "C17", "C18", "C09"] },
  { id: "biliary", name: "胆道系统疾病", subs: ["C01", "C05", "C15", "C02", "C03", "C04", "C13"] },
  { id: "pancreas", name: "胰腺疾病", subs: ["C22", "C11", "C20", "C21"] },
  { id: "gi-bleeding", name: "消化道出血", subs: ["C26"] },
  { id: "peritoneum", name: "腹膜与腹腔疾病", subs: ["C29", "C30", "C24", "C25"] },
  { id: "misc", name: "其他消化系统疾病", subs: ["C19", "C32", "C37"] },
];

/**
 * 病例导航节点名（导航树/面包屑显示口径）。
 * navName：导航树中的病例节点名（如"AOSC虚拟病人"，导航框架按疾病组织，可见病名）；
 * crumb：面包屑尾段短名——渲染于推演工作台顶条/病例学习页/复盘页，统一中性症状口径，不泄标准诊断。
 * 注意：仅导航框架使用；病例推演页面内部仍使用 studentCaseDisplay 中性病例名，不泄露标准诊断。
 */
import { EXTRA_CASE_NAV } from "./case-extra";

export const CASE_NAV: Record<string, { navName?: string; crumb?: string }> = {
  "case-aosc": { navName: "急性腹痛虚拟病人", crumb: "急性腹痛虚拟病人" },
  // ---------- 九大分类代表病例导航名（case-extra.ts） ----------
  ...EXTRA_CASE_NAV,
};

/** 病例导航路径（面包屑四段：系统 / 一级分类 / 亚类 / 病例短名） */
export interface CaseNavPath {
  system: string;
  category: string;
  categoryId: string;
  sub: string;
  subCode: string;
  crumb: string;
}

/** 按亚类编码反查一级分类 */
export function categoryOfSub(subCode: string): DiseaseCategoryDef | null {
  return DISEASE_CATEGORIES.find((c) => c.subs.includes(subCode)) ?? null;
}

/** 病例导航节点名（无配置时回退到传入的学生端展示名） */
export function caseNavName(caseId: string, fallback: string): string {
  return CASE_NAV[caseId]?.navName ?? fallback;
}

/**
 * 由病例的知识树根编码推导导航路径。
 * @param knowledgeRoot CASE_KNOWLEDGE_ROOT[caseId]（如 "C01-02"），取首段定位亚类
 * @param subTitle 亚类名称解析器（服务端注入知识树查询，保持本文件纯配置、客户端可安全引用）
 */
export function caseNavPath(
  caseId: string,
  knowledgeRoot: string | null | undefined,
  subTitle: (code: string) => string | null,
): CaseNavPath | null {
  if (!knowledgeRoot) return null;
  const subCode = knowledgeRoot.split("-")[0];
  const cat = categoryOfSub(subCode);
  const sub = subTitle(subCode);
  if (!cat || !sub) return null;
  return {
    system: SYSTEM_TITLE,
    category: cat.name,
    categoryId: cat.id,
    sub,
    subCode,
    crumb: CASE_NAV[caseId]?.crumb ?? CASE_NAV[caseId]?.navName ?? caseId,
  };
}
