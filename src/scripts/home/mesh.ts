// Slow mesh gradient in the site's gold, drawn on a small buffer and stretched by the browser.
// Each colour is a Gaussian pool drifting on its own Lissajous path; pools blend by weight, so
// there are no edges anywhere. One low-frequency warp keeps the shapes organic. The pointer adds
// a pale pool of its own. Draws from the page's single loop, and only while on screen.
//
// GLSL 1.00 so the same shader runs on a WebGL2 or a WebGL1 context. Without either, the canvas
// stays hidden and the CSS gradient underneath it is the fallback.

import { onFrame, watchVisible } from './engine';

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uMouse;
uniform float uHover;
uniform float uScroll;
uniform float uEnergy;
uniform float uIntro;
uniform float uGain;
uniform float uCenterDark;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec2 toP(vec2 q, float asp) { return (q - 0.5) * vec2(asp, 1.0); }

void pool(vec2 p, float asp, float t, vec2 c, vec2 a, vec2 f, float ph, float r, vec3 col, float gain, inout vec3 acc, inout float wsum) {
  vec2 ctr = toP(c + a * vec2(sin(t * f.x + ph), cos(t * f.y + ph * 1.3)), asp);
  vec2 d = p - ctr;
  float w = exp(-dot(d, d) / (r * r)) * gain;
  acc += col * w;
  wsum += w;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  vec2 p = toP(uv, asp);
  vec2 m = toP(uMouse, asp);
  float t = uTime * 0.14;

  // Scrolling lifts the field and pushes the camera in a little.
  p.y -= uScroll * 0.42;
  p *= 1.0 - uScroll * 0.2;

  vec2 warp = vec2(noise(p * 0.9 + vec2(t * 0.3, 0.0)), noise(p * 0.9 + vec2(4.3, -t * 0.25))) - 0.5;
  p += warp * (0.45 + uEnergy * 0.35);

  vec3 ground = vec3(0.055, 0.05, 0.045);
  vec3 acc = ground * 0.9;
  float wsum = 0.9;
  float lift = 0.65 + uEnergy * 0.7;
  pool(p, asp, t, vec2(0.80, 0.80), vec2(0.10, 0.07), vec2(0.50, 0.70), 0.0, 0.34, vec3(0.95, 0.79, 0.31), lift, acc, wsum);       // gold
  pool(p, asp, t, vec2(0.16, 0.22), vec2(0.08, 0.08), vec2(0.60, 0.40), 2.1, 0.36, vec3(0.83, 0.62, 0.20), 0.9 * lift, acc, wsum); // deep gold
  pool(p, asp, t, vec2(0.92, 0.18), vec2(0.06, 0.09), vec2(0.45, 0.65), 4.0, 0.30, vec3(0.60, 0.30, 0.08), 1.0, acc, wsum);        // ember
  pool(p, asp, t, vec2(0.40, 0.62), vec2(0.12, 0.06), vec2(0.35, 0.50), 1.2, 0.40, vec3(0.36, 0.26, 0.12), 0.6, acc, wsum);        // bronze
  pool(p, asp, t, vec2(0.10, 0.88), vec2(0.05, 0.05), vec2(0.40, 0.30), 3.3, 0.40, vec3(0.09, 0.07, 0.05), 1.6, acc, wsum);        // umber
  pool(p, asp, t, vec2(0.50, 0.50), vec2(0.04, 0.03), vec2(0.30, 0.40), 5.0, 0.42, vec3(0.035, 0.034, 0.036), 2.6 * uCenterDark, acc, wsum); // ink, keeps the text zone dark
  vec3 col = acc / wsum;

  // A warm hot spot, stretched sideways.
  vec2 hs = toP(vec2(0.70, 0.30) + 0.06 * vec2(sin(t * 0.8), cos(t * 0.6)), asp);
  vec2 dh = (p - hs) * vec2(0.7, 1.6);
  col = mix(col, vec3(1.0, 0.88, 0.58), exp(-dot(dh, dh) / 0.02) * 0.32 * lift);
  // The pointer's own pool of pale gold.
  vec2 dp = toP(uv, asp) - m;
  col = mix(col, vec3(1.0, 0.9, 0.62), exp(-dot(dp, dp) / 0.05) * uHover * 0.3);
  // Edges sink into the ground.
  col *= mix(0.55, 1.0, 1.0 - smoothstep(0.35, 1.1, length((uv - 0.5) * vec2(1.0, 1.25))));

  col *= uGain;
  col = mix(ground, col, uIntro);
  // Dither so the long gradients never band.
  col += (hash(gl_FragCoord.xy + floor(uTime * 24.0) * 7.0) - 0.5) * (3.0 / 255.0);
  gl_FragColor = vec4(col, 1.0);
}
`;

const UNIFORMS = ['uRes', 'uTime', 'uMouse', 'uHover', 'uScroll', 'uEnergy', 'uIntro', 'uGain', 'uCenterDark'] as const;
type U = (typeof UNIFORMS)[number];

export interface MeshOptions {
  reduced: boolean;
  /** Overall brightness. */
  gain?: number;
  /** 1 keeps a dark pool in the middle for text, 0 lets the light fill the panel. */
  centerDark?: number;
  /** Element whose pointer movement feeds the light; null for none. */
  pointerArea?: HTMLElement | null;
}

export class Mesh {
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private u = {} as Record<U, WebGLUniformLocation | null>;
  private stopFrame: (() => void) | null = null;
  private stopVisible: () => void;
  private ro: ResizeObserver | null = null;
  private visible = false;
  private started = -1;
  private time = Math.random() * 40;
  private mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, hover: 0, thover: 0 };
  scroll = 0;
  energy = 0;
  private _paused = false;

  /** Stop drawing while fully hidden by the page (on screen, but faded out). */
  set paused(v: boolean) {
    if (v === this._paused) return;
    this._paused = v;
    this.sync();
  }

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: MeshOptions,
  ) {
    this.init();
    this.stopVisible = watchVisible(canvas, (v) => {
      this.visible = v;
      this.sync();
    });
    if (this.program && 'ResizeObserver' in window) {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(canvas);
    }
    const area = opts.pointerArea;
    if (area && this.program && matchMedia('(hover: hover) and (pointer: fine)').matches && !opts.reduced) {
      area.addEventListener('pointermove', (e) => this.pointer(e.clientX, e.clientY, true), { passive: true });
      area.addEventListener('pointerleave', () => (this.mouse.thover = 0), { passive: true });
    }
  }

  /** True when WebGL is drawing; otherwise the CSS gradient under the canvas shows. */
  get ok() {
    return !!this.program;
  }

  private init() {
    const attrs: WebGLContextAttributes = { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: false };
    const gl = (this.canvas.getContext('webgl2', attrs) || this.canvas.getContext('webgl', attrs)) as WebGLRenderingContext | null;
    if (!gl) return;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn('[mesh]', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[mesh]', gl.getProgramInfoLog(prog));
      return;
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const n of UNIFORMS) this.u[n] = gl.getUniformLocation(prog, n);
    this.gl = gl;
    this.program = prog;
    this.canvas.addEventListener('webglcontextlost', this.onLost, false);
    this.resize();
  }

  private onLost = (e: Event) => {
    // The CSS gradient takes over; no restore attempt, the page stays usable as it is.
    e.preventDefault();
    this.program = null;
    this.canvas.classList.remove('is-on');
    this.sync();
  };

  private pointer(cx: number, cy: number, inside: boolean) {
    const r = this.canvas.getBoundingClientRect();
    this.mouse.tx = r.width ? (cx - r.left) / r.width : 0.5;
    this.mouse.ty = r.height ? 1 - (cy - r.top) / r.height : 0.5;
    this.mouse.thover = inside ? 1 : 0;
  }

  private resize() {
    const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
    // All soft light: a small buffer is plenty, and the browser's upscale smooths it further.
    const scale = Math.min(window.devicePixelRatio || 1, 1.5) * (phone ? 0.28 : 0.4);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * scale));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this.opts.reduced && this.visible) this.draw(0);
  }

  /** Subscribe to the page loop only while visible (and animated). */
  private sync() {
    const run = this.visible && !this._paused && !!this.program && !this.opts.reduced;
    if (run && !this.stopFrame) this.stopFrame = onFrame((_t, dt) => this.draw(dt));
    else if (!run && this.stopFrame) {
      this.stopFrame();
      this.stopFrame = null;
    }
    // Reduced motion: one still frame, fully lit, no drift.
    if (this.opts.reduced && this.visible && this.program) this.draw(0);
  }

  private intro() {
    if (this.opts.reduced) return 1;
    if (this.started < 0) return 0;
    const k = Math.min(1, (performance.now() - this.started) / 1400);
    return 1 - (1 - k) ** 3;
  }

  private draw(dt: number) {
    const gl = this.gl;
    if (!gl || !this.program) return;
    if (this.started < 0) {
      this.started = performance.now();
      this.canvas.classList.add('is-on');
    }
    this.time += dt;
    const m = this.mouse;
    const ease = 1 - Math.exp(-dt * 4);
    m.x += (m.tx - m.x) * ease;
    m.y += (m.ty - m.y) * ease;
    m.hover += (m.thover - m.hover) * (1 - Math.exp(-dt * 2.5));

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    const u = this.u;
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uTime, this.time);
    gl.uniform2f(u.uMouse, m.x, m.y);
    gl.uniform1f(u.uHover, m.hover);
    gl.uniform1f(u.uScroll, this.scroll);
    gl.uniform1f(u.uEnergy, this.energy);
    gl.uniform1f(u.uIntro, this.intro());
    gl.uniform1f(u.uGain, this.opts.gain ?? 1);
    gl.uniform1f(u.uCenterDark, this.opts.centerDark ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.stopFrame?.();
    this.stopVisible();
    this.ro?.disconnect();
    (this.gl?.getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext();
  }
}
