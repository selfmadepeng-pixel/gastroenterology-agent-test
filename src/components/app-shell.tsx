"use client";

// ============================================================
// 应用外壳 · Clinical Reasoning Workspace
// 深海军蓝顶部导航（68px）+ 左侧窄导航（72px，图标+文字）
// 激活项：3px 青绿竖线 + 图标色 + 文字色共同表达（无大胶囊背景）
// 学生端 4 项一级导航 / 教师端 5 项一级导航
// ============================================================
import { usePathname, useRouter } from "next/navigation";
import {
  Activity, ClipboardCheck, FolderKanban, Layers, LayoutDashboard, LogOut,
  Network, Radio, ScrollText, Stethoscope,
} from "lucide-react";
import { authHeaders, clearToken } from "@/lib/client/api";
import { BRAND_NAME_EN, BRAND_NAME_ZH } from "@/lib/brand";
import { cn } from "@/lib/utils";

export interface ShellNavItem {
  href: string;
  label: string;
  icon: typeof Stethoscope;
  /** 激活匹配（默认 startsWith） */
  exact?: boolean;
}

// 学生端一级导航：疾病导航优先（直达分类），临床推演第二栏（按所选疾病+教师发布病例进入）
export const STUDENT_NAV: ShellNavItem[] = [
  { href: "/student/catalog", label: "疾病导航", icon: Layers },
  { href: "/student", label: "临床推演", icon: Stethoscope, exact: true },
  { href: "/student/knowledge", label: "课程知识", icon: Network },
  { href: "/student/reviews", label: "我的复盘", icon: ClipboardCheck },
];

export const TEACHER_NAV: ShellNavItem[] = [
  { href: "/teacher", label: "驾驶舱", icon: LayoutDashboard, exact: true },
  { href: "/teacher/cases", label: "病例管理", icon: FolderKanban },
  { href: "/teacher/knowledge", label: "知识库", icon: ScrollText },
  { href: "/teacher/live", label: "课堂监控", icon: Radio },
];

async function logout(router: ReturnType<typeof useRouter>) {
  await fetch("/api/auth/logout", { method: "POST", headers: authHeaders() }).catch(() => undefined);
  clearToken();
  router.push("/");
  router.refresh();
}

/** 68px 顶部导航：品牌 + 居中插槽（工作台病例/进度）+ 模式 + 头像 + 退出 */
export function AppTopBar({
  center,
  modeLabel,
  userName,
}: {
  center?: React.ReactNode;
  modeLabel: string;
  userName: string;
}) {
  const router = useRouter();
  return (
    <header className="flex h-[68px] shrink-0 items-center gap-4 bg-navy-950 px-4 text-white">
      {/* 品牌 */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-600/20 ring-1 ring-teal-500/40">
          <Activity className="h-5 w-5 text-teal-500" strokeWidth={1.8} />
        </div>
        <div className="hidden leading-tight md:block">
          <p className="text-[15px] font-semibold tracking-wide">{BRAND_NAME_ZH}</p>
          <p className="font-mono text-[10px] tracking-widest text-white/40">
            {BRAND_NAME_EN.toUpperCase()}
          </p>
        </div>
      </div>

      {/* 居中插槽（如：当前病例 + 阶段进度） */}
      {center && (
        <>
          <div className="h-8 w-px bg-white/10" />
          <div className="min-w-0 flex-1">{center}</div>
        </>
      )}
      {!center && <div className="flex-1" />}

      {/* 模式 + 学生头像 + 退出 */}
      <div className="ml-auto flex items-center gap-3">
        <span className="hidden items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/70 sm:flex">
          <span className="status-breathe h-1.5 w-1.5 rounded-full bg-teal-500" />
          {modeLabel}
        </span>
        <span
          className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-700 text-sm font-semibold text-white ring-1 ring-white/20"
          title={userName}
          aria-label={`当前用户 ${userName}`}
        >
          {userName.slice(0, 1)}
        </span>
        <button
          type="button"
          onClick={() => void logout(router)}
          className="hover-lift flex h-9 w-9 items-center justify-center rounded-md text-white/60 hover:bg-white/10 hover:text-white"
          aria-label="退出登录"
          title="退出登录"
        >
          <LogOut className="h-4.5 w-4.5" />
        </button>
      </div>
    </header>
  );
}

/** 72px 左侧窄导航（≥lg 常驻；<lg 由底部 Tab 栏替代） */
export function AppRail({ items }: { items: ShellNavItem[] }) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <nav
      className="hidden w-[72px] shrink-0 flex-col items-stretch gap-1 overflow-y-auto bg-navy-900 py-3 lg:flex"
      aria-label="一级导航"
    >
      {items.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname.startsWith(href);
        return (
          <button
            key={href}
            type="button"
            onClick={() => router.push(href)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "hover-lift relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-2",
              active ? "text-teal-500" : "text-white/45 hover:bg-white/5 hover:text-white/80",
            )}
          >
            {active && <span className="absolute left-0 top-1/2 h-9 w-[3px] -translate-y-1/2 rounded-r bg-teal-500" />}
            <Icon className="h-5 w-5" strokeWidth={1.8} />
            <span className={cn("text-[11px] leading-3", active && "font-semibold")}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** 移动端底部 Tab 栏（<lg 显示，替代左侧 Rail） */
export function AppTabBar({ items }: { items: ShellNavItem[] }) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <nav
      className="flex shrink-0 items-stretch border-t border-white/10 bg-navy-900 pb-[env(safe-area-inset-bottom)] lg:hidden"
      aria-label="一级导航"
    >
      {items.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname.startsWith(href);
        return (
          <button
            key={href}
            type="button"
            onClick={() => router.push(href)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 py-1.5",
              active ? "text-teal-500" : "text-white/45",
            )}
          >
            {active && <span className="absolute left-1/2 top-0 h-[2px] w-8 -translate-x-1/2 rounded-b bg-teal-500" />}
            <Icon className="h-5 w-5" strokeWidth={1.8} />
            <span className={cn("text-[10px] leading-3", active && "font-semibold")}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

interface AppShellProps {
  role: "student" | "teacher";
  userName: string;
  center?: React.ReactNode;
  /** fill=true 时主区不滚动、无内边距（用于工作台全高布局） */
  fill?: boolean;
  children: React.ReactNode;
}

export function AppShell({ role, userName, center, fill, children }: AppShellProps) {
  return (
    <div className="flex h-screen flex-col bg-bg-page text-text-primary">
      <AppTopBar
        center={center}
        modeLabel={role === "student" ? "学习模式" : "教学模式"}
        userName={userName}
      />
      <div className="flex min-h-0 flex-1">
        <AppRail items={role === "student" ? STUDENT_NAV : TEACHER_NAV} />
        {fill ? (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</main>
        ) : (
          <main className="thin-scroll min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-[1200px] px-4 py-4 sm:px-6 sm:py-6">{children}</div>
          </main>
        )}
      </div>
      <AppTabBar items={role === "student" ? STUDENT_NAV : TEACHER_NAV} />
    </div>
  );
}

export function StudentShell(props: Omit<AppShellProps, "role">) {
  return <AppShell role="student" {...props} />;
}

export function TeacherShell(props: Omit<AppShellProps, "role">) {
  return <AppShell role="teacher" {...props} />;
}
