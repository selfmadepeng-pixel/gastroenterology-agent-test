import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { createTeacher, getTeacherUsers } from "@/lib/server/store";
import type { User } from "@/lib/domain/types";

// ============================================================
// 教师账号管理（仅管理员教师）
//  GET  /api/teacher/teachers  列表（内置 + 管理员创建，不含密码）
//  POST /api/teacher/teachers  创建教师账号 { username, name, password }
// ============================================================

function toDTO(u: User): {
  id: string; username: string; name: string; isAdmin: boolean; disabled: boolean; source: "builtin" | "custom";
} {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    isAdmin: u.isAdmin === true,
    disabled: u.disabled === true,
    source: u.id === "u-teacher-01" ? "builtin" : "custom",
  };
}

export async function GET(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: "需要管理员教师账号" }, { status: 403 });
  const teachers = getTeacherUsers()
    .map(toDTO)
    .sort((a, b) => Number(b.isAdmin) - Number(a.isAdmin) || a.username.localeCompare(b.username));
  return NextResponse.json({ teachers });
}

export async function POST(request: NextRequest) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: "需要管理员教师账号" }, { status: 403 });

  let body: { username?: unknown; name?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }

  if (typeof body.username !== "string" || !/^[a-zA-Z0-9_-]{4,32}$/.test(body.username.trim())) {
    return NextResponse.json({ error: "用户名需为 4-32 位字母/数字/下划线/短横线" }, { status: 400 });
  }
  if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 20) {
    return NextResponse.json({ error: "姓名需为 1-20 字非空文本" }, { status: 400 });
  }
  if (typeof body.password !== "string" || body.password.length < 6 || body.password.length > 32) {
    return NextResponse.json({ error: "初始密码需为 6-32 位字符" }, { status: 400 });
  }

  const created = createTeacher({ username: body.username, name: body.name, password: body.password });
  if (!created) return NextResponse.json({ error: "用户名已存在（含学生学号与既有账号）" }, { status: 409 });

  const u = getTeacherUsers().find((x) => x.id === created.id);
  if (!u) return NextResponse.json({ error: "创建失败" }, { status: 500 });
  return NextResponse.json({ teacher: toDTO(u) }, { status: 201 });
}
