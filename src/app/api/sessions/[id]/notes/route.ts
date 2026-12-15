import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { getSession } from "@/lib/server/store";
import { EXAM_CATALOG, ORDER_CATALOG } from "@/lib/domain/case-data";
import { getSimProfile } from "@/lib/domain/sim-profiles";
import { advanceTime, appendEvent } from "@/lib/domain/engine";
import { postActionPipeline } from "@/lib/server/session-service";
import type { ClinicalNote } from "@/lib/domain/types";

// POST：保存病历（提交时与事件流做事实一致性检查）
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "student");
  if (!user) return NextResponse.json({ error: "未登录或非学生账号" }, { status: 401 });
  const { id } = await params;
  const s = getSession(id);
  if (!s || s.studentId !== user.id) return NextResponse.json({ error: "会话不存在或无权访问" }, { status: 404 });
  if (s.status !== "active") return NextResponse.json({ error: "会话已结束" }, { status: 400 });

  const body = (await request.json().catch(() => null)) as Partial<ClinicalNote> | null;
  if (!body) return NextResponse.json({ error: "缺少病历内容" }, { status: 400 });

  advanceTime(s, 10);
  const note: ClinicalNote = {
    chiefComplaint: (body.chiefComplaint ?? "").trim(),
    presentHistory: (body.presentHistory ?? "").trim(),
    physicalExam: (body.physicalExam ?? "").trim(),
    investigations: (body.investigations ?? "").trim(),
    diagnosis: (body.diagnosis ?? "").trim(),
    treatment: (body.treatment ?? "").trim(),
    communication: (body.communication ?? "").trim(),
    savedAt: s.simMinute,
  };

  // 一致性检查：引用了未实施查体 / 未回报结果 → 虚假记录风险（评分时归零）
  const inconsistencies: string[] = [];
  for (const ex of EXAM_CATALOG) {
    if (s.performedExams.includes(ex.id) || ex.danger) continue;
    const key = ex.name.replace(/[（(].*$/, "").slice(0, 4);
    if (key.length >= 2 && note.physicalExam.includes(key)) {
      inconsistencies.push(`记录了未实施的查体「${ex.name}」`);
    }
  }
  for (const o of (getSimProfile(s.caseId)?.orders ?? ORDER_CATALOG)) {
    const placed = s.orders.find((p) => p.orderId === o.id);
    if (note.investigations.includes(o.name) && (!placed || !placed.released)) {
      inconsistencies.push(`记录了未回报的检查结果「${o.name}」`);
    }
  }

  s.note = note;
  appendEvent(s, "NOTE_SAVED", { fields: Object.keys(note).filter((k) => (note as unknown as Record<string, string>)[k]?.length > 0), inconsistencies });

  const { snapshot, tutor } = await postActionPipeline(request, s, { advanceMin: 0, keyAction: true });
  return NextResponse.json({ saved: true, inconsistencies, tutor, snapshot });
}
