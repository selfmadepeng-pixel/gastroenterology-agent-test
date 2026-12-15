"use client";

// 教师端外壳：统一迁移到应用外壳（AppShell）。
// 保留 TeacherShell 导出名与 props 形态，避免各教师页面改动引用。
import { AppShell } from "@/components/app-shell";

export function TeacherShell({ userName, children }: { userName: string; children: React.ReactNode }) {
  return (
    <AppShell role="teacher" userName={userName}>
      {children}
    </AppShell>
  );
}
