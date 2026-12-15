import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore, pushVersionEvent } from "@/lib/server/store";
import type { CaseVersion } from "@/lib/domain/types";

// POST：复制版本（基于既有版本派生新草稿，供迭代修订）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { sourceVersionId?: string } | null;
  if (!body?.sourceVersionId) {
    return NextResponse.json({ error: "缺少 sourceVersionId" }, { status: 400 });
  }
  const store = getStore();
  const c = store.caseTemplates.find((x) => x.id === id);
  if (!c) return NextResponse.json({ error: "病例不存在" }, { status: 404 });
  const src = c.versions.find((v) => v.id === body.sourceVersionId);
  if (!src) return NextResponse.json({ error: "源版本不存在" }, { status: 404 });

  // 生成下一个版本号 v1.x
  const baseMajor = src.version.match(/^v(\d+)/)?.[1] ?? "1";
  const nextMinor = c.versions.filter((v) => v.version.startsWith(`v${baseMajor}.`)).length;
  const newVersion = `v${baseMajor}.${nextMinor}`;
  if (c.versions.some((v) => v.version === newVersion)) {
    return NextResponse.json({ error: `版本号 ${newVersion} 已存在` }, { status: 409 });
  }
  const nv: CaseVersion = {
    id: `cv-${id}-${newVersion.slice(1)}`,
    caseId: id,
    version: newVersion,
    status: "draft",
    conflicts: src.conflicts.map((x) => ({ ...x })),
    createdAt: new Date().toISOString(),
  };
  pushVersionEvent(nv, "duplicate", user.name, `源自 ${src.version}（${src.id}）`);
  c.versions.push(nv);
  return NextResponse.json({ created: true, version: nv }, { status: 201 });
}
