/* Fixpert — the FixMe AI assistant.
 *
 * The character is the user-supplied realistic falcon (front-facing,
 * blue-grey plumage, spread wings, red Sharingan eyes, yellow beak),
 * used as the ONLY Fixpert mascot. The supplied image was segmented
 * from its dark background into transparent layers from its own
 * pixels — outer wings, inner wings, body (with the tail fan) and
 * head (assets/fixpert-falcon-*.webp, one shared canvas) — so
 * the bird genuinely flies: both wings flap continuously around the
 * shoulder joints, the outer wing sections lag the inner sections
 * around the wrist joints like real flight feathers, the body rises
 * and sinks in sync with the wingbeat, and the head counter-moves so
 * the face and eyes stay visually stable. Appearance is preserved;
 * no other bird, no generated character, no old illustrated mascot.
 *
 * FloatingFixpert is the single mascot instance, and he physically
 * travels through the page as it scrolls — he is NOT position:fixed
 * and does not hold one viewport spot. The outer travel wrapper is
 * position:absolute on the RIGHT side of the document (right: 25px
 * on desktop, tighter on mobile; physical `right`, so he stays on
 * the right in RTL too) and its translateY is driven from
 * window.scrollY: scroll progress (scrollY / max scroll) maps his
 * viewport height from near the top of the screen at the top of the
 * page to near the bottom at the end of the page, so scrolling down
 * flies him down the screen and scrolling up flies him back up,
 * always on the right, never horizontally, diagonally or randomly.
 * The travel transform lives only on that outer wrapper and is
 * smoothed with frame-rate-independent interpolation; the wing
 * layers, body bob and head counter-move animate on inner elements,
 * so the two motions never fight over one transform. Clicking opens
 * the assistant (or the existing login gate for visitors) directly.
 * Reduced-motion: wings still, and the travel position snaps to the
 * scroll position with no trailing glide. */

import { useLayoutEffect, useRef, useState } from "react";
import { FixpertChat } from "./fixpert-chat";
import wingOuterL from "./assets/fixpert-falcon-wing-outer-l.webp";
import wingInnerL from "./assets/fixpert-falcon-wing-inner-l.webp";
import wingOuterR from "./assets/fixpert-falcon-wing-outer-r.webp";
import wingInnerR from "./assets/fixpert-falcon-wing-inner-r.webp";
import falconBody from "./assets/fixpert-falcon-body.webp";
import falconHead from "./assets/fixpert-falcon-head.webp";

export type FixpertState = "idle" | "thinking" | "responding" | "success" | "needs-info";

/* Joint positions on the shared 1024x398 layer canvas, as percentages:
   shoulders where the wings meet the body, wrists where the outer
   wing sections articulate. */
const SHOULDER_L = "41.6% 37%";
const SHOULDER_R = "58.4% 37%";
const WRIST_L = "26.4% 39%";
const WRIST_R = "73.6% 37%";

function Layer({ src }: { src: string }) {
  return (
    <img
      src={src}
      alt=""
      aria-hidden
      draggable={false}
      className="pointer-events-none absolute inset-0 h-full w-full select-none"
    />
  );
}

/** The flying falcon: layered wing rig over one shared canvas.
 *  Draw order outer wings -> inner wings -> body -> head, with soft
 *  overlapping cut edges so the joints never open a gap mid-flap. */
function FlyingFalcon() {
  return (
    <span
      aria-hidden
      className="falcon-bob relative block aspect-[1024/398] w-full drop-shadow-[0_12px_16px_rgba(6,35,30,0.4)]"
    >
      {/* Left wing: inner section rotates at the shoulder, the outer
          section adds its own lagged rotation at the wrist. */}
      <span className="falcon-wing-l absolute inset-0" style={{ transformOrigin: SHOULDER_L }}>
        <span className="falcon-wing-outer-l absolute inset-0" style={{ transformOrigin: WRIST_L }}>
          <Layer src={wingOuterL} />
        </span>
        <Layer src={wingInnerL} />
      </span>
      {/* Right wing, mirrored. */}
      <span className="falcon-wing-r absolute inset-0" style={{ transformOrigin: SHOULDER_R }}>
        <span className="falcon-wing-outer-r absolute inset-0" style={{ transformOrigin: WRIST_R }}>
          <Layer src={wingOuterR} />
        </span>
        <Layer src={wingInnerR} />
      </span>
      {/* Body rises on the downstroke, sinks on the recovery. */}
      <span className="falcon-body absolute inset-0">
        <Layer src={falconBody} />
      </span>
      {/* Head counter-moves against the body bob, keeping the face
          and Sharingan eyes steady while the wings beat. */}
      <span className="falcon-head absolute inset-0">
        <Layer src={falconHead} />
      </span>
    </span>
  );
}

