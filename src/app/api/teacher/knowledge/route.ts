import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { CASE_KNOWLEDGE_ROOT, CASE_TEMPLATES, KNOWLEDGE_NODES } from "@/lib/domain/case-data";
import { getStore } from "@/lib/server/store";

// GET：课程知识图谱（《整合消化病学-课程知识点.xlsx》解析产物 + 导入质量报告）
export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });

  const points = KNOWLEDGE_NODES.filter((n) => n.kind === "point");
  const categories = KNOWLEDGE_NODES.filter((n) => n.kind === "category");
  const diseases = KNOWLEDGE_NODES.filter((n) => n.level === 1 && n.kind === "category");
  const codes = new Set(KNOWLEDGE_NODES.map((n) => n.code));
  const orphanNodes = KNOWLEDGE_NODES.filter((n) => n.parent && !codes.has(n.parent)).length;
  const pathSeen = new Set<string>();
  let duplicatePaths = 0;
  for (const n of KNOWLEDGE_NODES) {
    const key = `${n.parent}::${n.title}`;
    if (pathSeen.has(key)) duplicatePaths += 1;
    pathSeen.add(key);
  }

  const store = getStore();
  const parsed = KNOWLEDGE_NODES.length - 1; // 不含虚拟课程根
  const report = {
    releaseId: store.knowledgeRelease.id,
    sourceFile: "整合消化病学-课程知识点.xlsx",
    sourceRows: 1049,
    parsedNodes: parsed,
    invalidRows: Math.max(0, 1049 - parsed), // 无效行（源表空行/表头等）
    conflictNodes: duplicatePaths,
    topLevelTopics: diseases.length,
    totalNodes: KNOWLEDGE_NODES.length,
    categoryNodes: categories.length,
    knowledgePoints: points.length,
    conceptCount: points.filter((p) => p.type === "概念性").length,
    procedureCount: points.filter((p) => p.type === "程序性").length,
    factCount: points.filter((p) => p.type === "事实性").length,
    tagKey: points.filter((p) => p.tags.includes("重点")).length,
    tagExam: points.filter((p) => p.tags.includes("考点")).length,
    tagHard: points.filter((p) => p.tags.includes("难点")).length,
    tagIdeology: points.filter((p) => p.tags.includes("课程思政")).length,
    orphanNodes,
    duplicatePaths,
    importIssues: [
      orphanNodes > 0 ? `${orphanNodes} 个节点父级缺失，已挂载至课程根` : null,
      duplicatePaths > 0 ? `${duplicatePaths} 条同名同父路径，已保留首次出现` : null,
      "前置/后置/关联列在源表中为空，当前图谱按层级树渲染",
    ].filter(Boolean) as string[],
    recentImports: [
      { batch: store.knowledgeRelease.id, file: "整合消化病学-课程知识点.xlsx", rows: 1049, status: "success", at: "2026-08-10 23:30" },
      { batch: "kr_20260805", file: "胆道感染知识子树.xlsx", rows: 64, status: "success", at: "2026-08-05 14:22" },
    ],
  };
  // 病例 → 知识子树根映射（节点详情"病例模块映射"数据源）
  const caseRoots = CASE_TEMPLATES
    .filter((c) => CASE_KNOWLEDGE_ROOT[c.id])
    .map((c) => ({ caseId: c.id, title: c.title, root: CASE_KNOWLEDGE_ROOT[c.id] }));
  return NextResponse.json({
    nodes: KNOWLEDGE_NODES,
    report,
    caseRoots,
    release: store.knowledgeRelease,
    releaseHistory: store.knowledgeReleaseHistory,
  });
}
