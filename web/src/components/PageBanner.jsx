import "./PageBanner.css";

// Presentation-only banners added above existing page content (Overview, Impact). They hold no data and touch no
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

// Overview: one stable banner. Only the background changes: the earthquake-damaged coast slowly gives way to the
// airlift (crossfade with a slow pan). No controls, no slides; reduced motion shows the airlift scene, still.
export function OverviewBanner() {
  return (
    <section className="ab-hero" aria-labelledby="ab-hero-title">
      <div className="ab-hero-scenes" aria-hidden="true">
        <Scene name="hero/earthquake-coast" widths={[960, 1600, 1914]} className="ab-hero-scene ab-hero-quake" sizes={HERO_SIZES} eager />
        <Scene name="hero/hero-airlift" widths={[960, 1600, 1912]} className="ab-hero-scene ab-hero-lift" sizes={HERO_SIZES} />
        <span className="ab-hero-shade" />
      </div>
      <div className="ab-hero-copy">
        <p className="ab-kicker">Exercise Phoenix Bridge</p>
        <h2 id="ab-hero-title" className="ab-hero-title">From the earthquake to the airlift</h2>
        <p className="ab-hero-line">
          When an earthquake damages the airfields of southern Greece, AirBridge plans which aircraft carry which
          relief, where and when.
        </p>
      </div>
      <p className="ab-credit">Illustrations: AI-generated, fictional scenes</p>
    </section>
  );
}

// Impact: a compact image header above the page's existing heading.
export function ImpactBanner() {
  return (
    <div className="ab-strip" role="img" aria-label="Illustration: relief cargo unloaded from a transport aircraft">
      <Scene name="impact/relief-unloading" widths={[800, 1400]} className="ab-strip-scene" sizes="(min-width: 1500px) 1440px, 100vw" />
      <span className="ab-strip-shade" aria-hidden="true" />
      <p className="ab-strip-label" aria-hidden="true"><span className="ab-kicker">On the ground</span>What each plan means for the people waiting for aid</p>
      <p className="ab-credit" aria-hidden="true">Illustration: AI-generated, fictional scene</p>
    </div>
  );
}