/** The element that actually scrolls the page around Fixpert: the
 *  nearest scrollable ancestor if the shell scrolls an inner
 *  container, otherwise the document itself (window.scrollY). */
function pageScroller(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement;
  while (node && node !== document.documentElement) {
    if (node.scrollHeight > node.clientHeight + 1) {
      const overflowY = getComputedStyle(node).overflowY;
      if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") return node;
    }
    node = node.parentElement;
  }
  return null;
}

/** Target translateY for the travel wrapper at the current scroll
 *  position. Scroll progress through the whole page (scrollY / max
 *  scroll) maps Fixpert's screen height from `start` (below the
 *  header, at the top of the page) to `end` (above the bottom edge /
 *  mobile bottom nav, at the end of the page), so scrolling down
 *  flies him down the screen and scrolling up flies him back up.
 *  The desired screen height is converted into a transform by
 *  measuring where the wrapper sits with its current transform
 *  removed, which keeps the maths correct whatever the containing
 *  block or scrolling element is. On a page too short to scroll he
 *  rests at `start`. */
function travelTargetY(el: HTMLElement, appliedY: number): number {
  const scroller = pageScroller(el);
  const scrollTop = scroller ? scroller.scrollTop : window.scrollY;
  const viewportH = scroller ? scroller.clientHeight : window.innerHeight;
  const viewportTop = scroller ? scroller.getBoundingClientRect().top : 0;
  const scrollHeight = scroller ? scroller.scrollHeight : document.documentElement.scrollHeight;
  const maxScroll = Math.max(0, scrollHeight - viewportH);
  const progress = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;
  const mobile = window.innerWidth < 640;
  const start = mobile ? 84 : 120;
  const end = Math.max(start, viewportH - el.offsetHeight - (mobile ? 92 : 36));
  const desiredScreenTop = viewportTop + start + (end - start) * progress;
  const untransformedScreenTop = el.getBoundingClientRect().top - appliedY;
  return desiredScreenTop - untransformedScreenTop;
}

/** The one and only Fixpert: absolute on the RIGHT side of the
 *  document, flying down and up the screen with the page scroll.
 *  Physical `right` is used deliberately so Fixpert stays on the
 *  right in RTL too, and it never changes — only the wrapper's
 *  translateY moves. z-index sits above page content and the sticky
 *  header but below the drawer (z-40) and toast (z-50). */
