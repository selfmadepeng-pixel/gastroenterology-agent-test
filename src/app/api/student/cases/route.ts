import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import { CASE_KNOWLEDGE_ROOT, KNOWLEDGE_NODES, isCasePlayable, studentCaseDisplay } from "@/lib/domain/case-data";
import { caseNavPath } from "@/lib/domain/course-nav";

const TITLE_BY_CODE = new Map<string, string>(KNOWLEDGE_NODES.map((n) => [n.code, n.title]));

// GET：学生端病例库（仅已发布版本的病例可见）
// 学生端展示口径中性化：诊断完成前不下发标准诊断名/含答案的病例说明（教师端不受影响）
export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const store = getStore();

  const cases = store.caseTemplates
    .map((c) => {
      const published = c.versions.filter((v) => v.status === "published");
      if (published.length === 0) return null;
      const latest = published[published.length - 1];
      const disp = studentCaseDisplay(c.id);
      return {
        id: c.id,
        title: disp?.title ?? c.title,
        disease: disp?.disease ?? c.disease,
        difficulty: c.difficulty,
        summary: disp?.summary ?? c.summary,
        playable: isCasePlayable(c),
        publishedVersion: latest.version,
        publishedAt: latest.publishedAt ?? null,
        knowledgeRoot: CASE_KNOWLEDGE_ROOT[c.id] ?? null,
        // 疾病导航路径（消化系统疾病 / 一级分类 / 亚类 / 病例短名），供病例面包屑展示
        path: caseNavPath(c.id, CASE_KNOWLEDGE_ROOT[c.id], (code) => TITLE_BY_CODE.get(code) ?? null),
      };
    })
    .filter((x) => x !== null);

  return NextResponse.json({ cases });
}
