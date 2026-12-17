// Thin dusk mist drifting over the sea: a small WebGL2 shader (domain-warped value noise), drawn at half resolution
// because mist is soft anyway. set({ amount }) fades it in (0..1). Holds still when `still` is true (reduced motion),
// and stops drawing while the hero is off screen.

const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 u_res; uniform float u_time, u_amount;
out vec4 color;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return v; }
void main() {
  vec2 uv = gl_FragCoord.xy / u_res; vec2 p = uv * vec2(u_res.x / u_res.y, 1.) * 1.25;
  float t = u_time * .018;
  vec2 q = vec2(fbm(p + vec2(t, 0.)), fbm(p + vec2(3.1, 1.7) - vec2(t * .6, 0.)));
  float m = fbm(p * .9 + q * 1.6 + vec2(t * 1.4, t * .2));
  float cover = smoothstep(.44, .84, m);                         // sparse wisps, never a blanket
  float band = mix(.22, 1., smoothstep(.3, 1., uv.y));           // gathers toward the horizon haze at the top
  float a = cover * band * u_amount * .46;
  color = vec4(vec3(.86, .85, .90) * a, a);                      // premultiplied: cool lavender grey, like the video's haze
}`;

export function mountMist(el, { still = false } = {}) {
  const canvas = document.createElement("canvas");
  el.appendChild(canvas);
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  if (!gl) { canvas.remove(); return null; }

  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return null; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = { res: gl.getUniformLocation(prog, "u_res"), time: gl.getUniformLocation(prog, "u_time"), amount: gl.getUniformLocation(prog, "u_amount") };

  let amount = 0, raf = 0, visible = true;
  const t0 = performance.now() - 40000; // start mid-drift, not on the noise's origin
  const size = () => {
    const s = 0.5 * Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(el.clientWidth * s));
    canvas.height = Math.max(1, Math.round(el.clientHeight * s));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  const draw = () => {
    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.time, still ? 40 : (performance.now() - t0) / 1000);
    gl.uniform1f(U.amount, amount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const frame = () => { raf = 0; draw(); if (!still && visible) raf = requestAnimationFrame(frame); };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  const ro = new ResizeObserver(() => { size(); kick(); });
  ro.observe(el);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); });
  io.observe(el);
  size(); kick();

  return {
    set({ amount: a }) { amount = a; kick(); },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); gl.getExtension("WEBGL_lose_context")?.loseContext(); canvas.remove(); },
  };
}
