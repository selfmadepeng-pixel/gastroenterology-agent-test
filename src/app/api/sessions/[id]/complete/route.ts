import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { buildSnapshot } from "@/lib/server/session-service";
import { buildEvidenceIndex } from "@/lib/server/describe-event";
import { finalizeSession } from "@/lib/server/finalize";

// POST：结束会话并评分（双视图 + 封顶 + 安全 + 复盘教练反馈）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status === "completed" && s.score) {
    return NextResponse.json({ score: s.score, snapshot: buildSnapshot(s), evidenceIndex: buildEvidenceIndex(s), alreadyCompleted: true });
  }

  const score = await finalizeSession(request, s);
  return NextResponse.json({ score, snapshot: buildSnapshot(s), evidenceIndex: buildEvidenceIndex(s) });
}
