// ============================================================
// 演示账号认证（httpOnly Cookie）。学生/教师角色隔离。
// ============================================================
import { cookies } from "next/headers";
import { getAllUsers } from "./store";
import type { User } from "../domain/types";

const COOKIE_NAME = "aosc_session";

interface SessionCookie {
  userId: string;
  role: User["role"];
  name: string;
}

export function verifyLogin(username: string, password: string): User | null {
  const u = getAllUsers().find((x) => x.username === username && x.password === password);
  if (!u || u.disabled) return null;
  const { password: _pw, ...user } = u;
  void _pw;
  return user;
}

function encode(value: SessionCookie): string {
  return Buffer.from(JSON.stringify(value), "utf-8").toString("base64url");
}
function decode(raw: string): SessionCookie | null {
  try {
    return JSON.parse(Buffer.from(raw, "base64url").toString("utf-8")) as SessionCookie;
  } catch {
    return null;
  }
}

/** 登录成功后签发给前端的会话令牌（与 Cookie 内容一致，供 Authorization 兜底通道使用） */
export function encodeSession(user: User): string {
  return encode({ userId: user.id, role: user.role, name: user.name });
}

function userFromSession(parsed: SessionCookie | null): User | null {
  if (!parsed) return null;
  const u = getAllUsers().find((x) => x.id === parsed.userId);
  if (!u || u.disabled) return null;
  const { password: _pw, ...user } = u;
  void _pw;
  return user;
}

export async function setLoginCookie(user: User): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE_NAME, encode({ userId: user.id, role: user.role, name: user.name }), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function clearLoginCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
}

export async function getCurrentUser(): Promise<User | null> {
  const jar = await cookies();
  const raw = jar.get(COOKIE_NAME)?.value;
  return userFromSession(raw ? decode(raw) : null);
}

/**
 * 请求级鉴权：优先读 `Authorization: Bearer <token>`，再回退 httpOnly Cookie。
 * 预览页面运行在跨站 iframe 中，浏览器可能拦截第三方 Cookie 的写入/发送，
 * 此时前端改为经 Authorization 头携带登录后签发的 token。
 */
export async function getUserFromRequest(request: Request): Promise<User | null> {
  const auth = request.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    const u = userFromSession(decode(auth.slice(7).trim()));
    if (u) return u;
  }
  return getCurrentUser();
}

export async function requireAuth(request: Request, role?: User["role"]): Promise<User | null> {
  const user = await getUserFromRequest(request);
  if (!user) return null;
  if (role && user.role !== role) return null;
  return user;
}

/** 请求级管理员鉴权：教师角色且 isAdmin（管理教师账号等高危操作专用） */
export async function requireAdmin(request: Request): Promise<User | null> {
  const user = await requireAuth(request, "teacher");
  if (!user || !user.isAdmin) return null;
  return user;
}

export async function requireUser(role?: User["role"]): Promise<User | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  if (role && user.role !== role) return null;
  return user;
}
