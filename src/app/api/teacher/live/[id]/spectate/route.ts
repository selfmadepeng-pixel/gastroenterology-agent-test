import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getAllUsers, getSession } from "@/lib/server/store";
import { STATE_DEFS } from "@/lib/domain/case-data";
import { describeEvent } from "@/lib/server/describe-event";
import { buildSnapshot } from "@/lib/server/session-service";
import type { Session } from "@/lib/domain/types";

function buildSpectateDto(s: Session) {
  const stu = getAllUsers().find((u) => u.id === s.studentId);
  // 复用学生端快照的目录解析逻辑（检查/查体/治疗 join 名称与结果），教师端 vitals 取完整值（不做乳酸门禁）
  const snap = buildSnapshot(s);
  return {
    id: s.id,
    studentName: stu?.name ?? "学生",
    caseVersionId: s.caseVersionId,
    caseTitle: snap.caseTitle,
    status: s.status,
    stage: s.stage,
    state: s.currentState,
    stateTitle: STATE_DEFS.find((d) => d.code === s.currentState)?.title ?? s.currentState,
    simMinute: s.simMinute,
    vitals: s.vitals,
    prevVitals: s.prevVitals ?? null,
    condition: s.condition,
    pausedBy: s.pausedBy ?? null,
    finalScore: s.score?.finalScore ?? null,
    completedAt: s.completedAt ?? null,
    safety: s.safety.map((e) => ({ code: e.code, title: e.title, severity: e.severity, at: e.at })),
    tutorCount: s.tutor.length,
    timeline: s.events.slice(-80).map((e) => ({
      seq: e.seq,
      type: e.type,
      simMinute: e.simMinute,
      label: describeEvent(e),
    })),
    // 完整诊疗过程（教师评估用）：患者信息 / 对话流 / 查体结果 / 检查结果 / 诊断 / 治疗 / 沟通 / 病历 / 环节报告
    patient: snap.patient,
    dialogue: snap.dialogue,
    examResults: snap.examResults,
    orders: snap.orders,
    diagnoses: snap.diagnoses,
    treatments: snap.treatments,
    communications: snap.communications,
    note: snap.note,
    reports: snap.reports,
    serverTime: new Date().toISOString(),
  };
}

// GET：教师课堂旁观（只读）——校验教师权限 + 会话存在性；进行中/已结束均可查看（结束态由前端展示）
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s) return NextResponse.json({ error: "会话不存在或已被清理" }, { status: 404 });
  return NextResponse.json(buildSpectateDto(s));
}
