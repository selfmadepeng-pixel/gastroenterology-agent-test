"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowRight, CheckCircle2, ClipboardCheck, Eye, EyeOff, FlaskConical,
  GraduationCap, Hand, Lightbulb, Loader2, MessageSquareText, Radar, RotateCcw,
  ShieldAlert, Syringe, Workflow,
} from "lucide-react";
import { setToken } from "@/lib/client/api";
import { BRAND_NAME_EN, BRAND_NAME_ZH } from "@/lib/brand";

interface LoginUser {
  id: string;
  name: string;
  role: "student" | "teacher";
  title?: string;
}

const FLOW_STEPS = [
  { label: "问诊", icon: MessageSquareText },
  { label: "查体", icon: Hand },
  { label: "检查", icon: FlaskConical },
  { label: "诊断", icon: ClipboardCheck },
  { label: "治疗", icon: Syringe },
  { label: "复盘", icon: RotateCcw },
] as const;

const CAPABILITIES = [
  { icon: Workflow, title: "S0–S8 状态机", desc: "病情随时间与决策动态演化" },
  { icon: Radar, title: "五维能力评估", desc: "流程 · 知识 · 沟通 · 思维 · 决策" },
  { icon: ShieldAlert, title: "安全红线", desc: "危重识别失败即时封顶" },
  { icon: Lightbulb, title: "导师三级介入", desc: "启发式引导，不直给答案" },
] as const;

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fillTip, setFillTip] = useState<string | null>(null);
  const fillTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (fillTimer.current) clearTimeout(fillTimer.current);
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // 字段级校验：错误显示在对应输入框下方并关联 aria-describedby
    const next: { username?: string; password?: string } = {};
    if (!username.trim()) next.username = "请输入课程账号";
    if (!password) next.password = "请输入登录密码";
    setFieldErrors(next);
    if (next.username || next.password) return;

    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = (await res.json()) as { user?: LoginUser; token?: string; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error ?? "登录失败");
        return;
      }
      if (data.token) setToken(data.token);
      router.push(data.user.role === "teacher" ? "/teacher" : "/student");
      router.refresh();
    } catch {
      setError("网络异常，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  function fill(u: string, p: string) {
    setUsername(u);
    setPassword(p);
    setFieldErrors({});
    setError(null);
  }

  /** 演示账号一键填充 + 非阻塞反馈（不展示明文密码；教师管理账号不对外展示，由管理员私下持有） */
  function fillDemo(account: "student1" | "student2") {
    const cred =
      account === "student1"
        ? { u: "2023050108", label: "学生演示账号（张明）" }
        : { u: "2023060215", label: "学生演示账号（陈思雨）" };
    fill(cred.u, "demo-student-only");
    setFillTip(`已填充${cred.label}，点击「登录并进入模拟」即可体验`);
    if (fillTimer.current) clearTimeout(fillTimer.current);
    fillTimer.current = setTimeout(() => setFillTip(null), 3200);
  }

  return (
    <main className="relative flex min-h-[100svh] flex-col overflow-hidden bg-login-bg text-ink">
      {/* ── 背景分层（桌面端）：全息实验室底图 → 阅读渐变 → 雾白遮罩 → 顶光 → 底淡出 → 胆道造影层 → 六边形轨道 ── */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden bg-cover bg-[position:56%_50%] lg:block"
        style={{ backgroundImage: "url(/login-holo-lab.jpg)" }}
      />
      {/* 左侧轻量阅读衬底：仅保证品牌区可读，底图主体清晰可见 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(90deg,rgba(237,243,248,0.72)_0%,rgba(237,243,248,0.38)_22%,rgba(237,243,248,0)_40%)] lg:block"
      />
      {/* 右侧轻量雾白衬底：登录核验区与场景柔和分离 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(270deg,rgba(247,250,252,0.72)_0%,rgba(247,250,252,0.3)_16%,rgba(247,250,252,0)_30%)] lg:block"
      />
      {/* 顶部柔和受光 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden bg-[radial-gradient(60%_45%_at_28%_0%,rgba(255,255,255,0.35),transparent_70%)] lg:block"
      />
      {/* 底部淡出 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden bg-[linear-gradient(0deg,rgba(237,243,248,0.6)_0%,rgba(237,243,248,0)_16%)] lg:block"
      />
      {/* 底图自身已含全息六边形元素，不再叠加装饰层，保证画面清晰 */}

      {/* 移动端：场景作为顶部局部画面 */}
      <div aria-hidden className="pointer-events-none relative h-36 w-full overflow-hidden lg:hidden">
        <div
          className="absolute inset-0 bg-cover bg-[position:56%_46%]"
          style={{ backgroundImage: "url(/login-holo-lab.jpg)" }}
        />
        <div className="absolute inset-0 bg-[linear-gradient(0deg,#EDF3F8_2%,rgba(237,243,248,0.35)_34%,rgba(237,243,248,0)_62%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(237,243,248,0.5)_0%,rgba(237,243,248,0)_30%)]" />
      </div>

      <div className="relative mx-auto flex w-full max-w-[1240px] flex-1 flex-col justify-center px-6 py-8 lg:px-10 lg:py-10 xl:max-w-[1360px]">
        <div className="grid grid-cols-1 items-start gap-y-8 lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)_minmax(0,23.5rem)] lg:gap-x-10 lg:gap-y-8">
          {/* 品牌 + 主标题 + 说明（DOM 首位；桌面端左列第一行） */}
          <section className="lg:col-start-1 lg:row-start-1">
            <div className="login-fade">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-panel-line bg-white shadow-[0_1px_2px_rgba(23,58,82,0.06)]">
                  <Activity className="h-6 w-6 text-teal-med" strokeWidth={1.8} />
                </div>
                <p className="font-mono text-[14px] font-medium tracking-[0.24em] text-teal-deep">{BRAND_NAME_EN}</p>
              </div>
              {/* 双行大标题：疾病领域（墨色）/ 产品定位（青蓝），下方青蓝短棒收束视线 */}
              <h1 className="mt-6 text-[33px] font-bold leading-[1.24] tracking-[0.01em] text-ink sm:text-[40px] lg:text-[38px] xl:text-[44px]">
                {BRAND_NAME_ZH.slice(0, 6)}
                <br />
                <span className="text-teal-deep">{BRAND_NAME_ZH.slice(6)}</span>
              </h1>
              <span aria-hidden className="mt-5 block h-[3px] w-12 rounded-full bg-teal-med" />
            </div>

          </section>

          {/* 登录核验区（DOM 第二位：窄屏登录操作优先；桌面端右列，纵向跨两行居中） */}
          <section className="w-full lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:self-center">
            <div className="login-fade login-fade-2 mx-auto w-full max-w-[420px] rounded-xl border border-panel-line bg-paper/95 p-5 text-ink shadow-panel sm:p-7 lg:max-w-none">
              <div className="flex items-start justify-between gap-3 border-b border-mist pb-3">
                <div>
                  <h3 className="text-[21px] font-bold text-ink">登录</h3>
                  <p className="mt-1 text-[13px] text-ink-2">使用课程账号进入学生端或教师端</p>
                </div>
                {/* 小型设备状态点：无胶囊、无光环 */}
                <span className="mt-1.5 flex shrink-0 items-center gap-1.5 text-[13px] text-ink-2">
                  <span className="status-breathe inline-block h-1.5 w-1.5 rounded-full bg-teal-med" />
                  AI 模拟已就绪
                </span>
              </div>

              <form onSubmit={submit} noValidate className="mt-4">
                <div className="space-y-3.5">
                  <div>
                    <label htmlFor="username" className="mb-1.5 block text-sm font-medium text-ink/80">
                      账号
                    </label>
                    <input
                      id="username"
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        if (fieldErrors.username) setFieldErrors((p) => ({ ...p, username: undefined }));
                      }}
                      placeholder="学号或工号"
                      autoComplete="username"
                      spellCheck={false}
                      aria-invalid={!!fieldErrors.username}
                      aria-describedby={fieldErrors.username ? "username-error" : undefined}
                      className="h-11 w-full rounded-lg border border-transparent bg-field-fill px-3.5 text-[15px] text-ink outline-none transition-[color,background-color,border-color,box-shadow] duration-150 placeholder:text-ink-2/50 hover:bg-[#E2EBF2] focus:border-teal-med/50 focus:bg-white focus:ring-2 focus:ring-teal-med/25 aria-[invalid=true]:border-red-clinical/60 aria-[invalid=true]:bg-red-clinical/5 aria-[invalid=true]:ring-red-clinical/20"
                    />
                    {fieldErrors.username && (
                      <p id="username-error" role="alert" className="mt-1.5 text-[13px] text-[#A2483F]">
                        {fieldErrors.username}
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink/80">
                      密码
                    </label>
                    <div className="relative">
                      <input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
                        }}
                        placeholder="登录密码"
                        autoComplete="current-password"
                        aria-invalid={!!fieldErrors.password}
                        aria-describedby={fieldErrors.password ? "password-error" : undefined}
                        className="h-11 w-full rounded-lg border border-transparent bg-field-fill px-3.5 pr-11 text-[15px] text-ink outline-none transition-[color,background-color,border-color,box-shadow] duration-150 placeholder:text-ink-2/50 hover:bg-[#E2EBF2] focus:border-teal-med/50 focus:bg-white focus:ring-2 focus:ring-teal-med/25 aria-[invalid=true]:border-red-clinical/60 aria-[invalid=true]:bg-red-clinical/5 aria-[invalid=true]:ring-red-clinical/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "隐藏密码" : "显示密码"}
                        aria-pressed={showPassword}
                        className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-2/60 transition-colors duration-150 hover:text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-med/40"
                      >
                        {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <p id="password-error" role="alert" className="mt-1.5 text-[13px] text-[#A2483F]">
                        {fieldErrors.password}
                      </p>
                    )}
                  </div>
                </div>

                {error && (
                  <p role="alert" className="mt-4 rounded-lg border border-red-clinical/30 bg-red-clinical/5 px-3 py-2 text-[13px] text-[#A2483F]">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="mt-5 flex h-11 w-full touch-manipulation items-center justify-center gap-1.5 rounded-lg bg-teal-deep text-[15px] font-semibold text-white shadow-[0_1px_2px_rgba(11,122,144,0.3)] transition-[background-color,transform] duration-150 hover:bg-[#0A6B7D] active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-deep/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden />
                      正在登录…
                    </>
                  ) : (
                    <>
                      登录并进入模拟
                      <ArrowRight className="h-4.5 w-4.5" aria-hidden />
                    </>
                  )}
                </button>
              </form>

              {/* 快速体验：紧凑身份条目 */}
              <div className="mt-5 border-t border-mist pt-4">
                <p className="text-[13px] font-medium text-ink-2">快速体验</p>
                <div className="mt-2.5 grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => fillDemo("student1")}
                    className="flex h-11 w-full touch-manipulation items-center gap-2.5 rounded-lg border border-[#D9E4EC] bg-white/70 px-3.5 text-sm font-medium text-ink/80 transition-colors duration-150 hover:border-teal-med/40 hover:bg-teal-med/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-med/40"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-teal-med/10">
                      <GraduationCap className="h-4.5 w-4.5 text-teal-deep" aria-hidden />
                    </span>
                    <span className="flex-1 text-left">学生 · 张明</span>
                    <span className="font-mono text-[11px] text-ink-2/60">2023050108</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fillDemo("student2")}
                    className="flex h-11 w-full touch-manipulation items-center gap-2.5 rounded-lg border border-[#D9E4EC] bg-white/70 px-3.5 text-sm font-medium text-ink/80 transition-colors duration-150 hover:border-teal-med/40 hover:bg-teal-med/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-med/40"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-teal-med/10">
                      <GraduationCap className="h-4.5 w-4.5 text-teal-deep" aria-hidden />
                    </span>
                    <span className="flex-1 text-left">学生 · 陈思雨</span>
                    <span className="font-mono text-[11px] text-ink-2/60">2023060215</span>
                  </button>
                </div>
                <div aria-live="polite" role="status">
                  {fillTip && (
                    <p className="mt-2.5 flex items-center gap-1.5 text-[13px] text-teal-deep">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                      {fillTip}
                    </p>
                  )}
                </div>
              </div>

              <p className="mt-4 flex items-start gap-1.5 text-[13px] leading-5 text-ink-2">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                仅用于教学模拟，不构成真实诊疗依据。
              </p>
            </div>
          </section>

          {/* 诊疗流程 · 六边形推演链 + 能力矩阵（DOM 末位；桌面端左列第二行） */}
          <section className="lg:col-start-1 lg:row-start-2">
            {/* 六环节：六边形节点 + 虚线能量流，与底图全息六边形语言一致 */}
            <ol
              className="flex max-w-xl flex-wrap items-stretch gap-y-4"
              aria-label="诊疗流程"
            >
              {FLOW_STEPS.map(({ label, icon: Icon }, i) => (
                <li
                  key={label}
                  className="login-fade flex min-w-0 flex-1 items-center"
                  style={{ animationDelay: `${0.24 + i * 0.07}s` }}
                >
                  <span className="group flex flex-col items-center gap-1.5">
                    <span className="relative flex h-12 w-[52px] items-center justify-center">
                      {/* 六边形外框 + 内填，双层 clip-path 营造全息描边 */}
                      <span aria-hidden className="hex-node absolute inset-0 bg-teal-med/70" />
                      <span aria-hidden className="hex-node absolute inset-[1.5px] bg-white/90" />
                      <Icon className="relative h-5 w-5 text-teal-deep" strokeWidth={1.8} aria-hidden />
                    </span>
                    <span className="font-mono text-[10px] font-medium tracking-wider text-teal-deep/70">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="text-[12.5px] font-semibold text-ink/85">{label}</span>
                  </span>
                  {i < FLOW_STEPS.length - 1 && (
                    <span aria-hidden className="hex-dash mx-1 mb-9 h-px min-w-2 flex-1" />
                  )}
                </li>
              ))}
            </ol>

            {/* 四项能力：六边形徽章 + 标题 + 一句话，白底全息芯片卡 */}
            <div className="mt-6 grid max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-2 lg:mt-7">
              {CAPABILITIES.map(({ icon: Icon, title, desc }, i) => (
                <div
                  key={title}
                  className={`login-fade login-fade-${Math.min(i + 4, 6)} flex items-center gap-3 rounded-lg border border-panel-line/80 bg-white/75 px-3.5 py-3 shadow-[0_1px_2px_rgba(23,58,82,0.05)]`}
                >
                  <span className="relative flex h-9 w-10 shrink-0 items-center justify-center">
                    <span aria-hidden className="hex-node absolute inset-0 bg-teal-med/25" />
                    <span aria-hidden className="hex-node absolute inset-[1.5px] bg-teal-050/90" />
                    <Icon className="relative h-4.5 w-4.5 text-teal-deep" strokeWidth={1.8} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-semibold leading-tight text-ink">{title}</span>
                    <span className="mt-0.5 block text-[12px] leading-5 text-ink-2">{desc}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
