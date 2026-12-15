"use client";

// ============================================================
// 病例导航面包屑：消化系统疾病 / 胆道系统疾病 / 胆道感染 / AOSC
// 前三段链接到疾病导航页对应层级（深链 ?cat=&sub=）；尾段为当前病例导航短名。
// 仅作导航框架展示；推演页内部病例内容仍使用中性病例名。
// ============================================================
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { CaseNavPath } from "@/lib/client/types";
import { cn } from "@/lib/utils";

export function CaseBreadcrumb({
  path,
  className,
  linkable = true,
}: {
  path: CaseNavPath;
  className?: string;
  /** false 时纯文本展示（如导出/只读场景） */
  linkable?: boolean;
}) {
  const segments = [
    { label: path.system, href: "/student/catalog" },
    { label: path.category, href: `/student/catalog?cat=${encodeURIComponent(path.categoryId)}` },
    {
      label: path.sub,
      href: `/student/catalog?cat=${encodeURIComponent(path.categoryId)}&sub=${encodeURIComponent(path.subCode)}`,
    },
  ];
  return (
    <nav aria-label="疾病导航路径" className={cn("flex min-w-0 items-center gap-1 text-xs", className)}>
      <ol className="flex min-w-0 items-center gap-1">
        {segments.map((seg) => (
          // key 用 href：一级分类与亚类可同名（如 消化道出血/消化道出血），label 不保证唯一
          <li key={seg.href} className="flex min-w-0 items-center gap-1">
            {linkable ? (
              <Link
                href={seg.href}
                className="hover-lift truncate text-text-secondary transition-colors hover:text-teal-600 hover:underline"
              >
                {seg.label}
              </Link>
            ) : (
              <span className="truncate text-text-secondary">{seg.label}</span>
            )}
            <ChevronRight className="h-3 w-3 shrink-0 text-text-secondary/50" aria-hidden />
          </li>
        ))}
        <li className="min-w-0">
          <span aria-current="page" className="truncate font-semibold text-text-primary">
            {path.crumb}
          </span>
        </li>
      </ol>
    </nav>
  );
}
