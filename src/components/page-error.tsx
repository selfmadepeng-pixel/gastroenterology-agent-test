"use client";

import { useRouter } from "next/navigation";
import { CircleAlert } from "lucide-react";

/** 页面级错误态：数据加载失败时展示，不踢用户回登录页 */
export function PageError({
  message,
  onRetry,
  backHref,
  backLabel,
}: {
  message: string;
  onRetry?: () => void;
  backHref?: string;
  backLabel?: string;
}) {
  const router = useRouter();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-clinical-bg px-6 text-center">
      <CircleAlert className="h-7 w-7 text-amber-med" />
      <p className="max-w-md text-sm leading-6 text-slate-600">{message}</p>
      <div className="flex items-center gap-4 text-sm">
        {onRetry && (
          <button onClick={onRetry} className="font-medium text-medteal hover:underline">
            重新加载
          </button>
        )}
        {backHref && backLabel ? (
          <button
            onClick={() => router.push(backHref)}
            className="text-slate-400 hover:text-slate-600 hover:underline"
          >
            {backLabel}
          </button>
        ) : (
          <button
            onClick={() => window.location.reload()}
            className="text-slate-400 hover:text-slate-600 hover:underline"
          >
            刷新页面
          </button>
        )}
      </div>
    </div>
  );
}
