import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/server/auth";
import { applyUserEdit, getAllUsers, rosterInitialPassword } from "@/lib/server/store";

// ============================================================
// 教师端学生管理 · 编辑（仅名册学生）
// body 二选一：
//  ① 字段编辑：{ name?, major?, className? }
//  ② 动作：{ action: "reset_password" | "disable" | "enable" }
// ============================================================

type PatchAction = "reset_password" | "disable" | "enable";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(request, "teacher");
  if (!user) return NextResponse.json({ error: "未登录或非教师账号" }, { status: 401 });
  const { id } = await params;

  let body: {
    name?: unknown; major?: unknown; className?: unknown; action?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }

  const patch: { name?: string; major?: string; className?: string; password?: string; disabled?: boolean } = {};

  if (typeof body.action === "string") {
    const action = body.action as PatchAction;
    if (!["reset_password", "disable", "enable"].includes(action)) {
      return NextResponse.json({ error: "不支持的 action" }, { status: 400 });
    }
    if (action === "reset_password") {
      // 学号来自 id（u-roster-<学号>），重置为学号后 6 位初始密码
      const username = id.replace(/^u-roster-/, "");
      patch.password = rosterInitialPassword(username);
    } else {
      patch.disabled = action === "disable";
    }
  } else {
    if (body.name !== undefined) {
      if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 20) {
        return NextResponse.json({ error: "姓名需为 1-20 字非空文本" }, { status: 400 });
      }
      patch.name = body.name.trim();
    }
    if (body.major !== undefined) {
      if (typeof body.major !== "string" || !body.major.trim() || body.major.trim().length > 40) {
        return NextResponse.json({ error: "专业需为 1-40 字非空文本" }, { status: 400 });
      }
      patch.major = body.major.trim();
    }
    if (body.className !== undefined) {
      if (typeof body.className !== "string" || !body.className.trim() || body.className.trim().length > 40) {
        return NextResponse.json({ error: "班级需为 1-40 字非空文本" }, { status: 400 });
      }
      patch.className = body.className.trim();
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "没有可应用的编辑字段" }, { status: 400 });
    }
  }

  const saved = applyUserEdit(id, patch, user.name);
  if (!saved) return NextResponse.json({ error: "学生不存在或不支持编辑（仅名册学生）" }, { status: 404 });

  const updated = getAllUsers().find((u) => u.id === id);
  if (!updated) return NextResponse.json({ error: "学生不存在" }, { status: 404 });
  const { password: _pw, ...safe } = updated;
  void _pw;
  return NextResponse.json({ student: { ...safe, passwordReset: patch.password !== undefined || undefined } });
}