export function FloatingFixpert({
  onOpen,
  openLabel,
  hint,
  paused = false,
  chatOpen = false,
  onClose,
  messages,
  setMessages,
}: {
  onOpen: () => void;
  openLabel: string;
  hint: string;
  paused?: boolean;
  chatOpen?: boolean;
  onClose?: () => void;
  messages?: any[];
  setMessages?: (m: any[] | ((prev: any[]) => any[])) => void;
}) {
  const [hovering, setHovering] = useState(false);
  const travelRef = useRef<HTMLDivElement>(null);
  /* While the chat panel is open the bird holds still: no scroll travel
     and no wing/body/head animation (CSS .falcon-paused). A ref keeps the
     running animation loop in sync without restarting the effect. */
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  /* Scroll-linked travel with smooth interpolation. Each step eases
     the wrapper's translateY toward the scroll-derived target
     (exponential smoothing, ~85ms time constant, so he trails the
     scroll slightly like a bird catching up rather than jerking).
     Steps run on rAF and directly from scroll/resize events (capture
     phase, so an inner scrolling container counts too), with a
     timeout fallback so the glide always settles even if a frame is
     dropped. The transform is written straight to the DOM — no React
     state, no re-render per frame — and only on this outer wrapper,
     leaving the inner wing/body/head animations untouched. Big
     jumps (route change, anchor jump, reduced motion) snap instead
     of gliding across the page. */
  useLayoutEffect(() => {
    const el = travelRef.current;
    if (!el) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let applied = 0;
    let current = travelTargetY(el, applied);
    const apply = () => {
      if (Math.abs(current - applied) < 0.05) return;
      applied = current;
      el.style.transform = `translate3d(0, ${current.toFixed(2)}px, 0)`;
    };
    apply();

    let raf = 0;
    let timer = 0;
    let last = performance.now();
    const step = () => {
      // Keep travelling with the page even while the chat is open, so the
      // eagle descends together with the chat panel on scroll. Wing/body/head
      // animation is still paused via the .falcon-paused CSS class.
      const now = performance.now();
      const dt = Math.min(64, Math.max(0, now - last));
      last = now;
      const target = travelTargetY(el, applied);
      const diff = target - current;
      if (reducedMotion.matches || Math.abs(diff) > window.innerHeight || Math.abs(diff) < 0.05) {
        current = target;
      } else {
        current += diff * (1 - Math.exp(-dt / 85));
      }
      apply();
      return Math.abs(target - current) > 0.05;
    };
    const tick = () => {
      raf = 0;
      if (step()) schedule();
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(tick);
      if (!timer) {
        timer = window.setTimeout(() => {
          timer = 0;
          if (step()) schedule();
        }, 70);
      }
    };
    const onScrollOrResize = () => {
      if (step()) schedule();
    };
    schedule();
    window.addEventListener("scroll", onScrollOrResize, { capture: true, passive: true });
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("scroll", onScrollOrResize, { capture: true });
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, []);

  return (
    <div
      ref={travelRef}
      data-fixpert-travel
      className={`pointer-events-none absolute right-3.5 top-0 z-[35] will-change-transform sm:right-[25px]${(paused || chatOpen) ? " falcon-paused" : ""}`}
    >
      <div className="relative">
        {/* Hint bubble: hover/focus only, fades in place above Fixpert
            (opacity only — no transform movement). Desktop only so it
            never covers mobile content. */}
        <p
          aria-hidden
          className={`pointer-events-none absolute bottom-full right-0 mb-2 hidden w-max max-w-[13.5rem] rounded-[var(--radius)] border-[1.5px] border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px] font-bold leading-snug text-[var(--text)] shadow-[var(--card-shadow)] transition-opacity duration-200 sm:block ${
            hovering ? "opacity-100" : "opacity-0"
          }`}
        >
          <span className="mb-0.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-[var(--accent)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--orange)]" aria-hidden />
            Fixpert
          </span>
          {hint}
        </p>
        <button
          type="button"
          onClick={onOpen}
          aria-label={openLabel}
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => setHovering(false)}
          onFocus={() => setHovering(true)}
          onBlur={() => setHovering(false)}
          className="pointer-events-auto relative block w-[124px] cursor-pointer rounded-[var(--radius)] outline-none focus-visible:ring-4 focus-visible:ring-[var(--focus-ring)] sm:w-[196px] lg:w-[224px]"
        >
          <FlyingFalcon />
          <span className="mx-auto -mt-1 block w-max whitespace-nowrap rounded-full border border-transparent bg-[var(--orange)] px-3 py-0.5 text-[11px] font-extrabold tracking-wide text-[var(--on-orange)] shadow-[var(--btn-cta-shadow)]">
            Fixpert
          </span>
        </button>
        {chatOpen && onClose && messages && setMessages && (
          <div className="pointer-events-auto mt-2">
            <FixpertChat
              open={true}
              onClose={onClose}
              messages={messages}
              setMessages={setMessages}
            />
          </div>
        )}
      </div>
    </div>
  );
}
