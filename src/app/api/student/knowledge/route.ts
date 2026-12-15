import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { KNOWLEDGE_NODES } from "@/lib/domain/case-data";

// GET /api/student/knowledge — 学生端课程知识图谱（全量节点，与教师端同源）
export async function GET(request: NextRequest) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  return NextResponse.json({ nodes: KNOWLEDGE_NODES });
}
