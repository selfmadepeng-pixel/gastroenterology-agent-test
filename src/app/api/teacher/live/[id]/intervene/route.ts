import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { appendEvent, newId } from "@/lib/domain/engine";
import type { TutorIntervention } from "@/lib/domain/types";

const LEVEL_TEMPLATE: Record<1 | 2 | 3, string> = {
  1: "（教师启发）请回顾目前最关键的判断依据——下一步你打算先做什么，为什么？",
  2: "（教师聚焦）请关注患者的循环状态与感染指标，明确当前处理的优先级顺序。",
  3: "（教师纠偏）当前处理方向存在安全风险，请立即停止该操作并重新评估患者状态。",
};

// POST：教师人工介入（L1 启发 / L2 聚焦 / L3 纠偏），学生端导师区可见并写入事件流
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s) return NextResponse.json({ error: "会话不存在" }, { status: 404 });
  if (s.status !== "active") {
    return NextResponse.json({ error: "仅进行中的会话可介入" }, { status: 409 });
  }
  const body = (await request.json().catch(() => null)) as
    | { level?: number; reason?: string; message?: string }
    | null;
  const level = body?.level;
  if (level !== 1 && level !== 2 && level !== 3) {
    return NextResponse.json({ error: "level 必须为 1/2/3" }, { status: 400 });
  }
  const reasonCode = body?.reason?.trim() || "teacher_manual";
  const message = body?.message?.trim() || LEVEL_TEMPLATE[level];

  const beforeSeq = s.events.length;
  const intervention: TutorIntervention = {
    id: newId("tutor"),
    level,
    triggerType: "teacher_manual",
    reasonCode,
    message,
    at: s.simMinute,
    stage: s.stage,
    source: "teacher",
    teacherName: user.name,
  };
  s.tutor.push(intervention);
  appendEvent(s, "TUTOR_INTERVENED", {
    level, reasonCode, source: "teacher", stage: s.stage, before_event_seq: beforeSeq,
  }, user.name);

  return NextResponse.json({ sent: true, intervention });
}
