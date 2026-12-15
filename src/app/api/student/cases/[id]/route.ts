import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import { CASE_KNOWLEDGE_ROOT, isCasePlayable, KNOWLEDGE_NODES, studentCaseDisplay } from "@/lib/domain/case-data";
import { getCasePrelearning } from "@/lib/domain/case-prelearning";
import { caseNavPath } from "@/lib/domain/course-nav";
import type { KnowledgeNode } from "@/lib/domain/types";

const TITLE_BY_CODE = new Map<string, string>(KNOWLEDGE_NODES.map((n) => [n.code, n.title]));

// 收集某根节点的全部子孙（含根节点自身）
function subtree(rootCode: string): KnowledgeNode[] {
  const byParent = new Map<string | null, KnowledgeNode[]>();
  for (const n of KNOWLEDGE_NODES) {
    const list = byParent.get(n.parent) ?? [];
    list.push(n);
    byParent.set(n.parent, list);
  }
  const out: KnowledgeNode[] = [];
  const walk = (code: string) => {
    const node = KNOWLEDGE_NODES.find((n) => n.code === code);
    if (!node) return;
    out.push(node);
    for (const child of byParent.get(code) ?? []) walk(child.code);
  };
  walk(rootCode);
  return out;
}

// GET：学生端病例学习页（病例资料 + 该病知识图谱子树）
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const store = getStore();
  const c = store.caseTemplates.find((x) => x.id === id);
  if (!c) return NextResponse.json({ error: "病例不存在" }, { status: 404 });

  const published = c.versions.filter((v) => v.status === "published");
  if (published.length === 0) {
    return NextResponse.json({ error: "该病例尚未发布" }, { status: 403 });
  }

  const rootCode = CASE_KNOWLEDGE_ROOT[c.id];
  const knowledge = rootCode ? subtree(rootCode) : [];

  // 学生端展示口径中性化：诊断完成前不下发标准诊断名/标准主诉（教师端不受影响）
  const disp = studentCaseDisplay(c.id);

  // 疾病专科前置学习（方案 B 第二层）：学习卡随本接口下发；
  // 前置知识测试为正式计分测试，题目（不含答案）与判分走 /api/student/pretest/[caseId]，
  // 此处剥离 quiz 避免答案随响应泄漏
  const pl = getCasePrelearning(c.id);

  return NextResponse.json({
    case: {
      id: c.id,
      title: disp?.title ?? c.title,
      disease: disp?.disease ?? c.disease,
      difficulty: c.difficulty,
      summary: disp?.summary ?? c.summary,
      playable: isCasePlayable(c),
      identity: c.identity
        ? { ...c.identity, chiefComplaint: disp?.chiefDisplay ?? c.identity.chiefComplaint }
        : c.identity,
      publishedVersion: published[published.length - 1].version,
      // 疾病导航路径（面包屑：消化系统疾病 / 一级分类 / 亚类 / 病例短名）
      path: caseNavPath(c.id, rootCode ?? null, (code) => TITLE_BY_CODE.get(code) ?? null),
    },
    knowledge,
    prelearning: pl ? { caseId: pl.caseId, diseaseName: pl.diseaseName, intro: pl.intro, cards: pl.cards } : null,
  });
}
