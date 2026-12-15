import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import {
  CASE_KNOWLEDGE_ROOT, KNOWLEDGE_NODES, isCasePlayable, studentCaseDisplay,
} from "@/lib/domain/case-data";
import {
  CASE_NAV, COURSE_TITLE, DISEASE_CATEGORIES, SYSTEM_TITLE, caseNavPath,
} from "@/lib/domain/course-nav";
import type { CaseTemplate, KnowledgeNode } from "@/lib/domain/types";

// ============================================================
// GET：学生端疾病导航目录（消化病学 → 消化系统疾病 → 一级分类 → 亚类 → 病例）
// 分类/亚类结构由 course-nav.ts 配置 + knowledge-course.ts 知识树驱动；
// 病例仅下发「有已发布版本」的（与 /api/student/cases 同口径），展示口径中性化；
// 无已发布病例的分类/亚类 status="building"（建设中），不生成虚假病例。
// ============================================================

const TITLE_BY_CODE = new Map<string, string>(KNOWLEDGE_NODES.map((n) => [n.code, n.title]));
const CHILDREN_BY_PARENT = new Map<string, KnowledgeNode[]>();
for (const n of KNOWLEDGE_NODES) {
  if (!n.parent) continue;
  const list = CHILDREN_BY_PARENT.get(n.parent) ?? [];
  list.push(n);
  CHILDREN_BY_PARENT.set(n.parent, list);
}

/** 子树知识点计数（kind="point" 的子孙数） */
function kpCount(rootCode: string): number {
  let count = 0;
  const stack = [rootCode];
  while (stack.length > 0) {
    const code = stack.pop()!;
    for (const child of CHILDREN_BY_PARENT.get(code) ?? []) {
      if (child.kind === "point") count += 1;
      else stack.push(child.code);
    }
  }
  return count;
}

type NavStatus = "ready" | "learning" | "building";

function statusOf(cases: { playable: boolean }[]): NavStatus {
  if (cases.some((c) => c.playable)) return "ready";
  if (cases.length > 0) return "learning";
  return "building";
}

function caseDto(c: CaseTemplate) {
  const published = c.versions.filter((v) => v.status === "published");
  const latest = published[published.length - 1];
  const disp = studentCaseDisplay(c.id);
  const displayTitle = disp?.title ?? c.title;
  const knowledgeRoot = CASE_KNOWLEDGE_ROOT[c.id] ?? null;
  return {
    id: c.id,
    navName: CASE_NAV[c.id]?.navName ?? displayTitle,
    title: displayTitle,
    disease: disp?.disease ?? c.disease,
    summary: disp?.summary ?? c.summary,
    difficulty: c.difficulty,
    playable: isCasePlayable(c),
    publishedAt: latest?.publishedAt ?? null,
    path: caseNavPath(c.id, knowledgeRoot, (code) => TITLE_BY_CODE.get(code) ?? null),
  };
}

export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const store = getStore();

  // 已发布病例按亚类编码（知识树根编码首段）归位
  const casesBySub = new Map<string, CaseTemplate[]>();
  for (const c of store.caseTemplates) {
    if (!c.versions.some((v) => v.status === "published")) continue;
    const root = CASE_KNOWLEDGE_ROOT[c.id];
    if (!root) continue;
    const subCode = root.split("-")[0];
    const list = casesBySub.get(subCode) ?? [];
    list.push(c);
    casesBySub.set(subCode, list);
  }

  const categories = DISEASE_CATEGORIES.map((cat) => {
    const subs = cat.subs.map((code) => {
      const cases = (casesBySub.get(code) ?? []).map(caseDto);
      return {
        code,
        name: TITLE_BY_CODE.get(code) ?? code,
        kpCount: kpCount(code),
        status: statusOf(cases),
        cases,
      };
    });
    const all = subs.flatMap((s) => s.cases);
    return {
      id: cat.id,
      name: cat.name,
      status: statusOf(all),
      caseCount: all.length,
      playableCount: all.filter((c) => c.playable).length,
      subs,
    };
  });

  const allCases = categories.flatMap((c) => c.subs.flatMap((s) => s.cases));
  return NextResponse.json({
    course: COURSE_TITLE,
    system: SYSTEM_TITLE,
    totals: {
      categories: categories.length,
      publishedCases: allCases.length,
      playableCases: allCases.filter((c) => c.playable).length,
    },
    categories,
  });
}
