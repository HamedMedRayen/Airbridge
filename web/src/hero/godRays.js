// Dusk light reaching down into the scene from the bright haze at the top of the video: Paper Shaders' god-rays
// (Apache-2.0, https://shaders.paper.design), loaded only when the hero mounts its effects, so it never delays the
// headline. Numbers start from the skill's "sun in air" recipe, recoloured for a dusk over the sea.
export const RAYS = {
  fit: "cover", scale: 1.1, offsetX: 0.32, offsetY: -0.8,
  colorBack: "#00000000", colorBloom: "#f3d9b8",
  colors: ["#f6e2c480", "#e8c7a059", "#fff1dc40"],
  density: 0.32, spotty: 0.28, midSize: 0.15, midIntensity: 0.7, intensity: 0.6, bloom: 0.35, speed: 0.35,
};

export async function mountGodRays(el, { still = false } = {}) {
  // destructured, so the bundler keeps only these out of Paper's ~40 shaders
  const { ShaderMount, ShaderFitOptions, getShaderColorFromString, getShaderNoiseTexture, godRaysFragmentShader } =
    await import("@paper-design/shaders");
  const PS = { ShaderMount, ShaderFitOptions, getShaderColorFromString, godRaysFragmentShader };
  const noise = getShaderNoiseTexture();
  await noise.decode?.().catch(() => {});
  const uniforms = (p) => ({
    u_fit: PS.ShaderFitOptions[p.fit], u_scale: p.scale, u_rotation: 0, u_offsetX: p.offsetX, u_offsetY: p.offsetY,
    u_originX: 0.5, u_originY: 0.5, u_worldWidth: 0, u_worldHeight: 0,
    u_colorBack: PS.getShaderColorFromString(p.colorBack), u_colorBloom: PS.getShaderColorFromString(p.colorBloom),
    u_colors: p.colors.map(PS.getShaderColorFromString), u_colorsCount: p.colors.length,
    u_density: p.density, u_spotty: p.spotty, u_midSize: p.midSize, u_midIntensity: p.midIntensity,
    u_intensity: p.intensity, u_bloom: p.bloom, u_noiseTexture: noise,
  });
  const params = { ...RAYS, intensity: 0 };
  // min pixel ratio 1 and a 1080p cap: the rays are soft, so full 2x rendering would only cost GPU time
  const mount = new PS.ShaderMount(el, PS.godRaysFragmentShader, uniforms(params), undefined, still ? 0 : RAYS.speed, 0, 1, 1920 * 1080);
  return {
    setIntensity(v) { mount.setUniforms({ u_intensity: v }); }, // called every frame of the step: one uniform only
    dispose() { mount.dispose(); },
  };
}
