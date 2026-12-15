"use client";

import { useRouter } from "next/navigation";
import { Activity, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authHeaders, clearToken } from "@/lib/client/api";
import { BRAND_NAME_ZH } from "@/lib/brand";

export function SiteHeader({ userName, roleLabel }: { userName: string; roleLabel: string }) {
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST", headers: authHeaders() }).catch(() => undefined);
    clearToken();
    router.push("/");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-navy/10 bg-navy text-white">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 lg:px-8">
        <div className="flex h-8 w-8 items-center justify-center rounded-md bg-medteal/20 ring-1 ring-medteal/40">
          <Activity className="h-4.5 w-4.5 text-medteal-soft" strokeWidth={1.8} />
        </div>
        <div className="leading-tight">
          <p className="text-sm font-semibold tracking-wide">{BRAND_NAME_ZH}</p>
          <p className="text-[11px] text-white/50">AOSC 临床模拟 · 仅用于教学</p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs">
            {roleLabel} · {userName}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={logout}
            className="text-white/70 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="mr-1 h-4 w-4" /> 退出
          </Button>
        </div>
      </div>
    </header>
  );
}
