import type { CSSProperties } from "react";
import heroExplodedPhone from "./assets/hero-exploded-phone.webp";
import repairCloseup from "./assets/repair-closeup.jpg";
import phoneLayers from "./assets/phone-layers.webp";

/* 3D Phone Components Fly-Through — the page transition between the
   landing page and Login / Sign Up / Forgot (and back).
 *
 * The scene is built only from the site's existing photographic
 * assets, layered as planes at different depths (theme.css,
 * .flythrough). It is fast (500–650ms) and moves in ONE straight
 * forward direction only — the camera orientation never changes,
 * nothing turns, rotates or spirals:
 *   Scene 1 — Enter the phone: the exploded-smartphone hero image
 *     fills the screen and the camera pushes straight into its
 *     motherboard until the components rush past with motion blur.
 *   Scene 2 — Fly between components: the micro-soldering
 *     motherboard close-up rushes straight beneath the camera as
 *     an angled floor plane while the layered phone internals, the
 *     display glass, the camera modules and the bottom connectors
 *     pass on either side and overhead at fixed angles, each
 *     blurred by speed and masked into the dark interior so no
 *     rectangular photo edges show.
 *   Scene 3 — Exit: the planes rush past, a soft cream
 *     bloom opens, and the overlay dissolves directly into the
 *     destination page settling into place underneath.
 * Returning to the landing page plays the same straight
 * trajectory in reverse — the camera pulls back out of the
 * components into the hero image.
 *
 * Orchestration (preload, route swap under the opaque scene,
 * history, reduced-motion and mobile handling) lives in go() in
 * App.tsx; this component is purely the visual scene. */

const SOURCES = [heroExplodedPhone, repairCloseup, phoneLayers];

/* Decode the scene's images before the flight starts so no plane
   pops in mid-journey. Capped so a slow decode can never hold
   navigation hostage — the images are already on the landing and
   auth pages, so this normally resolves immediately. */
export function preloadFlythroughAssets(): Promise<void> {
  const decode = Promise.all(
    SOURCES.map((src) => {
      const img = new Image();
      img.src = src;
      return typeof img.decode === "function"
        ? img.decode().catch(() => undefined)
        : Promise.resolve(undefined);
    }),
  ).then(() => undefined);
  const cap = new Promise<void>((resolve) => window.setTimeout(resolve, 120));
  return Promise.race([decode, cap]);
}

export function PhoneFlythrough({
  reverse,
  durationMs,
}: {
  reverse: boolean;
  durationMs: number;
}) {
  const bg = (src: string): CSSProperties => ({ backgroundImage: `url(${src})` });
  return (
    <div
      aria-hidden="true"
      className={`flythrough${reverse ? " flythrough-reverse" : ""}`}
      style={{ "--fly-duration": `${durationMs}ms` } as CSSProperties}
    >
      <div className="fly-scene">
        <div className="fly-plane fly-base" style={bg(heroExplodedPhone)} />
        <div className="fly-plane fly-board" style={bg(repairCloseup)} />
        <div className="fly-plane fly-layers" style={bg(phoneLayers)} />
        <div className="fly-plane fly-glass" style={bg(heroExplodedPhone)} />
        <div className="fly-plane fly-cameras" style={bg(heroExplodedPhone)} />
        <div className="fly-plane fly-connectors" style={bg(heroExplodedPhone)} />
        <div className="fly-vignette" />
        <div className="fly-bloom" />
      </div>
    </div>
  );
}
