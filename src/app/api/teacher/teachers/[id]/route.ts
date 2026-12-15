import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { applyTeacherEdit, getAllUsers } from "@/lib/server/store";

// ============================================================
// 教师账号管理 · 编辑（仅管理员教师）
// body 二选一：
//  ① 字段编辑：{ name?, password? }（password 即重置密码，6-32 位）
//  ② 动作：{ action: "disable" | "enable" }
// 防护：内置管理员账号（isAdmin）不接受任何编辑，防止管理通道被锁死。
// ============================================================

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: "需要管理员教师账号" }, { status: 403 });
  const { id } = await params;

  const target = getAllUsers().find((u) => u.id === id && u.role === "teacher");
  if (!target) return NextResponse.json({ error: "教师账号不存在" }, { status: 404 });
  if (target.isAdmin) {
    return NextResponse.json({ error: "内置管理员账号不支持编辑（防止管理通道被锁死）" }, { status: 403 });
  }

  let body: { name?: unknown; password?: unknown; action?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }

  const patch: { name?: string; password?: string; disabled?: boolean } = {};

  if (typeof body.action === "string") {
    if (body.action !== "disable" && body.action !== "enable") {
      return NextResponse.json({ error: "不支持的 action（教师账号仅支持 disable/enable）" }, { status: 400 });
    }
    patch.disabled = body.action === "disable";
  } else {
    if (body.name !== undefined) {
      if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 20) {
        return NextResponse.json({ error: "姓名需为 1-20 字非空文本" }, { status: 400 });
      }
      patch.name = body.name.trim();
    }
    if (body.password !== undefined) {
      if (typeof body.password !== "string" || body.password.length < 6 || body.password.length > 32) {
        return NextResponse.json({ error: "密码需为 6-32 位字符" }, { status: 400 });
      }
      patch.password = body.password;
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "没有可应用的编辑字段" }, { status: 400 });
    }
  }

  const saved = applyTeacherEdit(id, patch, admin.name);
  if (!saved) return NextResponse.json({ error: "教师账号不存在" }, { status: 404 });

  const updated = getAllUsers().find((u) => u.id === id);
  if (!updated) return NextResponse.json({ error: "教师账号不存在" }, { status: 404 });
  return NextResponse.json({
    teacher: {
      id: updated.id,
      username: updated.username,
      name: updated.name,
      isAdmin: updated.isAdmin === true,
      disabled: updated.disabled === true,
      source: updated.id === "u-teacher-01" ? ("builtin" as const) : ("custom" as const),
      passwordReset: patch.password !== undefined || undefined,
    },
  });
}
