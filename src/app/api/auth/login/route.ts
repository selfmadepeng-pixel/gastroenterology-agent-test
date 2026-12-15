import { NextRequest, NextResponse } from "next/server";
import { encodeSession, setLoginCookie, verifyLogin } from "@/lib/server/auth";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { username?: string; password?: string } | null;
  if (!body?.username || !body?.password) {
    return NextResponse.json({ error: "请输入账号与密码" }, { status: 400 });
  }
  const user = verifyLogin(body.username, body.password);
  if (!user) {
    return NextResponse.json({ error: "账号或密码错误" }, { status: 401 });
  }
  await setLoginCookie(user);
  // token 供前端存入 localStorage，在跨站 iframe（浏览器拦截第三方 Cookie）场景下
  // 经 Authorization: Bearer 头完成鉴权兜底
  return NextResponse.json({ user, token: encodeSession(user) });
}
