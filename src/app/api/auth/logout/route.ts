import { NextResponse } from "next/server";
import { clearLoginCookie } from "@/lib/server/auth";

export async function POST() {
  await clearLoginCookie();
  return NextResponse.json({ ok: true });
}
