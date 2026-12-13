import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
ArrowLeft, ArrowUpRight, BadgeCheck, BarChart3, Bell, Camera, Check, CheckCircle2, ChevronRight, ClipboardList,
Clock, DollarSign, Eye, EyeOff, FileText, Flag, Gamepad2, Headphones, Home, KeyRound, Laptop, Lock, LogOut, Mail, MapPin,
Menu, MonitorSmartphone, Navigation, Plus, Search, Settings, ShieldCheck,
Smartphone, Sparkles, Star, Tablet, Trash2, User, Users, Wrench, X, XCircle,
} from "lucide-react";
import { MapViewer } from "@hatch/space-sdk/map";
import { fileToBase64 } from "@hatch/space-sdk/client";
import {
Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { motion } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { api, type ApiResponse } from "./api";
import { FloatingFixpert, type FixpertState } from "./fixpert";
import { FixpertChat, type Msg, LABELS } from "./fixpert-chat";
import { PhoneFlythrough, preloadFlythroughAssets } from "./flythrough";
/* The original exploded-smartphone photograph as the full-bleed
   hero background: the transparent cut-out (black backdrop removed)
   on cream in Light Mode, the opaque original photograph in Dark
   Mode and in the fly-through transition scene. */
import heroExplodedPhoneCutout from "./assets/hero-exploded-phone-light.webp";
import heroExplodedPhone from "./assets/hero-exploded-phone.webp";
import repairCloseup from "./assets/repair-closeup.jpg";
import phoneLayers from "./assets/phone-layers.webp";
import fixmeLogo from "./assets/fixme-logo.png";

gsap.registerPlugin(ScrollTrigger);
import {
  PreferenceControls, PreferencesProvider, daysLabel, money, num, timeAgo, tp, tr,
  translateServerMessage, useI18n, getLang,
} from "./i18n";

type State = ApiResponse<typeof api, "getState">;
type UserT = State["users"][number];
type ReqT = State["requests"][number];
type QuoteT = State["quotes"][number];
type Role = UserT["role"];
type Route = { name: string; requestId?: number; techId?: number };

/* Public pages connected by the 3D Phone Components Fly-Through
   transition; every other route uses the quiet page-enter settle. */
const PUBLIC_ROUTES = new Set(["landing", "login", "signup", "forgot"]);
const ROUTE_NAMES = new Set([
  "landing", "login", "signup", "forgot", "home", "assistant",
  "new-request", "technicians", "compare", "requests", "incoming",
  "quotes", "repairs", "services", "reviews", "users", "verification",
  "admin-requests", "stats", "profile", "request",
]);
function routeFromHistory(state: unknown): Route | null {
  if (!state || typeof state !== "object") return null;
  const r = (state as { fixmeRoute?: unknown }).fixmeRoute;
  if (!r || typeof r !== "object") return null;
  const { name, requestId, techId } = r as {
    name?: unknown; requestId?: unknown; techId?: unknown;
  };
  if (typeof name !== "string" || !ROUTE_NAMES.has(name)) return null;
  return {
    name,
    ...(typeof requestId === "number" ? { requestId } : {}),
    ...(typeof techId === "number" ? { techId } : {}),
  };
}

const STATUS_CLS: Record<ReqT["status"], string> = {
  pending: "bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]",
  offers_received: "bg-[var(--status-offers-bg)] text-[var(--status-offers-text)]",
  accepted: "bg-[var(--status-accepted-bg)] text-[var(--status-accepted-text)]",
  in_progress: "bg-[var(--status-progress-bg)] text-[var(--status-progress-text)]",
  completed: "bg-[var(--status-completed-bg)] text-[var(--status-completed-text)]",
  cancelled: "bg-[var(--status-cancelled-bg)] text-[var(--status-cancelled-text)]",
};
const CATEGORIES = ["Phone", "Laptop", "Tablet", "Console", "Audio", "Wearable", "Other"];
function avgRating(data: State, techId: number): { avg: number; count: number } {
  const rs = data.reviews.filter((r) => r.technicianId === techId);
  if (!rs.length) return { avg: 0, count: 0 };
  return { avg: rs.reduce((a, r) => a + r.rating, 0) / rs.length, count: rs.length };
}
function deviceIcon(category: string, size = 20) {
  const p = { size, "aria-hidden": true } as const;
  switch (category) {
    case "Phone": return <Smartphone {...p} />;
    case "Laptop": return <Laptop {...p} />;
    case "Tablet": return <Tablet {...p} />;
    case "Console": return <Gamepad2 {...p} />;
    case "Audio": return <Headphones {...p} />;
    default: return <MonitorSmartphone {...p} />;
  }
}

/* The supplied FixMe logo image itself (orange circle, navy Fix/Me
   wordmark, transparent corners) — used as-is everywhere the brand
   appears, so it stays crisp and readable on light and dark surfaces. */
function Logo({ size = 44, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src={fixmeLogo}
      alt="FixMe"
      width={size}
      height={size}
      className={`shrink-0 rounded-full object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
function Avatar({ name, size = 40, src }: { name: string; size?: number; src?: string | null }) {
  const initials = name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  if (src) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-bold text-[var(--on-accent)]"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
    >
      {initials}
    </span>
  );
}
function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={tr("ratedOutOf5", { value: num(value) })}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={size} aria-hidden className={i <= Math.round(value) ? "fill-[var(--star)] text-[var(--star)]" : "text-[var(--border)]"} />
      ))}
    </span>
  );
}
function StatusBadge({ status }: { status: ReqT["status"] }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide ${STATUS_CLS[status]}`}>{tr(`status.${status}`)}</span>;
}
function Btn({
  children, onClick, variant = "primary", type = "button", disabled, ariaLabel, className = "",
}: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "cta" | "ghost" | "outline" | "danger";
  type?: "button" | "submit"; disabled?: boolean; ariaLabel?: string; className?: string;
}) {
  const styles = {
    primary: "border border-transparent bg-[var(--text)] text-[var(--bg)] shadow-[var(--btn-primary-shadow)] hover:shadow-[var(--btn-primary-shadow-hover)]",
    cta: "border border-transparent bg-[var(--cta)] text-[var(--cta-text)] shadow-[var(--btn-cta-shadow)] hover:shadow-[var(--btn-cta-shadow-hover)]",
    ghost: "border border-transparent text-[var(--accent)] hover:border-[var(--border)] hover:bg-[var(--surface-alt)]",
    outline: "border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)]/60 text-[var(--text)] hover:border-[var(--accent)] hover:bg-[var(--surface-alt)]",
    danger: "border border-[var(--danger-border)] bg-transparent text-[var(--bad)] hover:bg-[var(--danger-hover)]",
  }[variant];
  return (
    <button
      type={type} onClick={onClick} disabled={disabled} aria-label={ariaLabel}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-extrabold tracking-[0.01em] transition duration-200 ease-out hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 ${variant === "primary" || variant === "cta" ? "btn-sheen" : ""} ${styles} ${className}`}
    >
      {children}
    </button>
  );
}
function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-extrabold uppercase tracking-[0.08em]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-[var(--dim)]">{hint}</span>}
    </label>
  );
}
const inputCls =
  "w-full rounded-[var(--radius)] border-[1.5px] border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base font-medium text-[var(--text)] placeholder:font-medium placeholder:text-[var(--dim)] transition hover:border-[var(--accent-2)] focus:border-[var(--accent)] focus:outline-none focus:ring-4 focus:ring-[var(--focus-ring)]";
function Empty({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[var(--radius)] border-[1.5px] border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center">
      <span className="text-[var(--accent-2)]">{icon}</span>
      <p className="font-bold">{title}</p>
      <p className="max-w-sm text-sm text-[var(--dim)]">{body}</p>
      {action}
    </div>
  );
}
function SectionTitle({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <div className="section-title mb-5 pr-28 lg:pr-0">
      <h2 className="flex items-baseline gap-3 font-display text-2xl font-extrabold tracking-tight sm:text-[2rem] sm:leading-tight">
        <span aria-hidden className="h-3 w-3 shrink-0 translate-y-0.5 bg-[var(--forest)]" />
        <span className="min-w-0 break-words">{children}</span>
      </h2>
      {sub && <p className="mt-1.5 max-w-2xl ps-6 text-base font-medium leading-relaxed text-[var(--dim)]">{sub}</p>}
    </div>
  );
}

type Ctx = {
  data: State;
  me: UserT;
  go: (r: Route) => void;
  toast: (msg: string) => void;
  prefill: { title: string; description: string; device: string; low: number | null; high: number | null } | null;
  setPrefill: (p: Ctx["prefill"]) => void;
};

function useAct<TArgs, TRes>(fn: (args: TArgs) => Promise<TRes>, toast: (m: string) => void, success?: string) {
  const qc = useQueryClient();
  return useMutation({
    // Session token is injected here so every protected action is authenticated.
    mutationFn: (args: Omit<TArgs, "token">) =>
      fn({ ...args, token: localStorage.getItem("fixme-token") ?? "" } as TArgs),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["state"] });
      if (success) toast(success);
    },
    onError: (e) => toast(translateServerMessage(e instanceof Error ? e.message : tr("somethingWrong"))),
  });
}

/* ------------------------------- Landing -------------------------------
   Editorial composition in the Login page's design language: the
   original exploded-smartphone photograph as the full-bleed hero
   background under a ghost wordmark, hairline rules, pill-shaped
   orange actions with a forest sweep, and generous whitespace
   between a small number of clear sections. No cards, hard
   shadows, icon tiles or decorative panels. */

function LandingHeading({ title, sub, id }: { title: string; sub?: string; id?: string }) {
  return (
    <div className="max-w-2xl">
      <span aria-hidden className="mb-5 block h-1.5 w-14 bg-[var(--forest)]" />
      <h2 id={id} className="break-words font-display text-[clamp(2.1rem,4.6vw,3.3rem)] font-extrabold leading-[1.02] tracking-tight">
        {title}
      </h2>
      {sub && <p className="mt-4 max-w-xl text-lg font-medium leading-relaxed text-[var(--dim)]">{sub}</p>}
    </div>
  );
}

/* Pill orange action with the Login button's forest sweep and
   circled arrow, sized to its label. */
function LandingCta({
  children, href, onClick,
}: {
  children: ReactNode; href?: string; onClick?: () => void;
}) {
  const cls =
    "group relative inline-flex min-h-[54px] items-center gap-5 overflow-hidden rounded-full border border-transparent bg-[var(--cta)] py-3 pe-4 ps-7 text-base font-extrabold text-[var(--cta-text)] shadow-[var(--btn-cta-shadow)] transition duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[var(--btn-cta-shadow-hover)] active:translate-y-0 active:scale-[0.99]";
  const inner = (
    <>
      <span
        aria-hidden
        className="absolute inset-0 origin-bottom scale-y-0 bg-[var(--text)] transition-transform duration-300 ease-out group-hover:scale-y-100"
      />
      <span className="relative transition-colors duration-300 group-hover:text-[var(--bg)]">{children}</span>
      <span
        aria-hidden
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-current transition-colors duration-300 group-hover:text-[var(--bg)]"
      >
        <ArrowUpRight
          size={17}
          aria-hidden
          className="transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
        />
      </span>
    </>
  );
  return href ? (
    <a href={href} className={cls}>{inner}</a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>{inner}</button>
  );
}

function LandingTextLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex min-h-11 items-center gap-1.5 rounded-full border-[1.5px] border-[var(--border-strong)] bg-[var(--bg)]/85 px-5 py-2 text-base font-extrabold text-[var(--accent)] transition duration-200 ease-out hover:-translate-y-0.5 hover:border-[var(--accent)] hover:bg-[var(--surface-alt)] active:translate-y-0 active:scale-[0.98]"
    >
      {children}
      <ArrowUpRight
        size={16}
        aria-hidden
        className="transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
      />
    </button>
  );
}

function Landing({ data, go, toast }: { data: State; go: (r: Route) => void; toast: (m: string) => void }) {
  const { t } = useI18n();
  const techs = data.users.filter((u) => u.role === "technician" && u.verified);
  const steps = [
    { title: t("step1Title"), body: t("step1Body") },
    { title: t("step2Title"), body: t("step2Body") },
    { title: t("step3Title"), body: t("step3Body") },
    { title: t("step4Title"), body: t("step4Body") },
  ];
  const rootRef = useRef<HTMLDivElement>(null);

  // GSAP: the hero photograph drifts very slightly slower than the
  // page as the hero scrolls away — the only scroll effect left.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".hero-photo",
        { yPercent: -2 },
        {
          yPercent: 2,
          ease: "none",
          scrollTrigger: { trigger: ".hero-stage-wrap", start: "top top", end: "bottom top", scrub: 0.6 },
        },
      );
    }, rootRef);
    return () => ctx.revert();
  }, []);

  /* One quiet entrance for every section: a short rise, once. */
  const fadeUp = {
    initial: { opacity: 0, y: 24 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: "-80px" },
    transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] },
  } as const;

  const askFixpert = () => { toast(t("loginForAi")); go({ name: "login" }); };

  return (
    <div ref={rootRef} className="landing-root fixpert-present min-h-screen overflow-x-clip bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--header-bg)] text-[var(--header-text)] pt-safe">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Logo size={46} />
          <div className="flex items-center gap-2 sm:gap-3">
            <PreferenceControls />
            <span className="hidden sm:block">
              <button type="button" onClick={() => go({ name: "login" })} className="inline-flex min-h-11 items-center justify-center rounded-full border border-transparent px-5 py-2.5 text-sm font-extrabold text-[var(--header-text)] transition duration-200 ease-out hover:border-[var(--border)] hover:bg-[var(--header-hover)] hover:text-[var(--accent)] active:scale-[0.98]">
                {t("login")}
              </button>
            </span>
            <button
              type="button"
              onClick={() => go({ name: "signup" })}
              className="btn-sheen inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full border border-transparent bg-[var(--cta)] px-6 py-2.5 text-sm font-extrabold text-[var(--cta-text)] shadow-[var(--btn-cta-shadow)] transition duration-200 ease-out hover:-translate-y-0.5 hover:bg-[var(--text)] hover:text-[var(--bg)] hover:shadow-[var(--btn-primary-shadow-hover)] active:translate-y-0 active:scale-[0.98]"
            >
              {t("getStarted")}
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* ------------------------------ Hero ------------------------------
            The original exploded-smartphone photograph restored as
            the full-bleed hero background in both themes: the
            transparent cut-out on cream in Light Mode, the original
            photograph in Dark Mode, large and clearly visible on the
            end side (below the copy on phones) under the ghost
            wordmark. Only a subtle shade sits behind the copy on the
            start side so the type stays sharp — nothing overlays,
            blurs or dims the phone itself. */}
        <section className="hero-stage-wrap relative overflow-hidden bg-[var(--bg)]">
          <div className="hero-bg" aria-hidden>
            <div className="hero-photo absolute inset-0">
              <img src={heroExplodedPhoneCutout} alt="" className="hero-bg-img hero-bg-img-light" />
              <img src={heroExplodedPhone} alt="" className="hero-bg-img hero-bg-img-dark" />
            </div>
            <div className="hero-bg-shade" />
            <span className="auth-ghost-word pointer-events-none absolute -top-3 end-0 select-none font-display text-[24vw] font-extrabold leading-none tracking-tighter lg:text-[9.5rem]">
              FixMe
            </span>
          </div>
          <div className="relative z-10 lg:min-h-[calc(100svh-4.5rem)]">
            <div className="flex flex-col justify-center px-4 pb-[380px] pt-16 sm:px-6 sm:pb-[440px] lg:min-h-[calc(100svh-4.5rem)] lg:py-28 lg:pe-16 lg:ps-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))]">
              <motion.div
                initial="hidden"
                animate="show"
                variants={{ hidden: {}, show: { transition: { staggerChildren: 0.09 } } }}
                className="min-w-0 max-w-xl"
              >
                <motion.span
                  variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }}
                  aria-hidden
                  className="mb-7 block h-1.5 w-14 bg-[var(--forest)]"
                />
                <motion.h1
                  variants={{ hidden: { opacity: 0, y: 22 }, show: { opacity: 1, y: 0 } }}
                  className="break-words font-display text-[clamp(3rem,7.5vw,5.6rem)] font-extrabold leading-[0.98] tracking-tight"
                >
                  <span className="block">{t("heroA")}</span>
                  <span className="block text-[var(--landing-hero-accent)]">{t("heroB")}</span>
                </motion.h1>
                <motion.p
                  variants={{ hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }}
                  className="mt-6 max-w-md text-lg font-semibold leading-relaxed text-[var(--dim)]"
                >
                  {t("heroSub")}
                </motion.p>
                <motion.div
                  variants={{ hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }}
                  className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3"
                >
                  <LandingCta href="#technicians">{t("findTechnician")}</LandingCta>
                  <LandingTextLink onClick={askFixpert}>{t("tryAiDiagnosis")}</LandingTextLink>
                </motion.div>
                <motion.p
                  variants={{ hidden: { opacity: 0, y: 18 }, show: { opacity: 1, y: 0 } }}
                  className="mt-14 text-sm font-semibold text-[var(--dim)]"
                >
                  {t("verified")} · {t("qaCompare")} · {t("finalPrice")}
                </motion.p>
              </motion.div>
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          {/* --------------------------- How it works --------------------------- */}
          <section id="how" className="scroll-mt-24 py-20 lg:py-28">
            <motion.div {...fadeUp}>
              <LandingHeading title={t("howTitle")} sub={t("howSub")} />
            </motion.div>
            <motion.ol {...fadeUp} className="mt-12 border-t border-[var(--border)]">
              {steps.map((s, i) => (
                <li
                  key={s.title}
                  className="grid grid-cols-[44px_1fr] items-baseline gap-x-4 gap-y-1.5 border-b border-[var(--border)] py-7 sm:grid-cols-[72px_1fr_1.2fr] sm:gap-x-6"
                >
                  <span aria-hidden className="text-sm font-extrabold tracking-[0.18em] text-[var(--accent-2)]">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3 className="min-w-0 break-words font-display text-xl font-extrabold tracking-tight sm:text-2xl">{s.title}</h3>
                  <p className="col-span-2 min-w-0 max-w-xl font-medium leading-relaxed text-[var(--dim)] sm:col-span-1">{s.body}</p>
                </li>
              ))}
            </motion.ol>
          </section>

          {/* ----------------- Fixpert AI diagnosis ----------------- */}
          <section id="fixpert-ai" className="scroll-mt-24 border-t border-[var(--border)] py-20 lg:py-28" aria-labelledby="fixpert-title">
            <div className="grid items-center gap-14 lg:grid-cols-2 lg:gap-20">
              <motion.div {...fadeUp} className="min-w-0">
                <p className="text-sm font-extrabold text-[var(--accent-2)]">{t("fixpertEyebrow")}</p>
                <h2 id="fixpert-title" className="mt-4 break-words font-display text-[clamp(2.1rem,4.6vw,3.3rem)] font-extrabold leading-[1.02] tracking-tight">
                  {t("fixpertTitle")}
                </h2>
                <p className="mt-5 max-w-md text-lg font-medium leading-relaxed text-[var(--dim)]">{t("fixpertSub")}</p>
                <div className="mt-9">
                  <LandingCta onClick={askFixpert}>{t("fixpertCta")}</LandingCta>
                </div>
                <p className="mt-7 max-w-md text-sm font-medium leading-relaxed text-[var(--dim)]">{t("assistantDisclaimer")}</p>
              </motion.div>
              <motion.div {...fadeUp} className="relative mb-8 min-w-0 sm:mb-10" aria-hidden>
                <div className="auth-main-photo aspect-[4/3] w-full overflow-hidden">
                  <img src={repairCloseup} alt="" loading="lazy" className="h-full w-full object-cover object-[42%_50%]" />
                </div>
                <img
                  src={phoneLayers}
                  alt=""
                  loading="lazy"
                  className="absolute -bottom-8 end-6 hidden aspect-[3/4] w-[27%] max-w-[170px] -rotate-2 border-[6px] border-[var(--bg)] object-cover object-[50%_36%] sm:block"
                />
              </motion.div>
            </div>
          </section>

          {/* --------------------- Customers / Technicians --------------------- */}
          <section className="grid grid-cols-1 gap-14 border-t border-[var(--border)] py-20 md:grid-cols-2 lg:gap-24 lg:py-28">
            {[
              {
                title: t("forCustomers"),
                points: [t("custPoint1"), t("custPoint2"), t("custPoint3"), t("custPoint4")],
                action: t("createCustomerAccount"),
              },
              {
                title: t("forTechnicians"),
                points: [t("techPoint1"), t("techPoint2"), t("techPoint3"), t("techPoint4")],
                action: t("joinTechnician"),
              },
            ].map((col) => (
              <motion.div key={col.title} {...fadeUp} className="min-w-0">
                <span aria-hidden className="mb-5 block h-1.5 w-14 bg-[var(--forest)]" />
                <h2 className="break-words font-display text-3xl font-extrabold tracking-tight">{col.title}</h2>
                <ul className="mt-7 space-y-3.5 font-medium leading-relaxed text-[var(--dim)]">
                  {col.points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
                <div className="mt-8">
                  <LandingTextLink onClick={() => go({ name: "signup" })}>{col.action}</LandingTextLink>
                </div>
              </motion.div>
            ))}
          </section>

          {/* --------------------------- Technicians --------------------------- */}
          <section id="technicians" className="scroll-mt-24 border-t border-[var(--border)] py-20 lg:py-28">
            <motion.div {...fadeUp}>
              <LandingHeading title={t("meetTechs")} sub={t("meetTechsSub")} />
            </motion.div>
            <div className="mt-14 grid grid-cols-1 gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
              {techs.slice(0, 3).map((tech) => {
                const r = avgRating(data, tech.id);
                return (
                  <motion.article key={tech.id} {...fadeUp} className="min-w-0 border-t-[1.5px] border-[var(--border-strong)] pt-6">
                    <div className="flex items-center gap-3.5">
                      <Avatar name={tech.name} src={tech.avatarUrl} size={50} />
                      <div className="min-w-0">
                        <h3 className="flex items-center gap-1.5 break-words font-display text-lg font-extrabold tracking-tight">
                          {tech.name}
                          <BadgeCheck size={16} className="shrink-0 text-[var(--accent-2)]" aria-label={t("verified")} />
                        </h3>
                        <p className="flex items-center gap-1 text-sm text-[var(--dim)]">
                          <MapPin size={13} aria-hidden />{tech.location}
                        </p>
                      </div>
                    </div>
                    <p className="mt-4 flex items-center gap-2 text-sm text-[var(--dim)]">
                      <Stars value={r.avg} />
                      <span>{r.count ? `${num(r.avg)} (${r.count})` : t("new")}</span>
                    </p>
                    <p className="mt-3 line-clamp-3 text-[15px] leading-relaxed text-[var(--dim)]">{tech.bio}</p>
                    <p className="mt-4 text-sm font-bold text-[var(--accent)]">
                      {tech.specialties.split(",").map((s) => s.trim()).filter(Boolean).join(" · ")}
                    </p>
                  </motion.article>
                );
              })}
            </div>
          </section>

          {/* ------------------------------- FAQ ------------------------------- */}
          <section id="faq" className="grid scroll-mt-24 grid-cols-1 gap-10 border-t border-[var(--border)] py-20 lg:grid-cols-[1fr_1.6fr] lg:gap-16 lg:py-28">
            <motion.div {...fadeUp} className="lg:sticky lg:top-28 lg:self-start">
              <LandingHeading title={t("faqTitle")} />
            </motion.div>
            <motion.div {...fadeUp} className="border-t border-[var(--border)]">
              {[
                [t("faq1Q"), t("faq1A")],
                [t("faq3Q"), t("faq3A")],
                [t("faq4Q"), t("faq4A")],
              ].map(([q, a]) => (
                <details key={q} className="group border-b border-[var(--border)]">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 break-words py-6 font-display text-lg font-extrabold tracking-tight marker:hidden [&::-webkit-details-marker]:hidden">
                    {q}
                    <Plus size={20} aria-hidden className="shrink-0 text-[var(--accent)] transition-transform duration-300 group-open:rotate-45" />
                  </summary>
                  <p className="faq-answer max-w-2xl pb-6 font-medium leading-relaxed text-[var(--dim)]">{a}</p>
                </details>
              ))}
            </motion.div>
          </section>
        </div>
      </main>

      <footer className="border-t border-[var(--border)] bg-[var(--footer-bg)] text-[var(--footer-text)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-10 pb-safe sm:px-6">
          <Logo size={44} />
          <span className="ms-auto flex gap-6">
            <button type="button" className="min-h-11 rounded-full border border-transparent px-4 font-bold text-[var(--footer-link)] transition duration-200 hover:border-[var(--footer-border)] hover:text-[var(--footer-link-hover)] active:scale-[0.98]" onClick={() => go({ name: "login" })}>{t("login")}</button>
            <button type="button" className="min-h-11 rounded-full border border-transparent px-4 font-bold text-[var(--footer-link)] transition duration-200 hover:border-[var(--footer-border)] hover:text-[var(--footer-link-hover)] active:scale-[0.98]" onClick={() => go({ name: "signup" })}>{t("signUp")}</button>
          </span>
        </div>
      </footer>
    </div>
  );
}

/* -------------------------------- Auth ---------------------------------
   Login, Sign Up and Forgot/Reset share one editorial composition:
   a warm beige-tint (Light) / deep-forest (Dark) visual field with two
   overlapping angled crops of repair photography — the
   micro-soldering motherboard close-up and the layered phone
   internals — an oversized ghost wordmark and a short two-line
   headline, beside an open, card-less form column with hairline
   underline fields. No bordered cards, no italic serif quote. */

function AuthShell({
  title, sub, index, children, go,
}: {
  title: string; sub: string; index: string; children: ReactNode; go: (r: Route) => void;
}) {
  const { t } = useI18n();
  /* Switching between auth pages (e.g. from the bottom of Sign Up)
     must land at the top of the new page, not part-scrolled into
     the visual field; scroll anchoring would otherwise hold the
     old position across the fly-through swap. */
  useEffect(() => {
    const toTop = () => {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      document.scrollingElement?.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      document
        .querySelector("[data-generated-space-root]")
        ?.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    };
    toTop();
    const raf = requestAnimationFrame(toTop);
    /* The fly-through scroll lock can restore the previous page's
       scroll position when it lifts; re-assert the top just after
       the flight ends (540ms mobile / 620ms desktop). */
    const timer = window.setTimeout(toTop, 680);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div className="relative min-h-screen overflow-x-clip bg-[var(--bg)] [overflow-anchor:none] lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(430px,0.95fr)]">
      {/* Visual field */}
      <div className="relative h-[320px] overflow-hidden bg-[var(--auth-visual-bg)] text-[var(--auth-visual-text)] sm:h-[380px] lg:sticky lg:top-0 lg:h-screen">
        <span
          aria-hidden
          className="auth-ghost-word pointer-events-none absolute -top-4 end-0 select-none font-display text-[26vw] font-extrabold leading-none tracking-tighter lg:text-[11.5rem]"
        >
          FixMe
        </span>
        {/* Main crop: motherboard micro-soldering, angled end edge,
            melting into the field at the bottom. */}
        <div className="auth-main-photo absolute start-0 top-[20%] h-[58%] w-[88%] overflow-hidden lg:top-[15%] lg:h-[61%] lg:w-[86%]">
          <img
            src={repairCloseup}
            alt=""
            aria-hidden
            className="auth-photo-drift h-full w-full object-cover object-[42%_50%]"
          />
          <div
            aria-hidden
            className="absolute inset-0"
            style={{ background: "linear-gradient(to top, var(--auth-visual-bg) 0%, transparent 36%)" }}
          />
        </div>
        {/* Second crop: layered internals, overlapping the first. */}
        <img
          src={phoneLayers}
          alt=""
          aria-hidden
          className="auth-layers-photo absolute bottom-[12%] end-[5%] aspect-[3/4] w-[27%] max-w-[190px] -rotate-2 border-[6px] border-[var(--auth-frame)] object-cover object-[50%_36%] lg:bottom-[14%] lg:w-[30%]"
        />
        {/* Masthead */}
        <div className="absolute inset-x-0 top-0 flex items-center gap-3 px-6 pt-[max(1.25rem,env(safe-area-inset-top))] lg:px-10 lg:pt-8">
          <button
            type="button"
            onClick={() => go({ name: "landing" })}
            aria-label="FixMe"
            className="flex items-center gap-2.5"
          >
            <Logo size={46} />
            <span aria-hidden className="font-display text-2xl font-extrabold tracking-tight">
              Fix<span className="text-[var(--auth-accent)]">Me</span>
            </span>
          </button>
          <span aria-hidden className="ms-auto font-display text-sm font-bold tracking-[0.22em] text-[var(--auth-visual-dim)]">
            {index} / 03
          </span>
        </div>
        {/* Headline over the negative space */}
        <div className="absolute bottom-0 start-0 max-w-[72%] px-6 pb-5 lg:max-w-[78%] lg:px-10 lg:pb-10">
          <span aria-hidden className="mb-3 block h-1.5 w-14 bg-[var(--forest)] lg:mb-4" />
          <p className="font-display text-4xl font-extrabold leading-[0.98] tracking-tight sm:text-5xl lg:text-[4.3rem]">
            <span className="block">{t("authHeadline1")}</span>
            <span className="block text-[var(--auth-accent)]">{t("authHeadline2")}</span>
          </p>
          <p className="mt-3 hidden text-base font-semibold text-[var(--auth-visual-dim)] sm:block">
            {t("authTagline")}
          </p>
        </div>
      </div>

      {/* Form column — open ground, no card */}
      <main className="relative flex flex-col px-6 pb-12 pt-6 sm:px-10 lg:px-16 lg:pb-16 lg:pt-8 xl:px-24">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => go({ name: "landing" })}
            className="group inline-flex items-center gap-1.5 text-sm font-extrabold text-[var(--dim)] transition-colors hover:text-[var(--accent)]"
          >
            <ArrowLeft size={16} aria-hidden className="transition-transform group-hover:-translate-x-0.5 rtl:rotate-180 rtl:group-hover:translate-x-0.5" />
            {t("backToFixMe")}
          </button>
          <PreferenceControls variant="flat" />
        </div>
        <div className="mx-auto w-full max-w-[460px] lg:my-auto lg:py-14">
          <div className="auth-rise mt-10 lg:mt-0">
            <h1 className="font-display text-[42px] font-extrabold leading-[1.02] tracking-tight sm:text-6xl">
              {title}
            </h1>
            <p className="mt-3 max-w-md text-base font-medium text-[var(--dim)]">{sub}</p>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

/* Hairline underline field: icon and label take the accent colour
   on focus while a vibrant-orange rule draws itself along the line. */
function AuthField({
  label, icon, hint, ...props
}: { label: string; icon: ReactNode; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="group block">
      <span className="mb-0.5 block text-[13px] font-extrabold tracking-[0.04em] text-[var(--dim)] transition-colors group-focus-within:text-[var(--accent)]">
        {label}
      </span>
      <span className="relative flex items-center gap-3 border-b-[1.5px] border-[var(--auth-input-line)]">
        <span aria-hidden className="shrink-0 text-[var(--dim)] transition-colors group-focus-within:text-[var(--accent)]">
          {icon}
        </span>
        <input
          {...props}
          className="min-w-0 flex-1 bg-transparent py-3 text-base font-semibold text-[var(--text)] outline-none placeholder:font-medium placeholder:text-[var(--dim)] focus-visible:outline-none"
        />
        <span
          aria-hidden
          className="absolute -bottom-[1.5px] start-0 h-[2.5px] w-full origin-left scale-x-0 bg-[var(--orange)] transition-transform duration-300 ease-out group-focus-within:scale-x-100 rtl:origin-right"
        />
      </span>
      {hint && <span className="mt-1.5 block text-xs font-medium text-[var(--dim)]">{hint}</span>}
    </label>
  );
}

function AuthPasswordField({
  label, hint, ...props
}: { label: string; hint?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <div className="group">
      <label
        htmlFor={id}
        className="mb-0.5 block text-[13px] font-extrabold tracking-[0.04em] text-[var(--dim)] transition-colors group-focus-within:text-[var(--accent)]"
      >
        {label}
      </label>
      <div className="relative flex items-center gap-3 border-b-[1.5px] border-[var(--auth-input-line)]">
        <span aria-hidden className="shrink-0 text-[var(--dim)] transition-colors group-focus-within:text-[var(--accent)]">
          <Lock size={18} aria-hidden />
        </span>
        <input
          {...props}
          id={id}
          type={show ? "text" : "password"}
          className="min-w-0 flex-1 bg-transparent py-3 text-base font-semibold text-[var(--text)] outline-none placeholder:font-medium placeholder:text-[var(--dim)] focus-visible:outline-none"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? t("hidePassword") : t("showPassword")}
          aria-pressed={show}
          className="shrink-0 px-1 text-[var(--dim)] transition-colors hover:text-[var(--accent)]"
        >
          {show ? <EyeOff size={19} aria-hidden /> : <Eye size={19} aria-hidden />}
        </button>
        <span
          aria-hidden
          className="absolute -bottom-[1.5px] start-0 h-[2.5px] w-full origin-left scale-x-0 bg-[var(--orange)] transition-transform duration-300 ease-out group-focus-within:scale-x-100 rtl:origin-right"
        />
      </div>
      {hint && <span className="mt-1.5 block text-xs font-medium text-[var(--dim)]">{hint}</span>}
    </div>
  );
}

/* Premium submit: vibrant-orange pill with forest-ink type, a forest
   fill sweeps up on hover and the arrow steps out, over a soft
   orange shadow shared with every primary action. */
function AuthButton({
  children, disabled, type = "submit", onClick,
}: {
  children: ReactNode; disabled?: boolean; type?: "button" | "submit"; onClick?: () => void;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="group relative flex min-h-[58px] w-full items-center justify-between gap-4 overflow-hidden rounded-full border border-transparent bg-[var(--cta)] px-7 text-start text-base font-extrabold text-[var(--cta-text)] shadow-[var(--btn-cta-shadow)] transition duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[var(--btn-cta-shadow-hover)] active:translate-y-0 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0"
    >
      <span
        aria-hidden
        className="absolute inset-0 origin-bottom scale-y-0 bg-[var(--text)] transition-transform duration-300 ease-out group-hover:scale-y-100 group-disabled:scale-y-0"
      />
      <span className="relative transition-colors duration-300 group-hover:text-[var(--bg)]">{children}</span>
      <span
        aria-hidden
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-current transition-colors duration-300 group-hover:text-[var(--bg)]"
      >
        <ArrowUpRight
          size={17}
          aria-hidden
          className="transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5"
        />
      </span>
    </button>
  );
}

/* Bottom switch row: hairline rule, quiet prompt, accent link. */
function AuthSwitch({ prompt, action, onClick }: { prompt: string; action: string; onClick: () => void }) {
  return (
    <div
      className="auth-rise mt-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--border)] pt-6"
      style={{ animationDelay: "160ms" }}
    >
      <span className="text-sm font-medium text-[var(--dim)]">{prompt}</span>
      <button
        type="button"
        onClick={onClick}
        className="group inline-flex items-center gap-1 text-sm font-extrabold text-[var(--accent)] underline-offset-4 hover:underline"
      >
        {action}
        <ArrowUpRight size={15} aria-hidden className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />
      </button>
    </div>
  );
}

function Login({ go, toast, onLogin }: { go: (r: Route) => void; toast: (m: string) => void; onLogin: (id: number, token: string) => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useAct((a: { email: string; password: string }) => api.login(a), toast);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password }, { onSuccess: (r) => { toast(t("welcomeBack")); onLogin(r.userId, r.token); } });
  };
  return (
    <AuthShell title={t("loginTitle")} sub={t("loginSub")} index="01" go={go}>
      <form onSubmit={submit} className="auth-rise mt-10 space-y-6" style={{ animationDelay: "80ms" }}>
        <AuthField
          label={t("email")}
          icon={<Mail size={18} aria-hidden />}
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
        />
        <div>
          <AuthPasswordField
            label={t("password")}
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("yourPassword")}
          />
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              className="text-sm font-bold text-[var(--dim)] underline-offset-4 transition-colors hover:text-[var(--accent)] hover:underline"
              onClick={() => go({ name: "forgot" })}
            >
              {t("forgotPassword")}
            </button>
          </div>
        </div>
        <AuthButton disabled={login.isPending}>{login.isPending ? t("loggingIn") : t("login")}</AuthButton>
      </form>
      <AuthSwitch prompt={t("newToFixMe")} action={t("createAccount")} onClick={() => go({ name: "signup" })} />
    </AuthShell>
  );
}

function Signup({ go, toast, onLogin }: { go: (r: Route) => void; toast: (m: string) => void; onLogin: (id: number, token: string) => void }) {
  const { t } = useI18n();
  const [role, setRole] = useState<"customer" | "technician">("customer");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [location, setLocation] = useState("");
  const signup = useAct((a: { name: string; email: string; password: string; role: "customer" | "technician"; location: string }) => api.signup(a), toast);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    signup.mutate({ name, email, password, role, location }, {
      onSuccess: (r) => { toast(role === "technician" ? t("accountCreatedTech") : t("accountCreatedCustomer")); onLogin(r.userId, r.token); },
    });
  };
  return (
    <AuthShell title={t("signupTitle")} sub={t("signupSub")} index="02" go={go}>
      <div
        className="auth-rise mt-9 grid grid-cols-2 border-y-[1.5px] border-[var(--auth-input-line)]"
        style={{ animationDelay: "60ms" }}
        role="radiogroup"
        aria-label={t("accountType")}
      >
        {([
          { r: "customer" as const, icon: <Smartphone size={21} aria-hidden />, label: t("role.customer"), d: t("customerDesc") },
          { r: "technician" as const, icon: <Wrench size={21} aria-hidden />, label: t("role.technician"), d: t("technicianDesc") },
        ]).map((o, i) => (
          <button
            key={o.r}
            type="button"
            role="radio"
            aria-checked={role === o.r}
            onClick={() => setRole(o.r)}
            className={`relative min-w-0 px-4 py-5 text-start transition-colors duration-200 ${i === 0 ? "border-e border-[var(--border)]" : ""} ${role === o.r ? "bg-[var(--surface-alt)]/70" : "hover:bg-[var(--surface-alt)]/40"}`}
          >
            <span
              aria-hidden
              className={`absolute -top-[1.5px] start-0 h-[3px] bg-[var(--forest)] transition-all duration-300 ${role === o.r ? "w-full" : "w-0"}`}
            />
            <span className="flex items-center justify-between">
              <span className={role === o.r ? "text-[var(--accent)]" : "text-[var(--dim)]"}>{o.icon}</span>
              {role === o.r && <Check size={17} aria-hidden className="text-[var(--accent)]" />}
            </span>
            <span className="mt-3 block break-words font-display text-lg font-extrabold tracking-tight">{o.label}</span>
            <span className="mt-0.5 block text-xs font-medium leading-snug text-[var(--dim)]">{o.d}</span>
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="auth-rise mt-8 space-y-6" style={{ animationDelay: "120ms" }}>
        <AuthField
          label={t("fullName")}
          icon={<User size={18} aria-hidden />}
          required
          minLength={2}
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("yourName")}
        />
        <AuthField
          label={t("email")}
          icon={<Mail size={18} aria-hidden />}
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
        />
        <AuthPasswordField
          label={t("password")}
          hint={t("passwordHint6")}
          required
          minLength={6}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("choosePassword")}
        />
        <AuthField
          label={role === "technician" ? t("serviceArea") : t("yourArea")}
          icon={<MapPin size={18} aria-hidden />}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder={t("areaPlaceholder")}
        />
        <AuthButton disabled={signup.isPending}>
          {signup.isPending ? t("creatingAccount") : role === "technician" ? t("createTechnicianBtn") : t("createCustomerBtn")}
        </AuthButton>
      </form>
      <AuthSwitch prompt={t("alreadyAccount")} action={t("login")} onClick={() => go({ name: "login" })} />
    </AuthShell>
  );
}

function Forgot({ go, toast }: { go: (r: Route) => void; toast: (m: string) => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const forgot = useAct((a: { email: string }) => api.forgotPassword(a), toast);
  const reset = useAct(
    (a: { email: string; resetToken: string; newPassword: string }) => api.resetPassword(a),
    toast,
  );
  return (
    <AuthShell title={t("forgotTitle")} sub={t("forgotSub")} index="03" go={go}>
      {!resetToken && !done && (
        <form
          className="auth-rise mt-10 space-y-6"
          style={{ animationDelay: "80ms" }}
          onSubmit={(e) => {
            e.preventDefault();
            forgot.mutate({ email }, {
              onSuccess: (r) => {
                setMessage(translateServerMessage(r.message));
                if (r.resetToken) { setResetToken(r.resetToken); setCode(r.resetToken); }
              },
            });
          }}
        >
          <AuthField
            label={t("email")}
            icon={<Mail size={18} aria-hidden />}
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@email.com"
          />
          <AuthButton disabled={forgot.isPending}>{forgot.isPending ? t("checking") : t("getResetCode")}</AuthButton>
        </form>
      )}
      {message && !done && (
        <p role="status" className="auth-rise mt-6 border-s-[3px] border-[var(--orange)] bg-[var(--surface-alt)] px-4 py-3 text-sm font-semibold">
          {message}
        </p>
      )}
      {resetToken && !done && (
        <form
          className="auth-rise mt-8 space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (newPassword.length < 6) { setError(t("errPasswordShort")); return; }
            if (newPassword !== confirm) { setError(t("errPasswordMismatch")); return; }
            setError("");
            reset.mutate({ email, resetToken: code.trim(), newPassword }, {
              onSuccess: () => { setDone(true); toast(t("toastPasswordReset")); },
            });
          }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-y-[1.5px] border-[var(--auth-input-line)] py-4">
            <span className="text-sm font-medium text-[var(--dim)]">{t("yourResetCode")}</span>
            <strong className="break-all text-end font-mono text-xl font-bold tracking-[0.16em]">{resetToken}</strong>
          </div>
          <AuthField
            label={t("resetCode")}
            icon={<KeyRound size={18} aria-hidden />}
            required
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t("pasteCode")}
          />
          <AuthPasswordField
            label={t("newPassword")}
            hint={t("passwordHint6")}
            required
            minLength={6}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder={t("chooseNewPassword")}
          />
          <AuthPasswordField
            label={t("confirmNewPassword")}
            required
            minLength={6}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder={t("repeatNewPassword")}
          />
          {error && (
            <p role="alert" className="border-s-[3px] border-[var(--bad)] bg-[var(--error-bg)] px-4 py-3 text-sm font-bold text-[var(--bad)]">
              {error}
            </p>
          )}
          <AuthButton disabled={reset.isPending}>{reset.isPending ? t("resetting") : t("setNewPassword")}</AuthButton>
        </form>
      )}
      {done && (
        <div className="auth-rise mt-8 space-y-6">
          <p role="status" className="flex items-start gap-3 border-s-[3px] border-[var(--good)] bg-[var(--surface-alt)] px-4 py-3 text-sm font-bold">
            <CheckCircle2 size={19} aria-hidden className="mt-0.5 shrink-0 text-[var(--good)]" />
            {t("passwordResetDone")}
          </p>
          <AuthButton type="button" onClick={() => go({ name: "login" })}>{t("goToLogin")}</AuthButton>
        </div>
      )}
      <div className="auth-rise mt-10 border-t border-[var(--border)] pt-6" style={{ animationDelay: "160ms" }}>
        <button
          type="button"
          className="group inline-flex items-center gap-1.5 text-sm font-extrabold text-[var(--accent)] underline-offset-4 hover:underline"
          onClick={() => go({ name: "login" })}
        >
          <ArrowLeft size={15} aria-hidden className="transition-transform group-hover:-translate-x-0.5 rtl:rotate-180 rtl:group-hover:translate-x-0.5" />
          {t("backToLogin")}
        </button>
      </div>
    </AuthShell>
  );
}

/* --------------------------- Shared pieces ----------------------------- */

function RequestRow({ ctx, req, showCustomer }: { ctx: Ctx; req: ReqT; showCustomer?: boolean }) {
  const quotes = ctx.data.quotes.filter((q) => q.requestId === req.id && q.status === "pending");
  const customer = ctx.data.users.find((u) => u.id === req.customerId);
  return (
    <button
      type="button"
      onClick={() => ctx.go({ name: "request", requestId: req.id })}
      className="flex w-full items-center gap-3 rounded-[var(--radius)] border-[1.5px] border-[var(--border)] bg-[var(--surface)] p-4 text-start transition duration-200 ease-out hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-[var(--card-shadow-hover)] active:scale-[0.995]"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius)] bg-[var(--forest)] text-[var(--on-forest)]">{deviceIcon(req.category)}</span>
      <span className="min-w-0 flex-1">
        <span className="block break-words font-bold leading-snug">{[req.brand, req.model].filter(Boolean).join(" ") || req.category} — {req.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-[var(--dim)]">
          <span>{timeAgo(req.createdAt)}</span>
          <span className="inline-flex items-center gap-1"><MapPin size={12} aria-hidden />{req.location || tr("locationNotSet")}</span>
          {showCustomer && customer && <span>{tr("byName", { name: customer.name })}</span>}
          {quotes.length > 0 && <span className="font-bold text-[var(--accent)]">{tp("offer", quotes.length, { price: money(Math.min(...quotes.map((q) => q.price))) })}</span>}
          {req.finalPrice != null && <span className="font-bold text-[var(--good)]">{tr("finalAmount", { price: money(req.finalPrice) })}</span>}
        </span>
      </span>
      <StatusBadge status={req.status} />
      <ChevronRight size={18} aria-hidden className="shrink-0 text-[var(--dim)] rtl:rotate-180" />
    </button>
  );
}

function Timeline({ req }: { req: ReqT }) {
  const steps: Array<{ key: ReqT["status"]; label: string }> = [
    { key: "pending", label: tr("timelineSent") },
    { key: "offers_received", label: tr("timelineOffers") },
    { key: "accepted", label: tr("timelineAccepted") },
    { key: "in_progress", label: tr("timelineInProgress") },
    { key: "completed", label: tr("timelineCompleted") },
  ];
  if (req.status === "cancelled") {
    return <p className="flex items-center gap-2 text-sm font-bold text-[var(--bad)]"><XCircle size={18} aria-hidden /> {tr("requestCancelled")}</p>;
  }
  const idx = steps.findIndex((s) => s.key === req.status);
  return (
    <ol className="flex flex-wrap items-center gap-y-2" aria-label={tr("repairProgress", { status: tr(`status.${req.status}`) })}>
      {steps.map((s, i) => (
        <li key={s.key} className="flex items-center">
          <span className={`flex items-center gap-1.5 text-xs font-bold ${i <= idx ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] ${i < idx ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]" : i === idx ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)]"}`}>
              {i < idx ? <Check size={13} aria-hidden /> : i + 1}
            </span>
            <span className="hidden sm:inline">{s.label}</span>
          </span>
          {i < steps.length - 1 && <span aria-hidden className={`mx-2 h-0.5 w-5 sm:w-8 ${i < idx ? "bg-[var(--accent)]" : "bg-[var(--border)]"}`} />}
        </li>
      ))}
    </ol>
  );
}

function QuoteCard({ ctx, quote, badges, action }: { ctx: Ctx; quote: QuoteT; badges: string[]; action?: ReactNode }) {
  const tech = ctx.data.users.find((u) => u.id === quote.technicianId);
  const r = tech ? avgRating(ctx.data, tech.id) : { avg: 0, count: 0 };
  if (!tech) return null;
  return (
    <article className="flex flex-col rounded-[var(--radius)] border-[1.5px] border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--card-shadow)]">
      <div className="flex flex-wrap gap-1.5">
        {badges.map((b) => (
          <span key={b} className="rounded-full bg-[var(--cta)] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-[var(--cta-text)]">{b}</span>
        ))}
        {quote.status !== "pending" && (
          <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--accent)]">{tr(`quoteStatus.${quote.status}`)}</span>
        )}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Avatar name={tech.name} src={tech.avatarUrl} size={44} />
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 font-extrabold">{tech.name}{tech.verified && <BadgeCheck size={16} className="shrink-0 text-[var(--accent-2)]" aria-label={tr("verifiedTechnician")} />}</h3>
          <p className="flex items-center gap-1 text-xs text-[var(--dim)]"><MapPin size={12} aria-hidden />{tech.location}</p>
        </div>
        <p className="ms-auto text-end">
          <span className="block text-2xl font-extrabold tabular-nums">{money(quote.price)}</span>
          <span className="block text-xs text-[var(--dim)]">{tr("quotedPrice")}</span>
        </p>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-y border-[var(--border)] py-3 text-sm">
        <div><dt className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{tr("turnaround")}</dt><dd className="mt-0.5 flex items-center gap-1 font-bold"><Clock size={14} aria-hidden />{daysLabel(quote.etaDays)}</dd></div>
        <div><dt className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{tr("rating")}</dt><dd className="mt-0.5 flex items-center gap-1.5"><Stars value={r.avg} />{r.count ? `${num(r.avg)} (${r.count})` : tr("noReviewsYet")}</dd></div>
        <div className="col-span-2"><dt className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{tr("whatsIncluded")}</dt><dd className="mt-0.5">{quote.includes || tr("askTechnician")}</dd></div>
      </dl>
      <p className="mt-3 flex-1 text-sm text-[var(--dim)]">“{quote.message}”</p>
      <p className="mt-2 text-xs text-[var(--dim)]">{tr("sentAgo", { time: timeAgo(quote.createdAt) })}</p>
      {action && <div className="mt-4">{action}</div>}
    </article>
  );
}

function quoteBadges(ctx: Ctx, quotes: QuoteT[], q: QuoteT): string[] {
  const badges: string[] = [];
  if (quotes.length > 1 && q.price === Math.min(...quotes.map((x) => x.price))) badges.push(tr("lowestPrice"));
  if (quotes.length > 1 && q.etaDays === Math.min(...quotes.map((x) => x.etaDays))) badges.push(tr("fastest"));
  const rated = quotes.map((x) => ({ id: x.id, avg: avgRating(ctx.data, x.technicianId).avg }));
  const best = Math.max(...rated.map((x) => x.avg));
  if (quotes.length > 1 && best > 0 && avgRating(ctx.data, q.technicianId).avg === best) badges.push(tr("bestRated"));
  return badges;
}

/* ------------------------------ Customer ------------------------------- */

function CustomerHome({ ctx }: { ctx: Ctx }) {
  const { t, tp } = useI18n();
  const mine = ctx.data.requests.filter((r) => r.customerId === ctx.me.id);
  const active = mine.filter((r) => !["completed", "cancelled"].includes(r.status));
  const offers = ctx.data.quotes.filter((q) => q.status === "pending" && mine.some((r) => r.id === q.requestId));
  const recentQuotes = [...offers].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  return (
    <div className="space-y-8">
      <section className="relative flex flex-wrap items-center gap-4 overflow-hidden rounded-[var(--radius)] border-[1.5px] border-[var(--border-strong)] bg-[var(--panel-mid)] p-6 pr-28 text-[var(--panel-text)] shadow-[var(--card-shadow)] sm:p-8 sm:pr-36 lg:pr-8">
        <div className="min-w-[220px] flex-1">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">{t("welcomeBackName", { name: ctx.me.name.split(" ")[0] ?? "" })}</h1>
          <p className="mt-1 text-sm font-medium text-[var(--panel-dim)]">
            {offers.length > 0
              ? tp("quotesWaiting", offers.length)
              : active.length > 0
                ? tp("repairsInMotion", active.length)
                : t("noActiveRepairsMsg")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => ctx.go({ name: "new-request" })} className="btn-sheen inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-transparent bg-[var(--orange)] px-6 py-2.5 text-sm font-extrabold text-[var(--on-orange)] shadow-[var(--btn-cta-shadow)] transition duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[var(--btn-cta-shadow-hover)] active:translate-y-0 active:scale-[0.98]"><Plus size={17} aria-hidden /> {t("newRepairRequest")}</button>
          <button type="button" onClick={() => ctx.go({ name: "assistant" })} className="inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-[var(--panel-outline)] bg-transparent px-6 py-2 text-sm font-extrabold text-[var(--panel-text)] transition duration-200 ease-out hover:-translate-y-0.5 hover:bg-[var(--panel-btn-hover)] active:translate-y-0 active:scale-[0.98]">
            <Sparkles size={17} aria-hidden /> {t("askFix")}
          </button>
        </div>
      </section>

      <section aria-label={t("quickActions")} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { icon: <Sparkles size={20} aria-hidden />, label: t("qaAssistant"), d: t("qaAssistantDesc"), r: "assistant" },
          { icon: <Plus size={20} aria-hidden />, label: t("qaNew"), d: t("qaNewDesc"), r: "new-request" },
          { icon: <MapPin size={20} aria-hidden />, label: t("qaTechs"), d: t("qaTechsDesc"), r: "technicians" },
          { icon: <ClipboardList size={20} aria-hidden />, label: t("qaCompare"), d: t("waitingCount", { n: offers.length }), r: "compare" },
        ].map((a) => (
          <button key={a.r} type="button" onClick={() => ctx.go({ name: a.r })}
            className="h-full min-w-0 rounded-[var(--radius)] border-[1.5px] border-[var(--border)] bg-[var(--surface)] p-4 text-start transition duration-200 ease-out hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-[var(--card-shadow-hover)]">
            <span className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] bg-[var(--forest)] text-[var(--on-forest)]">{a.icon}</span>
            <span className="mt-2 block break-words font-extrabold leading-snug">{a.label}</span>
            <span className="block text-xs text-[var(--dim)]">{a.d}</span>
          </button>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.5fr_1fr]">
        <section>
          <SectionTitle>{t("activeRequests")}</SectionTitle>
          {active.length === 0 ? (
            <Empty icon={<Wrench size={28} aria-hidden />} title={t("nothingWorkshop")}
              body={t("nothingWorkshopBody")}
              action={<Btn variant="cta" onClick={() => ctx.go({ name: "new-request" })}>{t("requestRepair")}</Btn>} />
          ) : (
            <div className="space-y-3">{active.map((r) => <RequestRow key={r.id} ctx={ctx} req={r} />)}</div>
          )}
        </section>
        <section>
          <SectionTitle>{t("recentActivity")}</SectionTitle>
          {recentQuotes.length === 0 ? (
            <p className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--dim)]">{t("activityEmpty")}</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
              {recentQuotes.map((q) => {
                const tech = ctx.data.users.find((u) => u.id === q.technicianId);
                const req = mine.find((r) => r.id === q.requestId);
                return (
                  <li key={q.id}>
                    <button type="button" onClick={() => ctx.go({ name: "compare", requestId: q.requestId })} className="flex w-full items-center gap-3 p-4 text-start hover:bg-[var(--surface-alt)]/50">
                      <Bell size={17} aria-hidden className="shrink-0 text-[var(--accent-2)]" />
                      <span className="min-w-0 flex-1 text-sm">
                        {t("activityQuoted", { tech: tech?.name ?? "", price: money(q.price), device: `${req?.brand ?? ""} ${req?.model ?? ""}`.trim() })}
                        <span className="block text-xs text-[var(--dim)]">{timeAgo(q.createdAt)}</span>
                      </span>
                      <ChevronRight size={16} aria-hidden className="text-[var(--dim)] rtl:rotate-180" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
            <p className="flex items-center gap-2 font-bold"><DollarSign size={16} aria-hidden className="text-[var(--accent)]" /> {t("estimatesVsFinal")}</p>
            <p className="mt-1 text-[var(--dim)]">{t("estimatesVsFinalBody")}</p>
          </div>
        </section>
      </div>
    </div>
  );
}

type ChatMsg = { role: "user" | "assistant"; content: string };
type AssistantResult = ApiResponse<typeof api, "assistantChat">;

function Assistant({ ctx }: { ctx: Ctx }) {
  const { t, lang } = useI18n();
  const [messages, setMessages] = useState<ChatMsg[]>([
    { role: "assistant", content: t("assistantGreeting") },
  ]);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<AssistantResult | null>(null);
  const [state, setState] = useState<FixpertState>("idle");
  const scrollRef = useRef<HTMLDivElement>(null);
  const chat = useAct((a: { messages: ChatMsg[]; language: "en" | "fr" | "ar" }) => api.assistantChat(a), ctx.toast);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, chat.isPending]);

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || chat.isPending) return;
    const next: ChatMsg[] = [...messages, { role: "user", content: trimmed }];
    setMessages(next);
    setInput("");
    setState("thinking");
    chat.mutate({ messages: next.slice(-12), language: lang }, {
      onSuccess: (r) => {
        setResult(r);
        setMessages((m) => [...m, { role: "assistant", content: r.reply }]);
        setState(r.needsMoreInfo ? "needs-info" : r.requestDraft ? "success" : "responding");
      },
      onError: () => setState("needs-info"),
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr]">
      <aside className="overflow-hidden rounded-[var(--radius)] border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] text-center shadow-[var(--card-shadow)] lg:sticky lg:top-24 lg:self-start">
        <div className="p-5">
        <h1 className="px-12 font-display text-2xl font-extrabold tracking-tight lg:px-0">{t("fixAssistantTitle")}</h1>
        <p className="mt-1 text-sm text-[var(--dim)]" role="status">
          {state === "thinking" ? t("stateThinking") : state === "needs-info" ? t("stateNeedsInfo") : state === "success" ? t("stateSuccess") : state === "responding" ? t("stateResponding") : t("stateIdle")}
        </p>
        <p className="mt-4 rounded-[var(--radius)] bg-[var(--surface-alt)] p-3 pr-32 text-start text-xs text-[var(--dim)] sm:pr-3">
          {t("assistantDisclaimer")}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {[t("suggestion1"), t("suggestion2"), t("suggestion3")].map((p) => (
            <button key={p} type="button" onClick={() => send(p)} className="min-h-11 rounded-full border-[1.5px] border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs font-bold transition duration-200 ease-out hover:-translate-y-px hover:border-[var(--accent)] hover:bg-[var(--surface-alt)] active:translate-y-0 active:scale-[0.98]">{p}</button>
          ))}
        </div>
        </div>
      </aside>

      <section className="flex min-h-[520px] flex-col rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
        <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5" aria-live="polite">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <p className={`max-w-[85%] whitespace-pre-wrap rounded-[var(--radius)] px-4 py-3 text-[15px] ${m.role === "user" ? "rounded-ee-none bg-[var(--text)] text-[var(--bg)]" : "rounded-es-none bg-[var(--surface-alt)]"}`}>
                {m.content}
              </p>
            </div>
          ))}
          {chat.isPending && (
            <p className="flex items-center gap-1.5 text-sm text-[var(--dim)]" role="status">
              {t("fixThinking")}
              <span className="fix-dot inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent-2)]" />
              <span className="fix-dot fix-dot-2 inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent-2)]" />
              <span className="fix-dot fix-dot-3 inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent-2)]" />
            </p>
          )}
          {result && !chat.isPending && (result.possibleCauses.length > 0 || result.estimateLow != null || result.requestDraft) && (
            <div className="rounded-[var(--radius)] border border-[var(--border)] p-4">
              {result.possibleCauses.length > 0 && (
                <>
                  <h2 className="text-sm font-extrabold uppercase tracking-wide text-[var(--accent)]">{t("possibleCauses")}</h2>
                  <ul className="mt-2 space-y-1.5 text-sm">
                    {result.possibleCauses.map((c) => <li key={c} className="flex gap-2"><Wrench size={15} aria-hidden className="mt-0.5 shrink-0 text-[var(--accent-2)]" />{c}</li>)}
                  </ul>
                </>
              )}
              {result.estimateLow != null && result.estimateHigh != null && (
                <p className="mt-4 rounded-[var(--radius)] bg-[var(--surface-alt)] p-3 text-sm">
                  <span className="block text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{t("estimatedRange")}</span>
                  <span className="text-2xl font-extrabold tabular-nums">{money(Math.round(result.estimateLow))}–{money(Math.round(result.estimateHigh))}</span>
                  <span className="block text-xs text-[var(--dim)]">{t("estimateDisclaimer")}</span>
                </p>
              )}
              {result.followUpQuestions.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {result.followUpQuestions.map((q) => (
                    <span key={q} className="rounded-full bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-bold text-[var(--accent)]">{q}</span>
                  ))}
                </div>
              )}
              {result.requestDraft && (
                <div className="mt-4 border-t border-[var(--border)] pt-4">
                  <h2 className="text-sm font-extrabold uppercase tracking-wide text-[var(--accent)]">{t("draftRequest")}</h2>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--dim)]">{result.requestDraft}</p>
                  <Btn variant="cta" className="mt-3" onClick={() => {
                    ctx.setPrefill({
                      title: result.deviceGuess ? t("deviceRepairTitle", { device: result.deviceGuess }) : (result.requestDraft.split(/[.!?]/)[0]?.slice(0, 80) || t("repairRequestFallback")),
                      description: result.requestDraft,
                      device: result.deviceGuess,
                      low: result.estimateLow != null ? Math.round(result.estimateLow) : null,
                      high: result.estimateHigh != null ? Math.round(result.estimateHigh) : null,
                    });
                    ctx.go({ name: "new-request" });
                  }}>
                    {t("useDraft")} <ChevronRight size={16} aria-hidden className="rtl:rotate-180" />
                  </Btn>
                </div>
              )}
            </div>
          )}
        </div>
        <form
          className="flex gap-2 border-t border-[var(--border)] p-3 pb-safe"
          onSubmit={(e) => { e.preventDefault(); send(input); }}
        >
          <label className="sr-only" htmlFor="assistant-input">{t("assistantInputLabel")}</label>
          <input id="assistant-input" className={inputCls} value={input} onChange={(e) => setInput(e.target.value)}
            placeholder={t("assistantInputPh")} maxLength={2000} />
          <Btn type="submit" variant="cta" disabled={chat.isPending || !input.trim()}>{t("send")}</Btn>
        </form>
      </section>
    </div>
  );
}

function NewRequest({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const p = ctx.prefill;
  const [category, setCategory] = useState("Phone");
  const [brand, setBrand] = useState(p?.device.split(" ")[0] ?? "");
  const [model, setModel] = useState(p?.device.split(" ").slice(1).join(" ") ?? "");
  const [title, setTitle] = useState(p?.title ?? "");
  const [description, setDescription] = useState(p?.description ?? "");
  const [location, setLocation] = useState(ctx.me.location);
  const [photo, setPhoto] = useState<{ dataBase64: string; mimeType: string; preview: string } | null>(null);
  const [error, setError] = useState("");
  const create = useAct((a: Parameters<typeof api.createRequest>[0]) => api.createRequest(a), ctx.toast, t("toastRequestSubmitted"));

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError(t("errImageFile")); return; }
    const { dataBase64, mimeType } = await fileToBase64(file);
    setPhoto({ dataBase64, mimeType, preview: URL.createObjectURL(file) });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 4) { setError(t("errTitleShort")); return; }
    if (description.trim().length < 10) { setError(t("errDescriptionShort")); return; }
    setError("");
    create.mutate({
      customerId: ctx.me.id, category, brand, model, title, description, location,
      estimateLow: p?.low ?? null, estimateHigh: p?.high ?? null,
      imageBase64: photo?.dataBase64 ?? null, imageMime: photo?.mimeType ?? null,
    }, { onSuccess: (r) => { ctx.setPrefill(null); ctx.go({ name: "request", requestId: r.requestId }); } });
  };

  return (
    <div className="mx-auto max-w-3xl">
      <SectionTitle sub={t("newRequestSub")}>{t("newRequestTitle")}</SectionTitle>
      {p && (
        <p className="mb-4 flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
          <span>{t("prefilledFromChat")}{p.low != null ? t("prefilledEstimate", { range: `${money(p.low)}–${money(p.high)}` }) : ""}{t("editBeforeSubmit")}</span>
        </p>
      )}
      <form onSubmit={submit} className="space-y-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <fieldset>
          <legend className="mb-2 text-sm font-bold">{t("deviceCategory")}</legend>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
                className={`inline-flex items-center gap-1.5 min-h-11 rounded-full border-[1.5px] px-4 py-2 text-sm font-bold transition duration-200 ease-out hover:-translate-y-px active:translate-y-0 active:scale-[0.98] ${category === c ? "border-[var(--accent)] bg-[var(--surface-alt)] text-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent-2)]"}`}>
                {deviceIcon(c, 16)} {t(`category.${c}`)}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("brand")}><input className={inputCls} value={brand} onChange={(e) => setBrand(e.target.value)} placeholder={t("brandPh")} maxLength={60} /></Field>
          <Field label={t("model")}><input className={inputCls} value={model} onChange={(e) => setModel(e.target.value)} placeholder={t("modelPh")} maxLength={80} /></Field>
        </div>
        <Field label={t("problemTitle")}><input className={inputCls} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("problemTitlePh")} maxLength={120} /></Field>
        <Field label={t("whatHappened")} hint={t("whatHappenedHint")}>
          <textarea className={inputCls} required rows={5} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} placeholder={t("descriptionPh")} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("yourLocation")}><input className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t("areaPlaceholder")} maxLength={80} /></Field>
          <Field label={t("photoOptional")}>
            <span className="flex items-center gap-3">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 text-sm font-bold hover:border-[var(--accent-2)]">
                <Camera size={16} aria-hidden /> {photo ? t("changePhoto") : t("addPhoto")}
                <input type="file" accept="image/*" className="sr-only" aria-label={t("attachPhotoLabel")} onChange={(e) => void onPhoto(e.target.files?.[0])} />
              </label>
              {photo && <img src={photo.preview} alt={t("attachedPhotoAlt")} className="h-11 w-11 rounded-[var(--radius)] object-cover" />}
            </span>
          </Field>
        </div>
        {error && <p role="alert" className="rounded-[var(--radius)] bg-[var(--error-bg)] p-3 text-sm font-bold text-[var(--bad)]">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <Btn type="submit" variant="cta" className="px-6 py-3" disabled={create.isPending}>{create.isPending ? t("submitting") : t("submitRequest")}</Btn>
          <Btn variant="ghost" onClick={() => ctx.go({ name: "assistant" })}>{t("askFixFirst")}</Btn>
        </div>
      </form>
    </div>
  );
}

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function Technicians({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [onlyVerified, setOnlyVerified] = useState(false);
  const [selectedTechId, setSelectedTechId] = useState<number | null>(null);
  const [mapDown, setMapDown] = useState(false);
  const [myPos, setMyPos] = useState<{ lat: number; lng: number } | null>(null);
  const [geoMsg, setGeoMsg] = useState("");

  const techs = useMemo(() => {
    let list = ctx.data.users.filter((u) => u.role === "technician" && !u.suspended);
    if (onlyVerified) list = list.filter((u) => u.verified);
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((u) => `${u.name} ${u.location} ${u.specialties}`.toLowerCase().includes(q));
    return list.sort((a, b) => {
      if (myPos && a.lat != null && a.lng != null && b.lat != null && b.lng != null) {
        return distanceKm(myPos, { lat: a.lat, lng: a.lng }) - distanceKm(myPos, { lat: b.lat, lng: b.lng });
      }
      return avgRating(ctx.data, b.id).avg - avgRating(ctx.data, a.id).avg;
    });
  }, [ctx.data, query, onlyVerified, myPos]);

  // Pins are keyed by technician id: placeTechs[i] is the technician behind
  // pin i, so a technician without coordinates never shifts the alignment.
  const placeTechs = techs.filter((t) => t.lat != null && t.lng != null);
  const places = placeTechs.map((t) => ({ label: t.name, lat: t.lat as number, lng: t.lng as number }));
  const selectedPlaceIndex = placeTechs.findIndex((t) => t.id === selectedTechId);

  const useLocation = () => {
    if (!navigator.geolocation) { setGeoMsg(t("geoUnavailable")); return; }
    setGeoMsg(t("geoAsking"));
    navigator.geolocation.getCurrentPosition(
      (pos) => { setMyPos({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setGeoMsg(t("geoSorted")); },
      () => setGeoMsg(t("geoDeclined")),
      { timeout: 8000 },
    );
  };

  return (
    <div>
      <SectionTitle sub={t("techniciansSub")}>{t("techniciansTitle")}</SectionTitle>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">{t("searchTechs")}</span>
          <Search size={17} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
          <input className={`${inputCls} ps-9`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("searchTechsPh")} />
        </label>
        <label className="flex min-h-11 items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-bold">
          <input type="checkbox" checked={onlyVerified} onChange={(e) => setOnlyVerified(e.target.checked)} className="h-4 w-4" />
          {t("verifiedOnly")}
        </label>
        <Btn variant="outline" onClick={useLocation}><Navigation size={16} aria-hidden /> {t("useMyLocation")}</Btn>
      </div>
      {geoMsg && <p role="status" className="mb-3 text-sm text-[var(--dim)]">{geoMsg}</p>}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
          {mapDown ? (
            <div className="flex h-[420px] flex-col items-center justify-center gap-2 p-6 text-center">
              <MapPin size={30} aria-hidden className="text-[var(--accent-2)]" />
              <p className="font-bold">{t("mapUnavailable")}</p>
              <p className="max-w-xs text-sm text-[var(--dim)]">{t("mapUnavailableBody")}</p>
            </div>
          ) : (
            <MapViewer
              places={places}
              selectedIndex={selectedPlaceIndex >= 0 ? selectedPlaceIndex : null}
              onSelectPlace={(i) => setSelectedTechId(i == null ? null : (placeTechs[i]?.id ?? null))}
              onUnavailable={() => setMapDown(true)}
              className="h-[420px] w-full"
              marker={(_place, index, isSelected) =>
                `<span style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${isSelected ? "var(--orange)" : "var(--forest-deep)"};color:${isSelected ? "var(--cta-text)" : "var(--cream)"};font-weight:800;font-size:13px;border:1.5px solid var(--surface)">${index + 1}</span>`}
            />
          )}
        </div>
        <div className="space-y-3">
          {techs.length === 0 && (
            <Empty icon={<Users size={28} aria-hidden />} title={t("noTechsMatch")} body={t("noTechsMatchBody")} />
          )}
          {techs.map((tech) => {
            const r = avgRating(ctx.data, tech.id);
            const services = ctx.data.services.filter((s) => s.technicianId === tech.id && s.active);
            const reviews = ctx.data.reviews.filter((rv) => rv.technicianId === tech.id);
            const isSel = selectedTechId === tech.id;
            const pinIndex = placeTechs.findIndex((pt) => pt.id === tech.id);
            const dist = myPos && tech.lat != null && tech.lng != null ? distanceKm(myPos, { lat: tech.lat, lng: tech.lng }) : null;
            return (
              <article key={tech.id} className={`rounded-[var(--radius)] border bg-[var(--surface)] p-4 transition ${isSel ? "border-[var(--cta)]" : "border-[var(--border)]"}`}>
                <button type="button" className="flex w-full items-center gap-3 text-start" aria-expanded={isSel}
                  onClick={() => setSelectedTechId(isSel ? null : tech.id)}>
                  {pinIndex >= 0 ? (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-extrabold text-[var(--on-accent)]">{pinIndex + 1}</span>
                  ) : (
                    <span aria-label={t("noMapPin")} title={t("noMapPin")} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-alt)] text-[var(--dim)]"><MapPin size={13} aria-hidden /></span>
                  )}
                  <Avatar name={tech.name} src={tech.avatarUrl} size={42} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 font-extrabold">{tech.name}{tech.verified && <BadgeCheck size={15} className="text-[var(--accent-2)]" aria-label={t("verified")} />}</span>
                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--dim)]">
                      <span className="inline-flex items-center gap-1"><MapPin size={12} aria-hidden />{tech.location}</span>
                      {dist != null && <span>{t("kmAway", { dist: num(dist) })}</span>}
                      <span className="inline-flex items-center gap-1"><Stars value={r.avg} size={11} />{r.count ? `${num(r.avg)} (${r.count})` : t("new")}</span>
                    </span>
                  </span>
                  <ChevronRight size={17} aria-hidden className={`shrink-0 text-[var(--dim)] transition rtl:-scale-x-100 ${isSel ? "rotate-90 rtl:rotate-90" : ""}`} />
                </button>
                {isSel && (
                  <div className="mt-3 border-t border-[var(--border)] pt-3">
                    <p className="text-sm text-[var(--dim)]">{tech.bio}</p>
                    <p className="mt-2 flex flex-wrap gap-1.5">
                      {tech.specialties.split(",").filter(Boolean).map((s) => (
                        <span key={s} className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--accent)]">{s.trim()}</span>
                      ))}
                    </p>
                    {services.length > 0 && (
                      <ul className="mt-3 divide-y divide-[var(--border)] text-sm">
                        {services.map((s) => (
                          <li key={s.id} className="flex items-baseline justify-between gap-3 py-2">
                            <span><strong>{s.name}</strong> <span className="text-[var(--dim)]">· {s.deviceTypes}</span></span>
                            <span className="shrink-0 font-bold">{t("fromPrice", { price: money(s.priceFrom) })}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {reviews.slice(0, 2).map((rv) => (
                      <blockquote key={rv.id} className="mt-3 rounded-[var(--radius)] bg-[var(--surface-alt)] p-3 text-sm">
                        <Stars value={rv.rating} /> <span className="text-[var(--dim)]">“{rv.text}”</span>
                      </blockquote>
                    ))}
                    <Btn variant="cta" className="mt-4" onClick={() => ctx.go({ name: "new-request" })}>
                      {t("requestRepair")} <ChevronRight size={16} aria-hidden className="rtl:rotate-180" />
                    </Btn>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Compare({ ctx, initialRequestId }: { ctx: Ctx; initialRequestId?: number }) {
  const { t } = useI18n();
  const mine = ctx.data.requests.filter((r) => r.customerId === ctx.me.id && ["pending", "offers_received"].includes(r.status));
  const withQuotes = mine.filter((r) => ctx.data.quotes.some((q) => q.requestId === r.id && q.status === "pending"));
  const [requestId, setRequestId] = useState<number | null>(initialRequestId ?? withQuotes[0]?.id ?? null);
  const req = ctx.data.requests.find((r) => r.id === requestId) ?? withQuotes[0];
  const quotes = req ? ctx.data.quotes.filter((q) => q.requestId === req.id && q.status === "pending").sort((a, b) => a.price - b.price) : [];
  const accept = useAct((a: Parameters<typeof api.acceptQuote>[0]) => api.acceptQuote(a), ctx.toast, t("toastQuoteAcceptedNotify"));

  return (
    <div>
      <SectionTitle sub={t("compareSub")}>{t("compareTitle")}</SectionTitle>
      {withQuotes.length === 0 ? (
        <Empty icon={<ClipboardList size={28} aria-hidden />} title={t("noQuotesCompare")}
          body={t("noQuotesCompareBody")}
          action={<Btn variant="cta" onClick={() => ctx.go({ name: "new-request" })}>{t("requestRepair")}</Btn>} />
      ) : (
        <>
          <label className="mb-5 block max-w-md">
            <span className="mb-1 block text-sm font-bold">{t("repairRequestLabel")}</span>
            <select className={inputCls} value={req?.id ?? ""} onChange={(e) => setRequestId(Number(e.target.value))} aria-label={t("chooseRequestLabel")}>
              {withQuotes.map((r) => (
                <option key={r.id} value={r.id}>{r.brand} {r.model} — {r.title}</option>
              ))}
            </select>
          </label>
          {req && (
            <p className="mb-4 text-sm text-[var(--dim)]">
              {req.estimateLow != null && t("fixEstimateWas", { range: `${money(req.estimateLow)}–${money(req.estimateHigh)}` })}
              {t("quotesOwnPrices")}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {quotes.map((q) => (
              <QuoteCard key={q.id} ctx={ctx} quote={q} badges={quoteBadges(ctx, quotes, q)}
                action={
                  <Btn variant="cta" className="w-full" disabled={accept.isPending}
                    onClick={() => accept.mutate({ quoteId: q.id }, { onSuccess: () => req && ctx.go({ name: "request", requestId: req.id }) })}>
                    {t("acceptQuote", { price: money(q.price) })}
                  </Btn>
                } />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function MyRequests({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<string>("all");
  const mine = ctx.data.requests.filter((r) => r.customerId === ctx.me.id);
  const shown = filter === "all" ? mine : mine.filter((r) => r.status === filter);
  const filters = ["all", "pending", "offers_received", "accepted", "in_progress", "completed", "cancelled"];
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle sub={t("myRequestsSub")}>{t("myRequestsTitle")}</SectionTitle>
        <Btn variant="cta" onClick={() => ctx.go({ name: "new-request" })}><Plus size={16} aria-hidden /> {t("newRequest")}</Btn>
      </div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t("filterByStatus")}>
        {filters.map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
            className={`min-h-11 rounded-full border-[1.5px] px-4 py-2 text-sm font-extrabold transition duration-200 ease-out hover:-translate-y-px active:translate-y-0 active:scale-[0.98] ${filter === f ? "border-transparent bg-[var(--orange)] text-[var(--on-orange)] shadow-[var(--btn-cta-shadow)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] hover:bg-[var(--surface-alt)]"}`}>
            {f === "all" ? t("all") : tr(`status.${f}`)}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <Empty icon={<FileText size={28} aria-hidden />} title={t("noRequestsHere")}
          body={filter === "all" ? t("noRequestsYet") : t("noRequestsStatus")}
          action={<Btn variant="cta" onClick={() => ctx.go({ name: "new-request" })}>{t("requestRepair")}</Btn>} />
      ) : (
        <div className="space-y-3">{shown.map((r) => <RequestRow key={r.id} ctx={ctx} req={r} />)}</div>
      )}
    </div>
  );
}

function RequestDetail({ ctx, requestId }: { ctx: Ctx; requestId: number }) {
  const { t, tp } = useI18n();
  const req = ctx.data.requests.find((r) => r.id === requestId);
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [reportSubject, setReportSubject] = useState("");
  const [showReport, setShowReport] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const accept = useAct((a: Parameters<typeof api.acceptQuote>[0]) => api.acceptQuote(a), ctx.toast, t("toastQuoteAccepted"));
  const cancel = useAct((a: Parameters<typeof api.cancelRequest>[0]) => api.cancelRequest(a), ctx.toast, t("toastRequestCancelled"));
  const review = useAct((a: Parameters<typeof api.addReview>[0]) => api.addReview(a), ctx.toast, t("toastReviewPublished"));
  const report = useAct((a: Parameters<typeof api.createReport>[0]) => api.createReport(a), ctx.toast, t("toastReportSent"));

  if (!req) {
    return <Empty icon={<FileText size={28} aria-hidden />} title={t("requestNotFound")} body={t("requestNotFoundBody")} action={<Btn onClick={() => ctx.go({ name: ctx.me.role === "customer" ? "requests" : "home" })}>{t("back")}</Btn>} />;
  }
  const quotes = ctx.data.quotes.filter((q) => q.requestId === req.id);
  const pendingQuotes = quotes.filter((q) => q.status === "pending");
  const acceptedQuote = quotes.find((q) => q.id === req.acceptedQuoteId);
  const acceptedTech = acceptedQuote ? ctx.data.users.find((u) => u.id === acceptedQuote.technicianId) : undefined;
  const customer = ctx.data.users.find((u) => u.id === req.customerId);
  const myReview = ctx.data.reviews.find((r) => r.requestId === req.id);
  const isOwner = ctx.me.id === req.customerId;

  return (
    <div className="space-y-6">
      <button type="button" onClick={() => ctx.go({ name: ctx.me.role === "customer" ? "requests" : ctx.me.role === "technician" ? "incoming" : "admin-requests" })}
        className="inline-flex items-center gap-1 text-sm font-bold text-[var(--accent)] hover:underline"><ArrowLeft size={16} aria-hidden className="rtl:rotate-180" /> {t("backToRequests")}</button>

      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          <span className="flex h-14 w-14 items-center justify-center rounded-[var(--radius)] bg-[var(--surface-alt)] text-[var(--accent)]">{deviceIcon(req.category, 28)}</span>
          <div className="min-w-[220px] flex-1">
            <h1 className="text-2xl font-extrabold tracking-tight">{[req.brand, req.model].filter(Boolean).join(" ") || req.category}</h1>
            <p className="font-bold text-[var(--dim)]">{req.title}</p>
            <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-[var(--dim)]">
              <span>{t(`category.${req.category}`)}</span>
              <span className="inline-flex items-center gap-1"><MapPin size={12} aria-hidden />{req.location || t("noLocation")}</span>
              <span>{t("submittedAgo", { time: timeAgo(req.createdAt) })}</span>
              {customer && !isOwner && <span>{t("byName", { name: customer.name })}</span>}
            </p>
          </div>
          <StatusBadge status={req.status} />
        </div>
        <div className="mt-5 border-t border-[var(--border)] pt-4"><Timeline req={req} /></div>
        <p className="mt-4 whitespace-pre-wrap text-[15px]">{req.description}</p>
        {req.imageUrl && <img src={req.imageUrl} alt={t("requestPhotoAlt", { device: `${req.brand} ${req.model}`.trim() })} className="mt-4 max-h-72 rounded-[var(--radius)] object-cover" />}
        <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-[var(--border)] pt-4 text-sm sm:grid-cols-4">
          <div><dt className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{t("assistantEstimateLabel")}</dt><dd className="mt-0.5 font-bold">{req.estimateLow != null ? `${money(req.estimateLow)}–${money(req.estimateHigh)}` : "—"}</dd><dd className="text-xs text-[var(--dim)]">{t("guideOnly")}</dd></div>
          <div><dt className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{t("acceptedQuote")}</dt><dd className="mt-0.5 font-bold">{acceptedQuote ? money(acceptedQuote.price) : "—"}</dd>{acceptedTech && <dd className="text-xs text-[var(--dim)]">{acceptedTech.name}</dd>}</div>
          <div><dt className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{t("finalPrice")}</dt><dd className="mt-0.5 font-bold text-[var(--good)]">{money(req.finalPrice)}</dd><dd className="text-xs text-[var(--dim)]">{t("recordedOnCompletion")}</dd></div>
          <div><dt className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{t("offers")}</dt><dd className="mt-0.5 font-bold">{quotes.length}</dd></div>
        </dl>
        {isOwner && ["pending", "offers_received"].includes(req.status) && (
          <div className="mt-5 flex flex-wrap gap-3">
            {pendingQuotes.length > 0 && <Btn variant="cta" onClick={() => ctx.go({ name: "compare", requestId: req.id })}>{tp("compareQuotes", pendingQuotes.length)}</Btn>}
            {!confirmCancel ? (
              <Btn variant="danger" onClick={() => setConfirmCancel(true)}>{t("cancelRequest")}</Btn>
            ) : (
              <>
                <Btn variant="danger" disabled={cancel.isPending} onClick={() => cancel.mutate({ requestId: req.id })}>{t("yesCancel")}</Btn>
                <Btn variant="ghost" onClick={() => setConfirmCancel(false)}>{t("keepRequest")}</Btn>
              </>
            )}
          </div>
        )}
      </section>

      <section>
        <SectionTitle>{quotes.length ? t("offersCount", { n: quotes.length }) : t("offers")}</SectionTitle>
        {quotes.length === 0 ? (
          <Empty icon={<Clock size={28} aria-hidden />} title={t("waitingQuotes")}
            body={t("waitingQuotesBody")} />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {quotes.map((q) => (
              <QuoteCard key={q.id} ctx={ctx} quote={q} badges={quoteBadges(ctx, pendingQuotes, q)}
                action={isOwner && q.status === "pending" ? (
                  <Btn variant="cta" className="w-full" disabled={accept.isPending} onClick={() => accept.mutate({ quoteId: q.id })}>
                    {t("acceptQuote", { price: money(q.price) })}
                  </Btn>
                ) : undefined} />
            ))}
          </div>
        )}
      </section>

      {isOwner && req.status === "completed" && acceptedTech && !myReview && (
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <SectionTitle sub={t("howWasRepair", { name: acceptedTech.name })}>{t("leaveReview")}</SectionTitle>
          <div className="flex items-center gap-1" role="radiogroup" aria-label={t("yourRating")}>
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} type="button" role="radio" aria-checked={rating === i} aria-label={tp("star", i)} onClick={() => setRating(i)} className="p-1">
                <Star size={28} aria-hidden className={i <= rating ? "fill-[var(--star)] text-[var(--star)]" : "text-[var(--border)]"} />
              </button>
            ))}
          </div>
          <label className="mt-3 block">
            <span className="sr-only">{t("yourReview")}</span>
            <textarea className={inputCls} rows={3} value={reviewText} onChange={(e) => setReviewText(e.target.value)} maxLength={600} placeholder={t("reviewPh")} />
          </label>
          <Btn variant="primary" className="mt-3" disabled={review.isPending}
            onClick={() => review.mutate({ requestId: req.id, customerId: ctx.me.id, technicianId: acceptedTech.id, rating, text: reviewText })}>
            {t("publishReview")}
          </Btn>
        </section>
      )}
      {myReview && (
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <SectionTitle>{t("yourReview")}</SectionTitle>
          <Stars value={myReview.rating} size={18} />
          <p className="mt-2 text-sm text-[var(--dim)]">“{myReview.text}”</p>
        </section>
      )}

      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        {!showReport ? (
          <button type="button" onClick={() => setShowReport(true)} className="flex items-center gap-2 text-sm font-bold text-[var(--dim)] hover:text-[var(--bad)]">
            <Flag size={16} aria-hidden /> {t("reportIssue")}
          </button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); report.mutate({ reporterId: ctx.me.id, subject: reportSubject, detail: t("reportDetail", { id: req.id, device: `${req.brand} ${req.model}`.trim(), title: req.title }) }, { onSuccess: () => { setShowReport(false); setReportSubject(""); } }); }}>
            <Field label={t("whatsIssue")}>
              <input className={inputCls} required minLength={4} value={reportSubject} onChange={(e) => setReportSubject(e.target.value)} placeholder={t("reportPh")} maxLength={120} />
            </Field>
            <div className="mt-3 flex gap-2">
              <Btn type="submit" variant="primary" disabled={report.isPending}>{t("sendReport")}</Btn>
              <Btn variant="ghost" onClick={() => setShowReport(false)}>{t("cancel")}</Btn>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function ProfileForm({ ctx, technician, admin }: { ctx: Ctx; technician?: boolean; admin?: boolean }) {
  const { t, tp } = useI18n();
  const [name, setName] = useState(ctx.me.name);
  const [phone, setPhone] = useState(ctx.me.phone);
  const [location, setLocation] = useState(ctx.me.location);
  const [bio, setBio] = useState(ctx.me.bio);
  const [specialties, setSpecialties] = useState(ctx.me.specialties);
  const [photo, setPhoto] = useState<{ dataBase64: string; mimeType: string; preview: string } | null>(null);
  const [photoError, setPhotoError] = useState("");
  const save = useAct((a: Parameters<typeof api.updateProfile>[0]) => api.updateProfile(a), ctx.toast, t("toastProfileSaved"));
  const savePhoto = useAct(
    (a: Parameters<typeof api.setProfilePhoto>[0]) => api.setProfilePhoto(a),
    ctx.toast,
    t("toastPhotoSaved"),
  );
  const removePhoto = useAct(
    (a: Parameters<typeof api.setProfilePhoto>[0]) => api.setProfilePhoto(a),
    ctx.toast,
    t("toastPhotoRemoved"),
  );
  const r = avgRating(ctx.data, ctx.me.id);

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
      setPhotoError(t("errPhotoType"));
      return;
    }
    if (file.size > 6_000_000) {
      setPhotoError(t("errPhotoSize"));
      return;
    }
    setPhotoError("");
    const { dataBase64, mimeType } = await fileToBase64(file);
    setPhoto({ dataBase64, mimeType, preview: URL.createObjectURL(file) });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="flex flex-wrap items-center gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
        <Avatar name={ctx.me.name} src={photo?.preview ?? ctx.me.avatarUrl} size={64} />
        <div className="min-w-[200px] flex-1">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
            {ctx.me.name}
            {technician && ctx.me.verified && <BadgeCheck size={20} className="text-[var(--accent-2)]" aria-label={t("verifiedTechnician")} />}
          </h1>
          <p className="text-sm text-[var(--dim)]">{t(`role.${ctx.me.role}`)} · {ctx.me.email}</p>
          {technician && (
            <p className="mt-1 flex items-center gap-2 text-sm">
              <Stars value={r.avg} /> {r.count ? tp("reviewsFrom", r.count, { avg: num(r.avg) }) : t("noReviewsYet")}
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${ctx.me.verified ? "bg-[var(--soft-success-bg)] text-[var(--soft-success-text)]" : "bg-[var(--soft-warn-bg)] text-[var(--soft-warn-text)]"}`}>
                {ctx.me.verified ? t("verified") : t("verificationPending")}
              </span>
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm font-bold hover:border-[var(--accent-2)]">
              <Camera size={16} aria-hidden /> {ctx.me.avatarUrl || photo ? t("changePhoto") : t("uploadPhoto")}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" aria-label={t("uploadPhoto")} onChange={(e) => void onPhoto(e.target.files?.[0])} />
            </label>
            {photo && (
              <>
                <Btn variant="primary" disabled={savePhoto.isPending} onClick={() => savePhoto.mutate(
                  { userId: ctx.me.id, imageBase64: photo.dataBase64, imageMime: photo.mimeType },
                  { onSuccess: () => setPhoto(null) },
                )}>{savePhoto.isPending ? t("savingPhoto") : t("savePhoto")}</Btn>
                <Btn variant="ghost" onClick={() => setPhoto(null)}>{t("cancel")}</Btn>
              </>
            )}
            {!photo && ctx.me.avatarUrl && (
              <Btn variant="danger" disabled={removePhoto.isPending} onClick={() => removePhoto.mutate(
                { userId: ctx.me.id, imageBase64: null, imageMime: null },
              )}>{removePhoto.isPending ? t("removing") : t("removePhoto")}</Btn>
            )}
          </div>
          {photo && <p className="mt-2 text-xs text-[var(--dim)]">{t("previewNote")}</p>}
          {photoError && <p role="alert" className="mt-2 text-sm font-bold text-[var(--bad)]">{photoError}</p>}
        </div>
        {technician && !ctx.me.verified && (
          <p className="w-full rounded-[var(--radius)] bg-[var(--warn-box-bg)] p-3 text-sm text-[var(--warn-box-text)]">
            {t("techAwaitingVerification")}
          </p>
        )}
      </section>
      <form
        className="space-y-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
        onSubmit={(e) => { e.preventDefault(); save.mutate({ userId: ctx.me.id, name, phone, location, bio, specialties }); }}
      >
        <SectionTitle>{technician ? t("professionalProfile") : admin ? t("adminProfileSettings") : t("profileSettings")}</SectionTitle>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("fullName")}><input className={inputCls} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
          <Field label={t("phone")}><input className={inputCls} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} placeholder="(512) 555-0100" /></Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("email")} hint={t("signInEmailHint")}><input className={inputCls} type="email" value={ctx.me.email} readOnly aria-readonly="true" /></Field>
          <Field label={t("accountTypeLabel")}><input className={inputCls} value={t(`role.${ctx.me.role}`)} readOnly aria-readonly="true" /></Field>
        </div>
        <Field label={technician ? t("serviceLocation") : t("yourLocation")}><input className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} maxLength={80} placeholder={t("areaPlaceholder")} /></Field>
        {technician && (
          <Field label={t("specialties")} hint={t("specialtiesHint")}>
            <input className={inputCls} value={specialties} onChange={(e) => setSpecialties(e.target.value)} maxLength={200} />
          </Field>
        )}
        {(technician || admin) && (
          <Field label={t("aboutYou")} hint={technician ? t("aboutTechHint") : t("aboutAdminHint")}>
            <textarea className={inputCls} rows={4} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={600} />
          </Field>
        )}
        <Btn type="submit" variant="primary" disabled={save.isPending}>{save.isPending ? t("saving") : t("saveProfile")}</Btn>
      </form>
    </div>
  );
}

/* ----------------------------- Technician ------------------------------ */

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-[var(--radius)] border-[1.5px] border-[var(--border)] border-t-4 border-t-[var(--forest)] bg-[var(--surface)] p-4">
      <p className="break-words text-xs font-extrabold uppercase tracking-wide text-[var(--dim)]">{label}</p>
      <p className="mt-1 break-words font-display text-3xl font-extrabold tabular-nums tracking-tight">{value}</p>
      {sub && <p className="text-xs text-[var(--dim)]">{sub}</p>}
    </div>
  );
}

function techJobs(ctx: Ctx) {
  const acceptedQuoteIds = new Set(ctx.data.quotes.filter((q) => q.technicianId === ctx.me.id && q.status === "accepted").map((q) => q.id));
  return ctx.data.requests.filter((r) => r.acceptedQuoteId != null && acceptedQuoteIds.has(r.acceptedQuoteId));
}

function TechHome({ ctx }: { ctx: Ctx }) {
  const { t, tp } = useI18n();
  const incoming = ctx.data.requests.filter((r) => ["pending", "offers_received"].includes(r.status)
    && !ctx.data.quotes.some((q) => q.requestId === r.id && q.technicianId === ctx.me.id && q.status === "pending"));
  const jobs = techJobs(ctx);
  const active = jobs.filter((r) => ["accepted", "in_progress"].includes(r.status));
  const completed = jobs.filter((r) => r.status === "completed");
  const earnings = completed.reduce((a, r) => a + (r.finalPrice ?? 0), 0);
  const r = avgRating(ctx.data, ctx.me.id);
  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-center gap-4">
        <Avatar name={ctx.me.name} src={ctx.me.avatarUrl} size={56} />
        <div className="min-w-[220px] flex-1">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
            {ctx.me.name}
            {ctx.me.verified && <BadgeCheck size={20} className="text-[var(--accent-2)]" aria-label={t("verified")} />}
          </h1>
          <p className="text-sm text-[var(--dim)]">{ctx.me.location} · {ctx.me.specialties || t("addSpecialties")}</p>
        </div>
        <Btn variant="cta" onClick={() => ctx.go({ name: "incoming" })}>{t("viewIncoming")}</Btn>
      </section>
      {!ctx.me.verified && (
        <p className="rounded-[var(--radius)] border border-[var(--warn-box-border)] bg-[var(--warn-box-bg)] p-4 text-sm font-bold text-[var(--warn-box-text)]">
          {t("verificationPendingBanner")}
        </p>
      )}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={t("performanceOverview")}>
        <StatCard label={t("incomingStat")} value={String(incoming.length)} sub={t("waitingForQuotes")} />
        <StatCard label={t("activeRepairs")} value={String(active.length)} sub={t("acceptedOrInProgress")} />
        <StatCard label={t("completedStat")} value={String(completed.length)} sub={t("inFinalPrices", { amount: money(earnings) })} />
        <StatCard label={t("ratingStat")} value={r.count ? num(r.avg) : "—"} sub={r.count ? tp("reviewsCount", r.count) : t("noReviewsYet")} />
      </section>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section>
          <SectionTitle>{t("newestIncoming")}</SectionTitle>
          {incoming.length === 0 ? (
            <Empty icon={<ClipboardList size={28} aria-hidden />} title={t("noNewRequests")} body={t("noNewRequestsBody")} />
          ) : (
            <div className="space-y-3">{incoming.slice(0, 4).map((req) => <RequestRow key={req.id} ctx={ctx} req={req} showCustomer />)}</div>
          )}
        </section>
        <section>
          <SectionTitle>{t("activeRepairs")}</SectionTitle>
          {active.length === 0 ? (
            <Empty icon={<Wrench size={28} aria-hidden />} title={t("noActiveRepairsTitle")} body={t("noActiveRepairsBody")} />
          ) : (
            <div className="space-y-3">{active.map((req) => <RequestRow key={req.id} ctx={ctx} req={req} showCustomer />)}</div>
          )}
        </section>
      </div>
    </div>
  );
}

function QuoteForm({ ctx, req }: { ctx: Ctx; req: ReqT }) {
  const { t } = useI18n();
  const [price, setPrice] = useState("");
  const [eta, setEta] = useState("2");
  const [includes, setIncludes] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const submit = useAct((a: Parameters<typeof api.submitQuote>[0]) => api.submitQuote(a), ctx.toast, t("toastQuoteSent"));
  return (
    <form
      className="mt-4 space-y-3 border-t border-[var(--border)] pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        const p = Number(price);
        if (!Number.isFinite(p) || p < 1) { setError(t("errQuotePrice")); return; }
        if (message.trim().length < 4) { setError(t("errQuoteMessage")); return; }
        setError("");
        submit.mutate({ requestId: req.id, technicianId: ctx.me.id, price: Math.round(p), etaDays: Math.max(1, Number(eta) || 1), message, includes });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("yourPrice")}><input className={inputCls} type="number" min={1} required value={price} onChange={(e) => setPrice(e.target.value)} placeholder="119" /></Field>
        <Field label={t("turnaroundDays")}><input className={inputCls} type="number" min={1} max={60} required value={eta} onChange={(e) => setEta(e.target.value)} /></Field>
      </div>
      <Field label={t("whatsIncluded")}><input className={inputCls} value={includes} onChange={(e) => setIncludes(e.target.value)} maxLength={300} placeholder={t("includesPh")} /></Field>
      <Field label={t("messageToCustomer")}><textarea className={inputCls} rows={3} required value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} placeholder={t("messagePh")} /></Field>
      {error && <p role="alert" className="text-sm font-bold text-[var(--bad)]">{error}</p>}
      <Btn type="submit" variant="cta" disabled={submit.isPending}>{submit.isPending ? t("sending") : t("sendQuote")}</Btn>
    </form>
  );
}

function Incoming({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const [openId, setOpenId] = useState<number | null>(null);
  const open = ctx.data.requests.filter((r) => ["pending", "offers_received"].includes(r.status));
  return (
    <div>
      <SectionTitle sub={t("incomingSub")}>{t("incomingTitle")}</SectionTitle>
      {open.length === 0 ? (
        <Empty icon={<ClipboardList size={28} aria-hidden />} title={t("noOpenRequests")} body={t("noOpenRequestsBody")} />
      ) : (
        <div className="space-y-3">
          {open.map((req) => {
            const customer = ctx.data.users.find((u) => u.id === req.customerId);
            const myQuote = ctx.data.quotes.find((q) => q.requestId === req.id && q.technicianId === ctx.me.id && q.status === "pending");
            const expanded = openId === req.id;
            return (
              <article key={req.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] bg-[var(--surface-alt)] text-[var(--accent)]">{deviceIcon(req.category)}</span>
                  <div className="min-w-[200px] flex-1">
                    <h3 className="font-bold">{[req.brand, req.model].filter(Boolean).join(" ") || req.category} — {req.title}</h3>
                    <p className="text-xs text-[var(--dim)]">
                      {customer?.name} · {req.location} · {timeAgo(req.createdAt)}
                      {req.estimateLow != null && <> · {t("assistantEstimateInline", { range: `${money(req.estimateLow)}–${money(req.estimateHigh)}` })}</>}
                    </p>
                  </div>
                  <StatusBadge status={req.status} />
                  {myQuote ? (
                    <span className="rounded-full bg-[var(--soft-success-bg)] px-2 py-1 text-xs font-bold text-[var(--soft-success-text)]">{t("youQuoted", { price: money(myQuote.price) })}</span>
                  ) : (
                    <Btn variant={expanded ? "ghost" : "cta"} onClick={() => setOpenId(expanded ? null : req.id)} ariaLabel={t(expanded ? "closeQuoteLabel" : "quoteOnLabel", { device: `${req.brand} ${req.model}`.trim() })}>
                      {expanded ? t("close") : t("sendAQuote")}
                    </Btn>
                  )}
                </div>
                {expanded && (
                  <div>
                    <p className="mt-3 whitespace-pre-wrap text-sm">{req.description}</p>
                    {req.imageUrl && <img src={req.imageUrl} alt={t("customerPhotoAlt", { device: `${req.brand} ${req.model}`.trim() })} className="mt-3 max-h-56 rounded-[var(--radius)] object-cover" />}
                    <QuoteForm ctx={ctx} req={req} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MyQuotes({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const mine = ctx.data.quotes.filter((q) => q.technicianId === ctx.me.id);
  const withdraw = useAct((a: Parameters<typeof api.withdrawQuote>[0]) => api.withdrawQuote(a), ctx.toast, t("toastQuoteWithdrawn"));
  return (
    <div>
      <SectionTitle sub={t("myQuotesSub")}>{t("myQuotesTitle")}</SectionTitle>
      {mine.length === 0 ? (
        <Empty icon={<FileText size={28} aria-hidden />} title={t("noQuotesYet")} body={t("noQuotesYetBody")}
          action={<Btn variant="cta" onClick={() => ctx.go({ name: "incoming" })}>{t("seeIncoming")}</Btn>} />
      ) : (
        <div className="space-y-3">
          {mine.map((q) => {
            const req = ctx.data.requests.find((r) => r.id === q.requestId);
            const customer = req ? ctx.data.users.find((u) => u.id === req.customerId) : undefined;
            return (
              <article key={q.id} className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="min-w-[220px] flex-1">
                  <h3 className="font-bold">{req ? `${req.brand} ${req.model} — ${req.title}` : t("requestRemoved")}</h3>
                  <p className="text-xs text-[var(--dim)]">{customer?.name} · {t("sentTurnaround", { time: timeAgo(q.createdAt), days: daysLabel(q.etaDays) })}</p>
                  <p className="mt-1 line-clamp-2 text-sm text-[var(--dim)]">“{q.message}”</p>
                </div>
                <p className="text-xl font-extrabold tabular-nums">{money(q.price)}</p>
                <span className={`rounded-full px-2 py-1 text-xs font-bold ${q.status === "accepted" ? "bg-[var(--soft-success-bg)] text-[var(--soft-success-text)]" : q.status === "pending" ? "bg-[var(--soft-danger-bg)] text-[var(--soft-danger-text)]" : "bg-[var(--soft-neutral-bg)] text-[var(--soft-neutral-text)]"}`}>{t(`quoteStatus.${q.status}`)}</span>
                {q.status === "pending" && (
                  <Btn variant="danger" disabled={withdraw.isPending} onClick={() => withdraw.mutate({ quoteId: q.id })}>{t("withdraw")}</Btn>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Repairs({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const jobs = techJobs(ctx);
  const [finalPrices, setFinalPrices] = useState<Record<number, string>>({});
  const update = useAct((a: Parameters<typeof api.updateRepair>[0]) => api.updateRepair(a), ctx.toast, t("toastRepairUpdated"));
  return (
    <div>
      <SectionTitle sub={t("repairsSub")}>{t("repairsTitle")}</SectionTitle>
      {jobs.length === 0 ? (
        <Empty icon={<Wrench size={28} aria-hidden />} title={t("noAcceptedRepairs")} body={t("noAcceptedRepairsBody")} />
      ) : (
        <div className="space-y-3">
          {jobs.map((req) => {
            const quote = ctx.data.quotes.find((q) => q.id === req.acceptedQuoteId);
            const customer = ctx.data.users.find((u) => u.id === req.customerId);
            return (
              <article key={req.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] bg-[var(--surface-alt)] text-[var(--accent)]">{deviceIcon(req.category)}</span>
                  <div className="min-w-[200px] flex-1">
                    <h3 className="font-bold">{[req.brand, req.model].filter(Boolean).join(" ") || req.category} — {req.title}</h3>
                    <p className="text-xs text-[var(--dim)]">{customer?.name} · {req.location} · {t("quotedAmount", { price: money(quote?.price) })}{req.finalPrice != null && <> · <strong className="text-[var(--good)]">{t("finalAmount", { price: money(req.finalPrice) })}</strong></>}</p>
                  </div>
                  <StatusBadge status={req.status} />
                </div>
                <div className="mt-3"><Timeline req={req} /></div>
                {req.status === "accepted" && (
                  <Btn variant="primary" className="mt-4" disabled={update.isPending}
                    onClick={() => update.mutate({ requestId: req.id, status: "in_progress", finalPrice: null })}>
                    {t("startRepair")}
                  </Btn>
                )}
                {req.status === "in_progress" && (
                  <form className="mt-4 flex flex-wrap items-end gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fp = Number(finalPrices[req.id] ?? quote?.price ?? 0);
                      update.mutate({ requestId: req.id, status: "completed", finalPrice: Number.isFinite(fp) ? Math.round(fp) : null });
                    }}>
                    <Field label={t("finalPriceInput")}>
                      <input className={`${inputCls} w-36`} type="number" min={0} required
                        value={finalPrices[req.id] ?? String(quote?.price ?? "")}
                        onChange={(e) => setFinalPrices((s) => ({ ...s, [req.id]: e.target.value }))}
                        aria-label={t("finalPriceFor", { device: `${req.brand} ${req.model}`.trim() })} />
                    </Field>
                    <Btn type="submit" variant="cta" disabled={update.isPending}>{t("completeRepair")}</Btn>
                    <p className="w-full text-xs text-[var(--dim)]">{t("finalPriceNote")}</p>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Services({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const mine = ctx.data.services.filter((s) => s.technicianId === ctx.me.id);
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [deviceTypes, setDeviceTypes] = useState("");
  const [priceFrom, setPriceFrom] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const save = useAct((a: Parameters<typeof api.saveService>[0]) => api.saveService(a), ctx.toast, t("toastServiceSaved"));
  const del = useAct((a: Parameters<typeof api.deleteService>[0]) => api.deleteService(a), ctx.toast, t("toastServiceRemoved"));

  const startEdit = (id: number | null) => {
    setEditing(id);
    const s = mine.find((x) => x.id === id);
    setName(s?.name ?? ""); setDeviceTypes(s?.deviceTypes ?? "");
    setPriceFrom(s ? String(s.priceFrom) : ""); setDescription(s?.description ?? "");
    setError("");
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.3fr_1fr]">
      <section>
        <SectionTitle sub={t("myServicesSub")}>{t("myServices")}</SectionTitle>
        {mine.length === 0 ? (
          <Empty icon={<Wrench size={28} aria-hidden />} title={t("noServices")} body={t("noServicesBody")} />
        ) : (
          <div className="space-y-3">
            {mine.map((s) => (
              <article key={s.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h3 className="font-extrabold">{s.name}</h3>
                  <span className="text-sm text-[var(--dim)]">{s.deviceTypes}</span>
                  <span className="ms-auto font-extrabold">{t("fromPrice", { price: money(s.priceFrom) })}</span>
                  {!s.active && <span className="rounded-full bg-[var(--soft-neutral-bg)] px-2 py-0.5 text-xs font-bold text-[var(--soft-neutral-text)]">{t("hidden")}</span>}
                </div>
                <p className="mt-1 text-sm text-[var(--dim)]">{s.description}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Btn variant="outline" onClick={() => startEdit(s.id)}>{t("edit")}</Btn>
                  <Btn variant="ghost" disabled={save.isPending}
                    onClick={() => save.mutate({ id: s.id, technicianId: ctx.me.id, name: s.name, deviceTypes: s.deviceTypes, priceFrom: s.priceFrom, description: s.description, active: !s.active })}>
                    {s.active ? t("hide") : t("show")}
                  </Btn>
                  <Btn variant="danger" disabled={del.isPending} onClick={() => del.mutate({ id: s.id })} ariaLabel={t("deleteService", { name: s.name })}>
                    <Trash2 size={15} aria-hidden /> {t("delete")}
                  </Btn>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <section>
        <SectionTitle>{editing ? t("editService") : t("addService")}</SectionTitle>
        <form
          className="space-y-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length < 2) { setError(t("errServiceName")); return; }
            setError("");
            save.mutate(
              { id: editing, technicianId: ctx.me.id, name, deviceTypes, priceFrom: Math.max(0, Math.round(Number(priceFrom) || 0)), description, active: true },
              { onSuccess: () => startEdit(null) },
            );
          }}
        >
          <Field label={t("serviceName")}><input className={inputCls} required value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t("serviceNamePh")} /></Field>
          <Field label={t("deviceTypes")}><input className={inputCls} value={deviceTypes} onChange={(e) => setDeviceTypes(e.target.value)} maxLength={120} placeholder={t("deviceTypesPh")} /></Field>
          <Field label={t("priceFrom")}><input className={inputCls} type="number" min={0} value={priceFrom} onChange={(e) => setPriceFrom(e.target.value)} placeholder="89" /></Field>
          <Field label={t("description")}><textarea className={inputCls} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} placeholder={t("serviceDescPh")} /></Field>
          {error && <p role="alert" className="text-sm font-bold text-[var(--bad)]">{error}</p>}
          <div className="flex gap-2">
            <Btn type="submit" variant="primary" disabled={save.isPending}>{editing ? t("saveChanges") : t("addService")}</Btn>
            {editing && <Btn variant="ghost" onClick={() => startEdit(null)}>{t("cancel")}</Btn>}
          </div>
        </form>
      </section>
    </div>
  );
}

function TechReviews({ ctx }: { ctx: Ctx }) {
  const { t, tp } = useI18n();
  const mine = ctx.data.reviews.filter((r) => r.technicianId === ctx.me.id);
  const r = avgRating(ctx.data, ctx.me.id);
  return (
    <div className="mx-auto max-w-3xl">
      <SectionTitle sub={r.count ? tp("avgFromReviews", r.count, { avg: num(r.avg) }) : undefined}>{t("customerReviews")}</SectionTitle>
      {mine.length === 0 ? (
        <Empty icon={<Star size={28} aria-hidden />} title={t("noReviewsYet")} body={t("noReviewsBody")} />
      ) : (
        <div className="space-y-3">
          {mine.map((rv) => {
            const customer = ctx.data.users.find((u) => u.id === rv.customerId);
            const req = ctx.data.requests.find((x) => x.id === rv.requestId);
            return (
              <article key={rv.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="flex items-center gap-3">
                  {customer && <Avatar name={customer.name} src={customer.avatarUrl} size={38} />}
                  <div>
                    <p className="font-bold">{customer?.name}</p>
                    <p className="text-xs text-[var(--dim)]">{req ? `${req.brand} ${req.model}` : ""} · {timeAgo(rv.createdAt)}</p>
                  </div>
                  <span className="ms-auto"><Stars value={rv.rating} size={16} /></span>
                </div>
                <p className="mt-2 text-sm text-[var(--dim)]">“{rv.text}”</p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------- Admin -------------------------------- */

const CHART_COLORS: Record<"light" | "dark", string[]> = {
  light: ["#FF6700", "#0C5446", "#DDBD8D", "#B34700", "#2E7D68", "#8A6D3B"],
  dark: ["#FF6700", "#B7C69E", "#DDBD8D", "#FCFAEF", "#E3B77E", "#7A8B6F"],
};
const chartTooltipStyle = {
  background: "var(--surface)", border: "1px solid var(--border)",
  borderRadius: 8, color: "var(--text)", fontSize: 13,
} as const;

function AdminHome({ ctx }: { ctx: Ctx }) {
  const { t, tp, theme } = useI18n();
  const chartColors = CHART_COLORS[theme];
  const { data } = ctx;
  const openReports = data.reports.filter((r) => r.status === "open");
  const pendingTechs = data.users.filter((u) => u.role === "technician" && !u.verified);
  const revenue = data.requests.reduce((a, r) => a + (r.finalPrice ?? 0), 0);
  const byStatus = Object.keys(STATUS_CLS).map((s) => ({
    name: tr(`status.${s}`),
    value: data.requests.filter((r) => r.status === s).length,
  }));
  const recent = [...data.requests].slice(0, 5);
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex-1">
          <h1 className="text-2xl font-extrabold tracking-tight">{t("platformOverview")}</h1>
        </div>
        {pendingTechs.length > 0 && (
          <Btn variant="cta" onClick={() => ctx.go({ name: "verification" })}>
            <ShieldCheck size={16} aria-hidden /> {tp("techsAwaiting", pendingTechs.length)}
          </Btn>
        )}
      </div>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={t("keyStats")}>
        <StatCard label={t("roles.customer")} value={String(data.users.filter((u) => u.role === "customer").length)} />
        <StatCard label={t("roles.technician")} value={String(data.users.filter((u) => u.role === "technician").length)} sub={t("verifiedCount", { n: data.users.filter((u) => u.role === "technician" && u.verified).length })} />
        <StatCard label={t("repairRequestsStat")} value={String(data.requests.length)} sub={t("completedCount", { n: data.requests.filter((r) => r.status === "completed").length })} />
        <StatCard label={t("finalPriceTotal")} value={money(revenue)} sub={t("completedRepairsSub")} />
      </section>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <SectionTitle>{t("requestsByStatus")}</SectionTitle>
          <div dir="ltr"><ResponsiveContainer width="100%" height={240}>
            <BarChart data={byStatus}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--dim)" }} interval={0} angle={-18} textAnchor="end" height={52} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "var(--dim)" }} />
              <Tooltip contentStyle={chartTooltipStyle} cursor={{ fill: "var(--surface-alt)", opacity: 0.5 }} />
              <Bar dataKey="value" name={t("chartRequests")} radius={[4, 4, 0, 0]}>
                {byStatus.map((_, i) => <Cell key={i} fill={chartColors[i % chartColors.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer></div>
        </section>
        <section>
          <SectionTitle>{t("recentActivity")}</SectionTitle>
          <div className="space-y-3">{recent.map((r) => <RequestRow key={r.id} ctx={ctx} req={r} showCustomer />)}</div>
          {openReports.length > 0 && (
            <div className="mt-4 rounded-[var(--radius)] border border-[var(--warn-box-border)] bg-[var(--warn-box-bg)] p-4">
              <p className="flex items-center gap-2 font-bold text-[var(--warn-box-text)]"><Flag size={16} aria-hidden /> {tp("openReports", openReports.length)}</p>
              <ul className="mt-2 space-y-1 text-sm text-[var(--warn-box-text)]">
                {openReports.map((r) => <li key={r.id}>• {r.subject} <span className="font-medium text-[var(--dim)]">({timeAgo(r.createdAt)})</span></li>)}
              </ul>
              <Btn variant="outline" className="mt-3" onClick={() => ctx.go({ name: "admin-requests" })}>{t("reviewInRequests")}</Btn>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function AdminUsers({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const suspend = useAct((a: Parameters<typeof api.adminSetSuspended>[0]) => api.adminSetSuspended(a), ctx.toast, t("toastAccountUpdated"));
  const users = ctx.data.users.filter((u) =>
    (role === "all" || u.role === role) &&
    `${u.name} ${u.email} ${u.location}`.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div>
      <SectionTitle sub={t("usersSub")}>{t("usersTitle")}</SectionTitle>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">{t("searchUsers")}</span>
          <Search size={17} aria-hidden className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
          <input className={`${inputCls} ps-9`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("searchUsersPh")} />
        </label>
        <select className={`${inputCls} w-auto`} value={role} onChange={(e) => setRole(e.target.value)} aria-label={t("filterByRole")}>
          <option value="all">{t("allRoles")}</option>
          <option value="customer">{t("roles.customer")}</option>
          <option value="technician">{t("roles.technician")}</option>
          <option value="admin">{t("roles.admin")}</option>
        </select>
      </div>
      {users.length === 0 ? (
        <Empty icon={<Users size={28} aria-hidden />} title={t("noUsersMatch")} body={t("noUsersMatchBody")} />
      ) : (
        <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
          <ul className="divide-y divide-[var(--border)]">
            {users.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3 p-4">
                <Avatar name={u.name} src={u.avatarUrl} size={40} />
                <div className="min-w-[200px] flex-1">
                  <p className="flex items-center gap-1.5 font-bold">{u.name}{u.role === "technician" && u.verified && <BadgeCheck size={15} className="text-[var(--accent-2)]" aria-label={t("verified")} />}</p>
                  <p className="text-xs text-[var(--dim)]">{u.email} · {u.location || t("noLocation")} · {t("joinedAgo", { time: timeAgo(u.createdAt) })}</p>
                </div>
                <span className="rounded-full bg-[var(--surface-alt)] px-2 py-1 text-xs font-bold text-[var(--accent)]">{t(`role.${u.role}`)}</span>
                {u.suspended && <span className="rounded-full bg-[var(--error-bg)] px-2 py-1 text-xs font-bold text-[var(--bad)]">{t("suspended")}</span>}
                {u.id !== ctx.me.id && (
                  <Btn variant={u.suspended ? "outline" : "danger"} disabled={suspend.isPending}
                    onClick={() => suspend.mutate({ userId: u.id, suspended: !u.suspended })}>
                    {u.suspended ? t("reactivate") : t("suspend")}
                  </Btn>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function AdminVerification({ ctx }: { ctx: Ctx }) {
  const { t, tp } = useI18n();
  const verify = useAct((a: Parameters<typeof api.adminSetVerified>[0]) => api.adminSetVerified(a), ctx.toast, t("toastVerificationUpdated"));
  const techs = ctx.data.users.filter((u) => u.role === "technician")
    .sort((a, b) => Number(a.verified) - Number(b.verified));
  return (
    <div>
      <SectionTitle sub={t("verificationSub")}>{t("verificationTitle")}</SectionTitle>
      <div className="space-y-3">
        {techs.map((tech) => {
          const services = ctx.data.services.filter((s) => s.technicianId === tech.id);
          const r = avgRating(ctx.data, tech.id);
          return (
            <article key={tech.id} className={`rounded-[var(--radius)] border bg-[var(--surface)] p-5 ${tech.verified ? "border-[var(--border)]" : "border-[var(--warn-box-border)]"}`}>
              <div className="flex flex-wrap items-center gap-3">
                <Avatar name={tech.name} src={tech.avatarUrl} size={48} />
                <div className="min-w-[220px] flex-1">
                  <h3 className="flex items-center gap-1.5 font-extrabold">{tech.name}{tech.verified && <BadgeCheck size={16} className="text-[var(--accent-2)]" aria-label={t("verified")} />}</h3>
                  <p className="text-xs text-[var(--dim)]">{tech.email} · {tech.location} · {t("joinedAgo", { time: timeAgo(tech.createdAt) })} · {tp("servicesCount", services.length)}{r.count ? ` · ${num(r.avg)}★ (${r.count})` : ""}</p>
                </div>
                <span className={`rounded-full px-2 py-1 text-xs font-bold ${tech.verified ? "bg-[var(--soft-success-bg)] text-[var(--soft-success-text)]" : "bg-[var(--soft-warn-bg)] text-[var(--soft-warn-text)]"}`}>
                  {tech.verified ? t("verified") : t("awaitingReview")}
                </span>
                <Btn variant={tech.verified ? "outline" : "cta"} disabled={verify.isPending}
                  onClick={() => verify.mutate({ userId: tech.id, verified: !tech.verified })}>
                  {tech.verified ? t("revokeVerification") : t("verifyTechnician")}
                </Btn>
              </div>
              <p className="mt-3 text-sm text-[var(--dim)]">{tech.bio || t("noBio")}</p>
              <p className="mt-2 flex flex-wrap gap-1.5">
                {tech.specialties.split(",").filter(Boolean).map((s) => (
                  <span key={s} className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-bold text-[var(--accent)]">{s.trim()}</span>
                ))}
              </p>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function AdminRequests({ ctx }: { ctx: Ctx }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("all");
  const resolve = useAct((a: Parameters<typeof api.resolveReport>[0]) => api.resolveReport(a), ctx.toast, t("toastReportResolved"));
  const shown = filter === "all" ? ctx.data.requests : ctx.data.requests.filter((r) => r.status === filter);
  return (
    <div className="space-y-8">
      <section>
        <SectionTitle sub={t("monitorSub")}>{t("repairRequestsTitle")}</SectionTitle>
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t("filterByStatus")}>
          {["all", ...Object.keys(STATUS_CLS)].map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={`min-h-11 rounded-full border-[1.5px] px-4 py-2 text-sm font-extrabold transition duration-200 ease-out hover:-translate-y-px active:translate-y-0 active:scale-[0.98] ${filter === f ? "border-transparent bg-[var(--orange)] text-[var(--on-orange)] shadow-[var(--btn-cta-shadow)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)] hover:bg-[var(--surface-alt)]"}`}>
              {f === "all" ? t("all") : tr(`status.${f}`)}
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <Empty icon={<FileText size={28} aria-hidden />} title={t("noRequestsStatusAdmin")} body={t("tryAnotherFilter")} />
        ) : (
          <div className="space-y-3">{shown.map((r) => <RequestRow key={r.id} ctx={ctx} req={r} showCustomer />)}</div>
        )}
      </section>
      <section>
        <SectionTitle>{t("reportedIssues")}</SectionTitle>
        {ctx.data.reports.length === 0 ? (
          <Empty icon={<Flag size={28} aria-hidden />} title={t("noReports")} body={t("noReportsBody")} />
        ) : (
          <div className="space-y-3">
            {ctx.data.reports.map((r) => {
              const reporter = ctx.data.users.find((u) => u.id === r.reporterId);
              return (
                <article key={r.id} className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <Flag size={18} aria-hidden className={r.status === "open" ? "text-[var(--accent-2)]" : "text-[var(--dim)]"} />
                  <div className="min-w-[220px] flex-1">
                    <h3 className="font-bold">{r.subject}</h3>
                    <p className="text-xs text-[var(--dim)]">{t("byReporter", { name: reporter?.name ?? "", time: timeAgo(r.createdAt) })}{r.detail ? ` · ${r.detail}` : ""}</p>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-xs font-bold ${r.status === "open" ? "bg-[var(--soft-warn-bg)] text-[var(--soft-warn-text)]" : "bg-[var(--soft-success-bg)] text-[var(--soft-success-text)]"}`}>{t(`reportStatus.${r.status}`)}</span>
                  {r.status === "open" && (
                    <Btn variant="primary" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: r.id })}>{t("markResolved")}</Btn>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function AdminStats({ ctx }: { ctx: Ctx }) {
  const { t, theme } = useI18n();
  const chartColors = CHART_COLORS[theme];
  const { data } = ctx;
  const byCategory = CATEGORIES.map((c) => ({ name: t(`category.${c}`), value: data.requests.filter((r) => r.category === c).length })).filter((x) => x.value > 0);
  const byStatus = Object.keys(STATUS_CLS).map((s) => ({ name: tr(`status.${s}`), value: data.requests.filter((r) => r.status === s).length })).filter((x) => x.value > 0);
  const completed = data.requests.filter((r) => r.status === "completed" && r.finalPrice != null);
  const avgFinal = completed.length ? completed.reduce((a, r) => a + (r.finalPrice ?? 0), 0) / completed.length : 0;
  const quotes = data.quotes;
  const avgQuote = quotes.length ? quotes.reduce((a, q) => a + q.price, 0) / quotes.length : 0;
  const acceptance = quotes.length ? Math.round((quotes.filter((q) => q.status === "accepted").length / quotes.length) * 100) : 0;
  return (
    <div className="space-y-8">
      <SectionTitle sub={t("statsSub")}>{t("statistics")}</SectionTitle>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("avgQuote")} value={money(Math.round(avgQuote))} sub={t("quotesSent", { n: quotes.length })} />
        <StatCard label={t("avgFinalPrice")} value={money(Math.round(avgFinal))} sub={t("completedRepairsCount", { n: completed.length })} />
        <StatCard label={t("quoteAcceptance")} value={`${acceptance}%`} sub={t("acceptedOfAll")} />
        <StatCard label={t("statReviews")} value={String(data.reviews.length)} sub={data.reviews.length ? t("avgRatingSub", { avg: num(data.reviews.reduce((a, r) => a + r.rating, 0) / data.reviews.length) }) : ""} />
      </section>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <SectionTitle>{t("requestsByCategory")}</SectionTitle>
          <div dir="ltr"><ResponsiveContainer width="100%" height={260}>
            <BarChart data={byCategory} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: "var(--dim)" }} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: "var(--dim)" }} width={70} />
              <Tooltip contentStyle={chartTooltipStyle} cursor={{ fill: "var(--surface-alt)", opacity: 0.5 }} />
              <Bar dataKey="value" name={t("chartRequests")} radius={[0, 4, 4, 0]}>
                {byCategory.map((_, i) => <Cell key={i} fill={chartColors[i % chartColors.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer></div>
        </section>
        <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <SectionTitle>{t("requestsByStatus")}</SectionTitle>
          <div dir="ltr"><ResponsiveContainer width="100%" height={260}>
            <BarChart data={byStatus}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--dim)" }} interval={0} angle={-18} textAnchor="end" height={52} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "var(--dim)" }} />
              <Tooltip contentStyle={chartTooltipStyle} cursor={{ fill: "var(--surface-alt)", opacity: 0.5 }} />
              <Bar dataKey="value" name={t("chartRequests")} radius={[4, 4, 0, 0]}>
                {byStatus.map((_, i) => <Cell key={i} fill={chartColors[i % chartColors.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer></div>
        </section>
      </div>
    </div>
  );
}

/* ------------------------------- Shell --------------------------------- */

const NAV: Record<Role, Array<{ name: string; labelKey: string; shortKey: string; icon: ReactNode }>> = {
  customer: [
    { name: "home", labelKey: "nav.home", shortKey: "navShort.home", icon: <Home size={19} aria-hidden /> },
    { name: "assistant", labelKey: "nav.assistant", shortKey: "navShort.assistant", icon: <Sparkles size={19} aria-hidden /> },
    { name: "new-request", labelKey: "nav.newRequest", shortKey: "navShort.new", icon: <Plus size={19} aria-hidden /> },
    { name: "technicians", labelKey: "nav.technicians", shortKey: "navShort.techs", icon: <MapPin size={19} aria-hidden /> },
    { name: "compare", labelKey: "nav.compare", shortKey: "navShort.compare", icon: <ClipboardList size={19} aria-hidden /> },
    { name: "requests", labelKey: "nav.myRequests", shortKey: "navShort.requests", icon: <FileText size={19} aria-hidden /> },
    { name: "profile", labelKey: "nav.profile", shortKey: "navShort.profile", icon: <User size={19} aria-hidden /> },
  ],
  technician: [
    { name: "home", labelKey: "nav.dashboard", shortKey: "navShort.dashboard", icon: <Home size={19} aria-hidden /> },
    { name: "incoming", labelKey: "nav.incoming", shortKey: "navShort.incoming", icon: <ClipboardList size={19} aria-hidden /> },
    { name: "quotes", labelKey: "nav.myQuotes", shortKey: "navShort.quotes", icon: <FileText size={19} aria-hidden /> },
    { name: "repairs", labelKey: "nav.repairs", shortKey: "navShort.repairs", icon: <Wrench size={19} aria-hidden /> },
    { name: "services", labelKey: "nav.services", shortKey: "navShort.services", icon: <Settings size={19} aria-hidden /> },
    { name: "reviews", labelKey: "nav.reviews", shortKey: "navShort.reviews", icon: <Star size={19} aria-hidden /> },
    { name: "profile", labelKey: "nav.profile", shortKey: "navShort.profile", icon: <User size={19} aria-hidden /> },
  ],
  admin: [
    { name: "home", labelKey: "nav.dashboard", shortKey: "navShort.dashboard", icon: <Home size={19} aria-hidden /> },
    { name: "users", labelKey: "nav.users", shortKey: "navShort.users", icon: <Users size={19} aria-hidden /> },
    { name: "verification", labelKey: "nav.verification", shortKey: "navShort.verify", icon: <ShieldCheck size={19} aria-hidden /> },
    { name: "admin-requests", labelKey: "nav.requestsReports", shortKey: "navShort.requests", icon: <ClipboardList size={19} aria-hidden /> },
    { name: "stats", labelKey: "nav.statistics", shortKey: "navShort.stats", icon: <BarChart3 size={19} aria-hidden /> },
    { name: "profile", labelKey: "nav.profile", shortKey: "navShort.profile", icon: <User size={19} aria-hidden /> },
  ],
};

function AppInner() {
  const { t } = useI18n();
  const [route, setRoute] = useState<Route>(() => {
    if (localStorage.getItem("fixme-user-id")) return { name: "landing" };
    return routeFromHistory(window.history.state) ?? { name: "landing" };
  });
  const [userId, setUserId] = useState<number | null>(() => {
    const saved = localStorage.getItem("fixme-user-id");
    return saved ? Number(saved) : null;
  });
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("fixme-token"));
  const [toastMsg, setToastMsg] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [fixpertChatOpen, setFixpertChatOpen] = useState(false);
  const [fixpertMessages, setFixpertMessages] = useState<Msg[]>(() => [{ role: "assistant", content: LABELS[getLang()].welcome }]);
  const [prefill, setPrefill] = useState<Ctx["prefill"]>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const state = useQuery({ queryKey: ["state", userId, token], queryFn: () => api.getState({ viewerId: userId, token }) });

  /* A stored session the server no longer accepts (password
     reset, suspension, wiped demo data): drop it, so the app
     does not keep a stale id that makes Back/forward treat the
     visitor as signed in. The server reports who the token
     really authenticated as `viewerId`. */
  const staleSession = state.data != null && userId != null && state.data.viewerId !== userId;
  useEffect(() => {
    if (!staleSession) return;
    localStorage.removeItem("fixme-user-id");
    localStorage.removeItem("fixme-token");
    setUserId(null);
    setToken(null);
  }, [staleSession]);

  // Favicon: the supplied logo image itself.
  useEffect(() => {
    for (const rel of ["icon", "apple-touch-icon"]) {
      let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!link) {
        link = document.createElement("link");
        link.rel = rel;
        document.head.appendChild(link);
      }
      link.type = "image/png";
      link.href = fixmeLogo;
    }
  }, []);

  const toast = (msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(""), 4200);
  };

  /* 3D Phone Components Fly-Through page navigation. Moving
     between the landing page and Login / Sign Up / Forgot (Get
     Started, Login, Sign Up, Ask Fixpert, Back to FixMe, footer
     links…) plays the cinematic scene in flythrough.tsx: the
     camera pushes into the exploded-smartphone hero photograph,
     flies between the motherboard, layered internals, display
     glass, camera modules and connectors, then exits into the
     destination page. Returning to the landing page plays the
     scene in reverse, pulling back out of the phone.
     The destination is preloaded before the flight (its components
     and imagery are already in the bundle; the scene images are
     decoded first) and swapped in underneath the opaque scene, so
     it is fully rendered before the exit bloom reveals it settling
     into place. Every navigation is pushed to browser history and
     back/forward replays the flight (see the popstate handler
     below); in-app navigation outside the public pages keeps the
     quiet page-enter settle, mobile gets a shorter, lighter
     flight, and reduced motion navigates instantly. Auth
     submissions (onLogin/logout) deliberately bypass the flight so
     a form submit is never wrapped in it. */
  const [flythrough, setFlythrough] = useState<{
    id: number; reverse: boolean; durationMs: number;
  } | null>(null);
  const routeRef = useRef(route);
  const userIdRef = useRef(userId);
  const flyTimersRef = useRef<number[]>([]);
  const flyTokenRef = useRef(0);
  const flyActiveRef = useRef(false);
  useEffect(() => { routeRef.current = route; }, [route]);
  useEffect(() => { userIdRef.current = userId; }, [userId]);

  const pushRoute = (r: Route) => {
    try {
      window.history.pushState({ fixmeRoute: r }, "");
    } catch {
      /* History unavailable (sandboxed frame): navigation still works. */
    }
  };
  const applyRoute = (r: Route) => {
    routeRef.current = r;
    setRoute(r);
    setDrawer(false);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  };
  const cancelFlythrough = () => {
    flyTokenRef.current += 1;
    flyTimersRef.current.forEach((id) => window.clearTimeout(id));
    flyTimersRef.current = [];
    flyActiveRef.current = false;
    document.documentElement.classList.remove("flythrough-active");
    setFlythrough(null);
  };

  const navigate = (r: Route, push: boolean) => {
    const current = routeRef.current;
    if (
      r.name === current.name &&
      r.requestId === current.requestId &&
      r.techId === current.techId
    ) return;
    if (flyActiveRef.current) return;
    const reducedMotion =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const cinematic =
      PUBLIC_ROUTES.has(current.name) && PUBLIC_ROUTES.has(r.name) && !reducedMotion;
    if (!cinematic) {
      applyRoute(r);
      if (push) pushRoute(r);
      return;
    }
    const reverse = r.name === "landing";
    const mobile = window.matchMedia?.("(max-width: 640px)").matches ?? false;
    /* Fast and energetic: one straight forward push, quick
       acceleration and a smooth deceleration into the destination
       (theme.css, .flythrough). */
    const durationMs = mobile ? 540 : 620;
    flyActiveRef.current = true;
    if (push) pushRoute(r);
    const token = ++flyTokenRef.current;
    void preloadFlythroughAssets().then(() => {
      if (flyTokenRef.current !== token) return;
      document.documentElement.classList.add("flythrough-active");
      setFlythrough({ id: token, reverse, durationMs });
      /* Swap the route while the scene is fully opaque (from 6%
         to 76% of the flight), early enough that the destination
         is fully rendered and its settle lands as the overlay
         dissolves; in reverse, once the reversed scene has faded
         in over the auth page. */
      const swapAt = Math.round(durationMs * (reverse ? 0.3 : 0.2));
      flyTimersRef.current = [
        window.setTimeout(() => {
          if (flyTokenRef.current === token) flushSync(() => applyRoute(r));
        }, swapAt),
        window.setTimeout(() => {
          if (flyTokenRef.current === token) cancelFlythrough();
        }, durationMs + 60),
      ];
    });
  };
  const go = (r: Route) => navigate(r, true);

  /* Browser back/forward: every navigation above is a history
     entry, so Back returns through the same fly-through (landing
     ⇄ auth) or settle (in-app). A back press mid-flight cancels
     the flight and flies to the popped route instead. Auth pages
     are not reachable by Back while signed in, nor app pages
     while signed out. */
  const navigateRef = useRef(navigate);
  useEffect(() => { navigateRef.current = navigate; });
  useEffect(() => {
    try {
      window.history.replaceState({ fixmeRoute: routeRef.current }, "");
    } catch {
      /* History unavailable: in-app navigation still works. */
    }
    const onPopState = (e: PopStateEvent) => {
      const target = routeFromHistory(e.state) ?? { name: "landing" };
      cancelFlythrough();
      const loggedIn = userIdRef.current != null;
      const mapped =
        loggedIn && PUBLIC_ROUTES.has(target.name)
          ? { name: "home" }
          : !loggedIn && !PUBLIC_ROUTES.has(target.name)
            ? { name: "landing" }
            : target;
      navigateRef.current(mapped, false);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // Registered once; reads live values through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onLogin = (id: number, sessionToken: string) => {
    localStorage.setItem("fixme-user-id", String(id));
    localStorage.setItem("fixme-token", sessionToken);
    setUserId(id);
    setToken(sessionToken);
    applyRoute({ name: "home" });
    pushRoute({ name: "home" });
  };
  const logout = () => {
    localStorage.removeItem("fixme-user-id");
    localStorage.removeItem("fixme-token");
    setUserId(null);
    setToken(null);
    applyRoute({ name: "landing" });
    pushRoute({ name: "landing" });
    toast(t("loggedOut"));
  };

  if (state.isPending) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 pt-safe" role="status">
        <p className="font-bold">{t("loadingFixMe")}</p>
        <p className="text-sm text-[var(--dim)]">{t("loadingSub")}</p>
      </div>
    );
  }
  if (state.error || !state.data) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 px-4 text-center pt-safe">
        <h1 className="text-xl font-extrabold">{t("couldntLoad")}</h1>
        <p className="text-sm text-[var(--dim)]">{state.error instanceof Error ? translateServerMessage(state.error.message) : t("loadErrorFallback")}</p>
        <Btn variant="primary" onClick={() => void state.refetch()}>{t("tryAgain")}</Btn>
      </div>
    );
  }

  const data = state.data;
  // Signed in only when the server authenticated this exact user
  // (see staleSession above) — never just because the id appears
  // in the public technician list.
  const me = userId != null && data.viewerId === userId ? data.users.find((u) => u.id === userId) : undefined;

  const toastEl = toastMsg ? (
    <div role="status" className="toast-enter fixed bottom-safe-offset-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-[var(--radius)] border-[1.5px] border-[var(--toast-ring)] bg-[var(--toast-bg)] px-5 py-3 text-center text-sm font-extrabold text-[var(--toast-text)] shadow-[var(--card-shadow-hover)] sm:bottom-6">
      {toastMsg}
    </div>
  ) : null;

  if (!data.seeded) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 px-4 text-center pt-safe">
        <h1 className="text-2xl font-extrabold">{t("welcomeFixMe")}</h1>
        <p className="text-sm text-[var(--dim)]">{t("notReady")}</p>
        <Btn variant="primary" onClick={() => void state.refetch()}>{t("reload")}</Btn>
        {toastEl}
      </div>
    );
  }

  if (!me) {
    return (
      <>
        <div key={route.name} className="page-enter">
          {route.name === "login" ? (
            <Login go={go} toast={toast} onLogin={onLogin} />
          ) : route.name === "signup" ? (
            <Signup go={go} toast={toast} onLogin={onLogin} />
          ) : route.name === "forgot" ? (
            <Forgot go={go} toast={toast} />
          ) : (
            <Landing data={data} go={go} toast={toast} />
          )}
        </div>
        {route.name === "landing" && (
          <FloatingFixpert
            openLabel={t("fixpertOpen")}
            hint={t("fixpertHint")}
            paused={fixpertChatOpen}
            chatOpen={fixpertChatOpen}
            onClose={() => setFixpertChatOpen(false)}
            messages={fixpertMessages}
            setMessages={setFixpertMessages}
            onOpen={() => { setFixpertChatOpen((v) => !v); }}
          />
        )}
        {flythrough && (
          <PhoneFlythrough
            key={flythrough.id}
            reverse={flythrough.reverse}
            durationMs={flythrough.durationMs}
          />
        )}
        {toastEl}
      </>
    );
  }

  const ctx: Ctx = { data, me, go, toast, prefill, setPrefill };
  const nav = NAV[me.role];
  const activeName = route.name === "request" ? (me.role === "customer" ? "requests" : me.role === "technician" ? "incoming" : "admin-requests") : route.name;

  let page: ReactNode;
  if (route.name === "request" && route.requestId != null) {
    page = <RequestDetail ctx={ctx} requestId={route.requestId} />;
  } else if (me.role === "customer") {
    page =
      route.name === "assistant" ? <Assistant ctx={ctx} /> :
      route.name === "new-request" ? <NewRequest ctx={ctx} /> :
      route.name === "technicians" ? <Technicians ctx={ctx} /> :
      route.name === "compare" ? <Compare ctx={ctx} initialRequestId={route.requestId} /> :
      route.name === "requests" ? <MyRequests ctx={ctx} /> :
      route.name === "profile" ? <ProfileForm ctx={ctx} /> :
      <CustomerHome ctx={ctx} />;
  } else if (me.role === "technician") {
    page =
      route.name === "incoming" ? <Incoming ctx={ctx} /> :
      route.name === "quotes" ? <MyQuotes ctx={ctx} /> :
      route.name === "repairs" ? <Repairs ctx={ctx} /> :
      route.name === "services" ? <Services ctx={ctx} /> :
      route.name === "reviews" ? <TechReviews ctx={ctx} /> :
      route.name === "profile" ? <ProfileForm ctx={ctx} technician /> :
      <TechHome ctx={ctx} />;
  } else {
    page =
      route.name === "users" ? <AdminUsers ctx={ctx} /> :
      route.name === "verification" ? <AdminVerification ctx={ctx} /> :
      route.name === "admin-requests" ? <AdminRequests ctx={ctx} /> :
      route.name === "stats" ? <AdminStats ctx={ctx} /> :
      route.name === "profile" ? <ProfileForm ctx={ctx} admin /> :
      <AdminHome ctx={ctx} />;
  }

  const navList = (onNavigate?: () => void, onDark = false) => (
    <nav aria-label={t("roleNavigation", { role: t(`role.${me.role}`) })} className="space-y-1">
      {nav.map((item) => (
        <button
          key={item.name}
          type="button"
          aria-current={activeName === item.name ? "page" : undefined}
          onClick={() => { go({ name: item.name }); onNavigate?.(); }}
          className={`flex w-full items-center gap-3 rounded-full border border-transparent px-4 py-2.5 text-start text-sm font-extrabold transition duration-200 ease-out hover:translate-x-0.5 rtl:hover:-translate-x-0.5 active:scale-[0.99] ${
            activeName === item.name
              ? onDark
                ? "bg-[var(--orange)] text-[var(--on-orange)] shadow-[var(--btn-cta-shadow)]"
                : "bg-[var(--accent)] text-[var(--on-accent)] shadow-[var(--card-shadow)]"
              : onDark
                ? "text-[var(--sidebar-dim)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text)]"
                : "text-[var(--dim)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
          }`}
        >
          <span className={onDark && activeName !== item.name ? "text-[var(--sidebar-icon)]" : undefined}>{item.icon}</span> {t(item.labelKey)}
        </button>
      ))}
    </nav>
  );

  return (
    <div className={`${me.role === "customer" ? "fixpert-present" : "fixpert-absent"} min-h-screen lg:grid lg:grid-cols-[260px_1fr]`}>
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen flex-col border-e border-[var(--sidebar-border)] bg-[var(--sidebar-from)] p-4 pt-safe text-[var(--sidebar-text)] lg:flex">
        <span className="flex items-center gap-3 px-2">
          <Logo size={52} />
          <span className="font-display text-xl font-extrabold tracking-tight">FixMe</span>
        </span>
        <div className="mt-7 flex-1">{navList(undefined, true)}</div>
        <div className="border-t border-[var(--sidebar-border)] py-4">
          <PreferenceControls showLabels />
        </div>
        <div className="border-t border-[var(--sidebar-border)] pt-4">
          <div className="flex items-center gap-3 px-2">
            <span className="rounded-full ring-2 ring-[var(--forest)]"><Avatar name={me.name} src={me.avatarUrl} size={38} /></span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{me.name}</p>
              <p className="truncate text-xs text-[var(--sidebar-dim)]">{t(`role.${me.role}`)}</p>
            </div>
          </div>
          <button type="button" onClick={logout} className="mt-3 flex w-full items-center gap-3 rounded-full border border-transparent px-4 py-2.5 text-sm font-extrabold text-[var(--sidebar-dim)] transition duration-200 hover:border-[var(--sidebar-border)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text)] active:scale-[0.99]">
            <LogOut size={18} aria-hidden className="text-[var(--sidebar-icon)]" /> {t("logout")}
          </button>
        </div>
      </aside>

      <div className="min-w-0">
        {/* Mobile / tablet top bar */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-[var(--header-border)] bg-[var(--header-bg)] px-4 py-3 text-[var(--header-text)] pt-safe lg:hidden">
          <button type="button" aria-label={t("openMenu")} aria-expanded={drawer} onClick={() => setDrawer(true)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[var(--border)] bg-[var(--surface)] transition duration-200 ease-out hover:border-[var(--accent)] hover:bg-[var(--surface-alt)] active:scale-95">
            <Menu size={20} aria-hidden />
          </button>
          <span className="flex min-w-0 items-center gap-2">
            <Logo size={40} />
            <span className="font-display text-lg font-extrabold tracking-tight">FixMe</span>
          </span>
          <span className="ms-auto flex shrink-0 items-center gap-1.5">
            <PreferenceControls />
            <Avatar name={me.name} src={me.avatarUrl} size={32} />
          </span>
        </header>

        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={t("navigationMenu")}>
            <button type="button" aria-label={t("closeMenu")} className="scrim-enter absolute inset-0 bg-[var(--scrim)]" onClick={() => setDrawer(false)} />
            <div className="drawer-enter absolute inset-y-0 start-0 flex w-72 max-w-[85vw] flex-col border-e border-[var(--sidebar-border)] bg-[var(--sidebar-from)] p-4 pt-safe text-[var(--sidebar-text)]">
              <div className="mb-4 flex items-center justify-between">
                <Logo size={48} />
                <button type="button" aria-label={t("closeMenu")} onClick={() => setDrawer(false)} className="flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-[var(--sidebar-border)] text-[var(--sidebar-text)] transition duration-200 ease-out hover:border-[var(--accent)] hover:bg-[var(--sidebar-hover)] active:scale-95">
                  <X size={19} aria-hidden className="text-[var(--sidebar-icon)]" />
                </button>
              </div>
              <div className="mb-4 flex items-center gap-3">
                <Avatar name={me.name} src={me.avatarUrl} size={40} />
                <span>
                  <span className="block text-sm font-bold">{me.name}</span>
                  <span className="block text-xs text-[var(--sidebar-dim)]">{t(`role.${me.role}`)}</span>
                </span>
              </div>
              <div className="flex-1">{navList(() => setDrawer(false), true)}</div>
              <div className="border-t border-[var(--sidebar-border)] py-4">
                <PreferenceControls showLabels />
              </div>
              <button type="button" onClick={logout} className="flex items-center gap-3 rounded-full border border-transparent px-4 py-2.5 text-sm font-extrabold text-[var(--sidebar-dim)] transition duration-200 hover:border-[var(--sidebar-border)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--sidebar-text)] active:scale-[0.99]">
                <LogOut size={18} aria-hidden className="text-[var(--sidebar-icon)]" /> {t("logout")}
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto max-w-6xl px-4 py-6 pb-28 sm:px-6 lg:px-8 lg:py-8 lg:pb-10">
          <div key={`${route.name}-${route.requestId ?? ""}`} className="page-enter">
            {page}
          </div>
        </main>

        {/* Mobile bottom navigation: every destination, swipe/scroll sideways if needed */}
        <nav aria-label={t("primaryNav")} className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--header-border)] bg-[var(--surface)] pb-safe lg:hidden">
          <div className="flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {nav.map((item) => (
              <button
                key={item.name}
                type="button"
                aria-label={t(item.labelKey)}
                aria-current={activeName === item.name ? "page" : undefined}
                onClick={() => go({ name: item.name })}
                className={`flex min-h-14 min-w-[48px] flex-1 shrink-0 flex-col items-center justify-center gap-0.5 px-0.5 py-2 text-[10px] font-bold leading-tight ${
                  activeName === item.name ? "text-[var(--accent)]" : "text-[var(--dim)]"
                }`}
              >
                <span className={`flex items-center justify-center rounded-full px-3 py-1 transition duration-200 ${activeName === item.name ? "bg-[var(--orange)] text-[var(--on-orange)] shadow-[var(--btn-cta-shadow)]" : ""}`}>
                  {item.icon}
                </span>
                <span className="max-w-full truncate">{t(item.shortKey)}</span>
              </button>
            ))}
          </div>
        </nav>
      </div>
      {me.role === "customer" && (
        <FloatingFixpert
          openLabel={t("fixpertOpen")}
          hint={t("fixpertHint")}
          paused={fixpertChatOpen}
          chatOpen={fixpertChatOpen}
          onClose={() => setFixpertChatOpen(false)}
          messages={fixpertMessages}
          setMessages={setFixpertMessages}
          onOpen={() => { setFixpertChatOpen((v) => !v); }}
        />
      )}
      {flythrough && (
        <PhoneFlythrough
          key={flythrough.id}
          reverse={flythrough.reverse}
          durationMs={flythrough.durationMs}
        />
      )}
      {toastEl}
    </div>
  );
}

export function App() {
  return (
    <PreferencesProvider>
      <AppInner />
    </PreferencesProvider>
  );
}
