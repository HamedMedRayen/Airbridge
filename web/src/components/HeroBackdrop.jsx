import { useEffect, useLayoutEffect, useRef } from "react";
import usePrefersReducedMotion from "../hooks/usePrefersReducedMotion.js";
import { createLadder, ease, lerp, part, wipe } from "../hero/ladder.js";
import { RAYS, mountGodRays } from "../hero/godRays.js"; // Paper Shaders itself is loaded lazily in there
import { mountMist } from "../hero/mist.js";

const READY_TIMEOUT = 2500; // ms: start the effects even if the video is slow to arrive
// Mist adds haze to a clear sky. The storm video already fills the sky with cloud, so it would add nothing: off.
const WITH_MIST = false;

// The hero's backdrop: the C-130 storm-flight video, then effects that arrive one at a time when the page opens
// (smallest first, biggest last) and stay:
//   1. Background text: ΓΕΦΥΡΑ ("bridge"), the project's name in the language of the place, written into the empty sky band
//   (Mist: thin haze drifting over the sea; only with WITH_MIST, for a clear-sky video)
//   2. God rays: light breaking through the storm from the top right, kept off the headline
// Layer order, bottom to top: video, shade (keeps the type readable), rays, mist, text; the interface sits above all of it
// and never moves. The shaders load after the headline is on screen; without WebGL2 the video plays on its own.
// Reduced motion: a still frame with the plane in it, and the effects shown in their final state, frozen.
export default function HeroBackdrop() {
  const reduced = usePrefersReducedMotion();
  const video = useRef(null), rays = useRef(null), mist = useRef(null), words = useRef(null);

  // the video plays only while the hero is on screen
  useEffect(() => {
    const v = video.current;
    if (!v || reduced || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { e.isIntersecting ? v.play?.()?.catch?.(() => {}) : v.pause?.(); });
    io.observe(v);
    return () => io.disconnect();
  }, [reduced]);

  const fx = typeof window !== "undefined" && typeof window.WebGL2RenderingContext !== "undefined"; // jsdom, old browsers: no effects

  // before the first paint: the effects start hidden (state 0), so nothing flashes while the shaders load
  useLayoutEffect(() => {
    if (!fx) return;
    wipe(words.current, 0, 0);
    mist.current.style.opacity = rays.current.style.opacity = "0";
  }, [fx]);

  useEffect(() => {
    if (!fx) return;
    let cancelled = false, ladder = null;
    const mounted = [];

    (async () => {
      const v = video.current;
      const videoReady = !v || v.readyState >= 2 ? Promise.resolve()
        : new Promise((r) => v.addEventListener("loadeddata", r, { once: true }));
      const r = await mountGodRays(rays.current, { still: reduced }).catch(() => null);
      const m = WITH_MIST ? mountMist(mist.current, { still: reduced }) : null;
      [r, m].forEach((x) => x && mounted.push(x));
      await Promise.race([Promise.all([videoReady, document.fonts?.ready]), new Promise((res) => setTimeout(res, READY_TIMEOUT))]);
      if (cancelled) return;

      ladder = createLadder([
        { name: "Background text", dur: 0.7, ease: ease.linear, apply: (p) => wipe(words.current, 0, ease.inOut(p)) },
        WITH_MIST && { name: "Mist", dur: 1.0, ease: ease.soft, apply: (p) => { mist.current.style.opacity = part(p, 0, 0.5); m?.set({ amount: p }); } },
        { name: "God rays", dur: 1.2, ease: ease.soft,
          apply: (p) => { rays.current.style.opacity = part(p, 0, 0.3); r?.setIntensity(lerp(0, RAYS.intensity, p)); } },
      ].filter(Boolean), { reduced });
      ladder.play();
    })();

    return () => { cancelled = true; ladder?.stop(); mounted.forEach((x) => x.dispose()); };
  }, [fx, reduced]);

  return (
    <div className="hero-backdrop" aria-hidden="true">
      {reduced
        ? <img className="hero-video" src="/video/hero-still.jpg" alt="" />
        : <video ref={video} className="hero-video" src="/video/hero.mp4" poster="/video/hero-poster.jpg"
            autoPlay muted loop playsInline preload="auto" disablePictureInPicture />}
      <div className="hero-video-shade" />
      <div ref={rays} className="hero-rays" />
      <div ref={mist} className="hero-mist" />
      <p ref={words} className="hero-words" lang="el">ΓΕΦΥΡΑ</p>
    </div>
  );
}
