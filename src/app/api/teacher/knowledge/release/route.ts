import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getStore } from "@/lib/server/store";
import type { KnowledgeReleaseStatus } from "@/lib/server/store";

const FLOW: KnowledgeReleaseStatus[] = ["DRAFT", "QUALITY_CHECK", "REVIEWED", "PUBLISHED"];

// POST：知识包发布流程（start_draft 开启新一轮修订 / advance 推进一个阶段）
// DRAFT → QUALITY_CHECK → REVIEWED → PUBLISHED；草稿发布后成为当前生效知识包
export async function POST(request: NextRequest) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { action?: string } | null;
  const store = getStore();
  const cur = store.knowledgeRelease;

  if (body?.action === "start_draft") {
    if (cur.status !== "PUBLISHED") {
      return NextResponse.json({ error: "当前已有未发布的知识包修订，请先完成或废弃" }, { status: 409 });
    }
    const nextId = `${cur.id}-r${store.knowledgeReleaseHistory.length + 2}`;
    store.knowledgeReleaseHistory.push({ ...cur });
    store.knowledgeRelease = {
      id: nextId, status: "DRAFT", modifiedBy: user.name, updatedAt: new Date().toISOString(),
    };
    return NextResponse.json({ ok: true, release: store.knowledgeRelease });
  }

  if (body?.action === "advance") {
    const idx = FLOW.indexOf(cur.status);
    if (idx < 0 || idx >= FLOW.length - 1) {
      return NextResponse.json({ error: "当前知识包已发布，如需修改请开启新一轮修订" }, { status: 409 });
    }
    cur.status = FLOW[idx + 1];
    cur.modifiedBy = user.name;
    cur.updatedAt = new Date().toISOString();
    return NextResponse.json({ ok: true, release: cur });
  }

  return NextResponse.json({ error: "action 必须为 start_draft / advance" }, { status: 400 });
}
