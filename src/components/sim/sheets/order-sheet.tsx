"use client";

import { useCallback, useEffect, useState } from "react";
import { Clock3, FileSearch, FlaskConical, Hourglass, Loader2, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authHeaders, fmtSimTime, PRIORITY_LABEL } from "@/lib/client/api";
import type { OrderCatalogDto, Snapshot, SnapshotOrder } from "@/lib/client/types";
import { AnalyteLine, ORDER_GROUP_ORDER } from "@/components/clinical/lab-result-row";
import { cn } from "@/lib/utils";
import { FeedbackBox, postAction, type Feedback, type SheetCtx } from "./shared";

export function OrderSheet({ ctx, snapshot }: { ctx: SheetCtx; snapshot: Snapshot }) {
  const [catalog, setCatalog] = useState<OrderCatalogDto[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [purpose, setPurpose] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [fb, setFb] = useState<Feedback | null>(null);
  const [viewedOrderId, setViewedOrderId] = useState<string | null>(null);

  const loadCatalog = useCallback(() => {
    setCatalogError(null);
    fetch(`/api/sessions/${ctx.sessionId}/orders`, { headers: authHeaders() })
      .then(async (r) => {
        if (!r.ok) throw new Error(`检查目录加载失败（HTTP ${r.status}）`);
        return r.json() as Promise<{ catalog?: OrderCatalogDto[] }>;
      })
      .then((d) => setCatalog(d.catalog ?? []))
      .catch((e: unknown) => setCatalogError(e instanceof Error ? e.message : "检查目录加载失败"));
  }, [ctx.sessionId]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog, snapshot.orders.length]);

  async function place(orderId: string) {
    setBusy(orderId);
    setFb(null);
    try {
      const res = await postAction<{ priorityFeedback?: SnapshotOrder["priority"]; etaMin?: number; snapshot?: Snapshot }>(
        ctx.sessionId, "orders", { orderId, purpose: purpose[orderId] ?? "" },
      );
      ctx.applySnapshot(res);
      const pri = res.priorityFeedback ? PRIORITY_LABEL[res.priorityFeedback] : null;
      const tone: Feedback["type"] =
        res.priorityFeedback === "unreasonable" || res.priorityFeedback === "dangerous_delay" ? "warn" : "ok";
      setFb({
        type: tone,
        text: `检查已开立，预计 ${res.etaMin ?? "?"} 分钟后回报。${pri ? `规则引擎评价：${pri.label}。` : ""}${
          res.priorityFeedback === "dangerous_delay" ? "此项检查等待时间过长，可能延误抢救。" : ""
        }`,
      });
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "开立失败" });
    } finally {
      setBusy(null);
    }
  }

  async function viewResult(orderId: string) {
    setBusy(orderId);
    setFb(null);
    try {
      const res = await postAction<{
        released?: boolean; etaMin?: number; name?: string; result?: string;
        secondReleased?: boolean; secondResult?: string | null; snapshot?: Snapshot;
      }>(ctx.sessionId, "results", { orderId });
      ctx.applySnapshot(res);
      if (!res.released) {
        setFb({ type: "warn", text: `结果尚未回报，预计还需 ${res.etaMin ?? "?"} 分钟。可继续其他处置或使用下方"等待"推进时间。` });
      } else {
        setViewedOrderId(orderId);
      }
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "判读失败" });
    } finally {
      setBusy(null);
    }
  }

  async function wait(min: number) {
    setWaiting(true);
    setFb(null);
    try {
      const res = await postAction<{
        released?: { name: string }[]; deteriorated?: boolean; snapshot?: Snapshot;
      }>(ctx.sessionId, "results", { waitMin: min });
      ctx.applySnapshot(res);
      const names = (res.released ?? []).map((r) => r.name).join("、");
      const parts = [`已等待 ${min} 分钟。`];
      if (names) parts.push(`新回报：${names}。`);
      if (res.deteriorated) parts.push("等待期间病情恶化！");
      setFb({ type: res.deteriorated ? "danger" : names ? "ok" : "warn", text: parts.join("") || "无新结果回报。" });
    } catch (e) {
      setFb({ type: "warn", text: e instanceof Error ? e.message : "等待失败" });
    } finally {
      setWaiting(false);
    }
  }

  const pending = snapshot.orders.filter((o) => !o.released);
  const released = snapshot.orders.filter((o) => o.released);
  const viewedOrder = viewedOrderId ? snapshot.orders.find((o) => o.orderId === viewedOrderId) ?? null : null;

  return (
    <div className="space-y-4">
      <FeedbackBox fb={fb} />

      {viewedOrder && (
        <div className="rounded-lg border border-medteal/30 border-l-4 border-l-medteal bg-medteal-soft/20 p-3">
          <p className="flex items-center gap-1.5 text-xs font-bold text-medteal">
            <FileSearch className="h-3.5 w-3.5" /> {viewedOrder.name} · 判读
          </p>
          <p className="mt-1 text-[10px] text-slate-500">
            数据来源：{viewedOrder.source}
            {viewedOrder.releasedAt !== undefined && (
              <span className="ml-2 font-mono">回报时间 T+{fmtSimTime(viewedOrder.releasedAt)}</span>
            )}
            <span className="ml-2 font-mono">申请 T+{fmtSimTime(viewedOrder.placedAt)}</span>
          </p>
          <OrderAnalyteGroups order={viewedOrder} />
          {viewedOrder.result && (
            <p className="mt-2 whitespace-pre-wrap border-t border-medteal/20 pt-2 text-xs leading-5 text-slate-700">
              <span className="font-semibold text-navy">报告描述：</span>{viewedOrder.result}
            </p>
          )}
          {viewedOrder.secondReleased && (viewedOrder.secondResult || viewedOrder.secondAnalytes) && (
            <div className="mt-2 rounded-md border border-amber-med/30 bg-amber-50/60 p-2">
              <p className="text-[10px] font-semibold text-amber-med">二次回报</p>
              {viewedOrder.secondAnalytes && viewedOrder.secondAnalytes.length > 0 && (
                <div className="mt-1 space-y-1.5">
                  {viewedOrder.secondAnalytes.map((a) => <AnalyteLine key={a.name} a={a} />)}
                </div>
              )}
              {viewedOrder.secondResult && (
                <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-700">{viewedOrder.secondResult}</p>
              )}
            </div>
          )}
          <Button size="sm" variant="ghost" className="mt-2 h-7 text-xs" onClick={() => setViewedOrderId(null)}>收起</Button>
        </div>
      )}

      {/* 等待控制 */}
      <div className="rounded-lg border border-amber-med/25 bg-amber-50/60 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-med">
          <Hourglass className="h-3.5 w-3.5" /> 等待结果回报（等待即承担病情变化风险）
        </p>
        <div className="mt-2 flex gap-2">
          {[30, 60, 120].map((m) => (
            <Button key={m} size="sm" variant="outline" disabled={ctx.disabled || waiting}
              onClick={() => void wait(m)}
              className="border-amber-med/30 text-amber-med hover:bg-amber-100">
              {waiting ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Clock3 className="mr-1 h-3.5 w-3.5" />}
              等待 {m} 分钟
            </Button>
          ))}
        </div>
      </div>

      {/* 已开立 */}
      {snapshot.orders.length > 0 && (
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500">已开立（{snapshot.orders.length}）</p>
          <div className="mt-2 space-y-2">
            {snapshot.orders.map((o) => {
              const pri = PRIORITY_LABEL[o.priority];
              return (
                <div key={o.orderId} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-3">
                  <FlaskConical className={cn("h-4 w-4", o.released ? "text-medteal" : "text-amber-med")} />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-navy-deep">{o.name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {o.released ? (o.viewed ? "已判读" : "已回报 · 待判读") : `等待回报 · 约 ${o.etaMin} 分钟`}
                      {o.secondReleased && " · 有二次回报"}
                    </p>
                  </div>
                  {pri && <span className={cn("rounded-full border px-2 py-0.5 text-[10px]", pri.cls)}>{pri.label}</span>}
                  {o.released && !o.viewed && (
                    <Button size="sm" disabled={ctx.disabled || busy !== null} onClick={() => void viewResult(o.orderId)}
                      className="bg-medteal text-white hover:bg-medteal/90">
                      {busy === o.orderId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "判读"}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          {pending.length > 0 && released.length === 0 && (
            <p className="mt-2 text-[11px] text-slate-400">提示：等待期间可以继续问诊、查体或先行初始治疗。</p>
          )}
        </div>
      )}

      {/* 目录 */}
      <div>
        <p className="text-xs font-semibold tracking-wide text-slate-500">检查目录</p>
        {catalogError && (
          <div className="mt-2 flex items-center justify-between rounded-lg border border-danger/30 bg-danger/5 px-3 py-2">
            <p className="text-xs text-danger">{catalogError}</p>
            <Button size="sm" variant="outline" onClick={loadCatalog} className="h-7 border-danger/30 text-xs text-danger hover:bg-danger/10">
              <RefreshCcw className="mr-1 h-3 w-3" /> 重试
            </Button>
          </div>
        )}
        <div className="mt-2 space-y-2">
          {(catalog ?? []).filter((c) => !c.placed).map((c) => (
            <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="flex items-center gap-2">
                <span className="flex-1 text-sm font-medium text-navy-deep">{c.name}</span>
                <span className="font-mono text-[11px] text-slate-400">≈{c.etaMin}min</span>
                <Button size="sm" variant="outline" disabled={ctx.disabled || busy !== null}
                  onClick={() => void place(c.id)} className="border-navy/20 text-navy hover:bg-navy/5">
                  {busy === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "开立"}
                </Button>
              </div>
              <input
                value={purpose[c.id] ?? ""}
                onChange={(e) => setPurpose((p) => ({ ...p, [c.id]: e.target.value }))}
                placeholder="开立目的（选填，计入思维评价）"
                className="mt-2 w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-medteal focus:ring-1 focus:ring-medteal/20"
              />
            </div>
          ))}
          {catalog !== null && catalog.every((c) => c.placed) && (
            <p className="py-3 text-center text-xs text-slate-400">目录内检查均已开立</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** 判读面板：按展示分组渲染结构化检测指标（子项 group 覆盖优先，如肝功套餐中的 PT→凝血功能） */
function OrderAnalyteGroups({ order }: { order: SnapshotOrder }) {
  const analytes = order.analytes;
  if (!analytes || analytes.length === 0) return null;
  const groups = ORDER_GROUP_ORDER
    .map(({ key, label }) => ({ label, items: analytes.filter((a) => (a.group ?? order.group) === key) }))
    .filter((g) => g.items.length > 0);
  return (
    <div className="mt-2 space-y-2">
      {groups.map((g) => (
        <div key={g.label} className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
          <p className="mb-1 text-[10px] font-semibold tracking-wider text-slate-400">{g.label}</p>
          <div className="space-y-1.5">
            {g.items.map((a) => <AnalyteLine key={a.name} a={a} />)}
          </div>
        </div>
      ))}
    </div>
  );
}
