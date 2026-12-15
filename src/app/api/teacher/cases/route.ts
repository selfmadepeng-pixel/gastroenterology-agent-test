import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import { isCasePlayable } from "@/lib/domain/case-data";
import type { CaseTemplate } from "@/lib/domain/types";

// GET：病例库列表（高信息密度表格视图数据源）
export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const store = getStore();
  return NextResponse.json({
    cases: store.caseTemplates.map((c) => {
      const published = [...c.versions].reverse().find((v) => v.status === "published") ?? null;
      const latestDraft = [...c.versions].reverse().find((v) => v.status === "draft" || v.status === "blocked" || v.status === "validated") ?? null;
      const latestArchived = [...c.versions].reverse().find((v) => v.status === "archived") ?? null;
      const latest = c.versions[c.versions.length - 1] ?? null;
      const unresolvedConflicts = c.versions.reduce((n, v) => n + v.conflicts.filter((x) => !x.resolution).length, 0);
      return {
        id: c.id, disease: c.disease, title: c.title, difficulty: c.difficulty,
        playable: isCasePlayable(c), summary: c.summary, identity: c.identity,
        publishedVersion: published ? { id: published.id, version: published.version } : null,
        latestDraftVersion: latestDraft ? { id: latestDraft.id, version: latestDraft.version, status: latestDraft.status } : null,
        latestArchivedVersion: latestArchived ? { id: latestArchived.id, version: latestArchived.version } : null,
        latestStatus: latest?.status ?? null,
        unresolvedConflicts,
        updatedAt: latest?.createdAt ?? null,
        versions: c.versions.map((v) => ({
          id: v.id, version: v.version, status: v.status,
          conflictCount: v.conflicts.filter((x) => !x.resolution).length,
          createdAt: v.createdAt, publishedAt: v.publishedAt,
        })),
      };
    }),
  });
}

// POST：创建病例（草稿版本起步，走完整发布检查后才可教学使用）
export async function POST(request: NextRequest) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    title?: string; disease?: string; difficulty?: number;
    patientName?: string; patientSex?: "男" | "女"; patientAge?: number; summary?: string;
  } | null;
  if (!body?.title || !body?.disease || !body?.patientName) {
    return NextResponse.json({ error: "缺少必填字段：title / disease / patientName" }, { status: 400 });
  }
  const difficulty = (body.difficulty ?? 3) as CaseTemplate["difficulty"];
  if (difficulty < 1 || difficulty > 5) {
    return NextResponse.json({ error: "difficulty 必须在 1-5 之间" }, { status: 400 });
  }
  const store = getStore();
  const id = `case-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const tpl: CaseTemplate = {
    id,
    disease: body.disease,
    title: body.title,
    difficulty,
    playable: false, // 兼容字段：可教学使用统一由 isCasePlayable 派生（已发布版本 + 模拟内容绑定）
    summary: body.summary ?? "",
    identity: {
      name: body.patientName,
      sex: body.patientSex ?? "女",
      age: body.patientAge ?? 60,
      occupation: "待完善",
      chiefComplaint: "待完善",
    },
    versions: [{
      id: `cv-${id}-0.1`, caseId: id, version: "v0.1", status: "draft",
      conflicts: [], createdAt: now,
      history: [{ action: "create", actor: user.name, at: now }],
    }],
  };
  store.caseTemplates.push(tpl);
  return NextResponse.json({ created: true, case: { id: tpl.id, title: tpl.title } }, { status: 201 });
}
