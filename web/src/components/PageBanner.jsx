import "./PageBanner.css";

// Presentation-only imagery: the Overview hero's backdrop and the Impact header. They hold no data and touch no
// existing component: every class is prefixed ab- and styled in PageBanner.css. The photographs are AI-generated,
// fictional illustrations (public/airbridge/, originals kept next to WebP/AVIF derivatives).
const BASE = "/airbridge";

function Scene({ name, widths, className, sizes, eager }) {
  const set = (ext) => widths.map((w) => `${BASE}/${name}-${w}.${ext} ${w}w`).join(", ");
  return (
    <picture className={className}>
      <source type="image/avif" srcSet={set("avif")} sizes={sizes} />
      <source type="image/webp" srcSet={set("webp")} sizes={sizes} />
      <img src={`${BASE}/${name}.png`} alt="" decoding="async" loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"} />
    </picture>
  );
}

const HERO_SIZES = "(min-width: 1500px) 1440px, 100vw";

// Overview hero backdrop: the earthquake-damaged coast slowly gives way to the airlift (crossfade with a slow pan).
// It sits behind the existing hero content; no controls, no slides. Reduced motion shows the airlift scene, still.
export function HeroScenes() {
  return (
    <div className="ab-hero-scenes" aria-hidden="true">
      <Scene name="hero/earthquake-coast" widths={[960, 1600, 1914]} className="ab-hero-scene ab-hero-quake" sizes={HERO_SIZES} eager />
      <Scene name="hero/hero-airlift" widths={[960, 1600, 1912]} className="ab-hero-scene ab-hero-lift" sizes={HERO_SIZES} />
      <span className="ab-hero-shade" />
    </div>
  );
}

// Impact: a compact image header above the page's existing heading.
export function ImpactBanner() {
  return (
    <div className="ab-strip" role="img" aria-label="Illustration: relief cargo unloaded from a transport aircraft">
      <Scene name="impact/relief-unloading" widths={[800, 1400]} className="ab-strip-scene" sizes="(min-width: 1500px) 1440px, 100vw" />
      <span className="ab-strip-shade" aria-hidden="true" />
      <p className="ab-strip-label" aria-hidden="true"><span className="ab-kicker">On the ground</span>What each plan means for the people waiting for aid</p>
    </div>
  );
}
