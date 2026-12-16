import { useEffect, useRef } from 'react';

/**
 * <HeroOcean /> — animated sunrise-over-ocean hero background.
 *
 * Technique: real-time WebGL fragment shaders (same approach as the measured
 * reference at solare.cc/assets/app.js — physically-based single-scattering
 * atmosphere LUT, fbm cloud deck, noise + wave-sum ocean with sun glitter and
 * bloom, ACES tonemapping + grain). A separate 2D canvas pass adds hot-air
 * balloon silhouettes drifting across the sky; clicking/tapping the water
 * sends out a ripple ring. Automatically adapts its internal render scale
 * to hold ~60fps and pauses when off-screen or the tab is hidden.
 *
 * Falls back to a CSS horizon gradient if WebGL or highp floats are missing,
 * or when the user prefers reduced motion.
 */

/* ───────────── Geometry / scene helpers (CPU side) ───────────── */

type V3 = [number, number, number];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const F = 1.6; // focal length (screen-height units)
const CAM_H = 2.2; // camera height above sea (m)
const BASE_PITCH = 0.165; // horizon ~77% down the viewport
const RE = 6360e3;
const RA = 6420e3;
const HR = 8000;
const HM = 1200;
const BR = [5.8e-6, 13.5e-6, 33.1e-6];
const BO = [0.65e-6, 1.881e-6, 0.085e-6];
const MIE = 3.0e-5;
const SUN_I = 22.0;
const SUN_R = 0.0089;
const EXPOSURE = 0.62;
const NRIP = 12;

/** Direct sunlight transmittance at height h, with atmospheric extinction. */
function sunTransmittance(h: number, dir: V3): V3 {
  const ro: V3 = [0, RE + h, 0];
  const b = dot(ro, dir);
  const cg = dot(ro, ro) - RE * RE;
  const dg = b * b - cg;
  if (dg > 0 && -b - Math.sqrt(dg) > 0) return [0, 0, 0];
  const c = dot(ro, ro) - RA * RA;
  const tTop = -b + Math.sqrt(b * b - c);
  const N = 64;
  const ds = tTop / N;
  let odR = 0;
  let odM = 0;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) * ds;
    const px = ro[0] + dir[0] * t;
    const py = ro[1] + dir[1] * t;
    const pz = ro[2] + dir[2] * t;
    const hh = Math.hypot(px, py, pz) - RE;
    odR += Math.exp(-hh / HR) * ds;
    odM += Math.exp(-hh / HM) * ds;
  }
  return [0, 1, 2].map((k) => SUN_I * Math.exp(-(BR[k] * odR + BO[k] * 2.0 * odR + MIE * 1.11 * odM))) as V3;
}

/* ───────────── Shader sources ───────────── */

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

const SHARED = `
precision highp float;
#define PI 3.14159265
#define RE 6360000.0
#define RA 6420000.0
#define F ${F.toFixed(3)}
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec3 uSunColC;
uniform float uTime;
uniform vec2 uWind;
uniform float uCover;

float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 x){
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1.0, 0.0)), c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
const mat2 ROT = mat2(0.80, 0.60, -0.60, 0.80);
float fbm(vec2 q, float oct){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 7; i++){
    float w = clamp(oct - float(i), 0.0, 1.0);
    s += a * mix(0.5, vnoise(q), w);
    q = ROT * q * 2.03 + vec2(1.3, 7.1);
    a *= 0.5;
  }
  return s;
}
vec2 raySphere(vec3 ro, vec3 rd, float r){
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float d = b * b - c;
  if (d < 0.0) return vec2(1e9, -1e9);
  d = sqrt(d);
  return vec2(-b - d, -b + d);
}
vec3 enc(vec3 c){ return c / (1.0 + c); }
vec3 dec(vec3 c){ return c / max(1.0 - c, 1e-3); }
vec3 lutDir(vec2 uv){
  float az = (uv.x - 0.5) * PI;
  float el = uv.y * uv.y * (0.5 * PI);
  return vec3(sin(az) * cos(el), sin(el), cos(az) * cos(el));
}
vec2 lutUV(vec3 rd){
  float el = asin(clamp(rd.y, 0.0, 1.0));
  float az = atan(rd.x, rd.z);
  return vec2(clamp(az / PI + 0.5, 0.0, 1.0), sqrt(el / (0.5 * PI)));
}
float hg(float mu, float g){
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5));
}

// thin stratus / altocumulus deck, lit by the low sun
vec4 cloudLayer(vec3 rd, vec3 amb, float pix, float detail){
  if (rd.y <= 0.001) return vec4(0.0);
  vec3 ro = vec3(0.0, RE + 3.0, 0.0);
  float t = raySphere(ro, rd, RE + 2600.0).y;
  vec3 p = ro + rd * t;
  vec2 cp = p.xz + uWind * uTime;
  float fp = t * pix / max(rd.y, 0.03);
  float oct = clamp(log2(4200.0 / (2.0 * fp)), 0.0, 7.0) * detail;
  vec2 q = cp / 4200.0; q.x *= 0.42;
  vec2 warp = vec2(fbm(q * 0.6 + vec2(1.7, 9.2), 3.0), fbm(q * 0.6 + vec2(8.3, 2.8), 3.0));
  q += (warp - 0.5) * 1.6;
  float n = fbm(q, oct);
  float dens = smoothstep(uCover, uCover + 0.24, n);
  dens = mix(0.04, dens, clamp(oct / 3.0, 0.0, 1.0));
  dens *= 1.0 - smoothstep(0.05, 0.30, rd.y);
  if (dens <= 0.002) return vec4(0.0);

  vec2 sd = normalize(uSun.xz + vec2(1e-5, 0.0));
  vec2 lq = sd * vec2(0.42, 1.0) / 4200.0;
  float l1 = smoothstep(uCover, uCover + 0.24, fbm(q + lq * 500.0, min(oct, 4.0)));
  float l2 = smoothstep(uCover, uCover + 0.24, fbm(q + lq * 1500.0, min(oct, 3.0)));
  float od = dens * 0.6 + l1 + l2 * 0.8;
  float tl = exp(-od * 1.6);
  float powder = 1.0 - exp(-dens * 3.0);
  float mu = dot(rd, uSun);
  float ph = mix(hg(mu, 0.72), hg(mu, -0.15), 0.35);
  vec3 col = uSunColC * tl * powder * ph * 2.4 + amb * (0.22 + 0.3 * (1.0 - dens));
  float alpha = (1.0 - exp(-dens * 2.4)) * exp(-t / 70000.0);
  return vec4(col, alpha);
}
`;

const ATM_FRAG =
  SHARED +
  `
uniform vec2 uLutRes;
uniform float uMie;
uniform float uSunI;
uniform vec3 uMS;
const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const vec3 BO = vec3(0.65e-6, 1.881e-6, 0.085e-6);
vec3 atmosphere(vec3 rd){
  vec3 ro = vec3(0.0, RE + 20.0, 0.0);
  float tmax = raySphere(ro, rd, RA).y;
  vec2 tg = raySphere(ro, rd, RE);
  if (tg.x > 0.0) tmax = min(tmax, tg.x);
  float mu = dot(rd, uSun);
  float pR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  float pM = hg(mu, 0.78);
  vec3 sR = vec3(0.0), sM = vec3(0.0), sMS = vec3(0.0);
  float odR = 0.0, odM = 0.0, tp = 0.0;
  for (int i = 0; i < 32; i++){
    float s = (float(i) + 1.0) / 32.0;
    float t1 = tmax * s * s;
    float ds = t1 - tp;
    vec3 p = ro + rd * (tp + ds * 0.5);
    tp = t1;
    float h = max(length(p) - RE, 0.0);
    float dR = exp(-h / 8000.0) * ds, dM = exp(-h / 1200.0) * ds;
    odR += dR; odM += dM;
    vec3 tv = exp(-(BR * odR + BO * 2.0 * odR + uMie * 1.11 * odM));
    sMS += tv * dR * mix(0.22, 1.0, smoothstep(0.0, 12000.0, h));
    vec2 tgl = raySphere(p, uSun, RE);
    if (tgl.x > 0.0) continue;
    float tl = raySphere(p, uSun, RA).y;
    float dsl = tl / 10.0, lR = 0.0, lM = 0.0;
    for (int j = 0; j < 10; j++){
      vec3 q = p + uSun * ((float(j) + 0.5) * dsl);
      float hq = max(length(q) - RE, 0.0);
      lR += exp(-hq / 8000.0) * dsl;
      lM += exp(-hq / 1200.0) * dsl;
    }
    vec3 tau = BR * (odR + lR) + BO * 2.0 * (odR + lR) + uMie * 1.11 * (odM + lM);
    vec3 att = exp(-tau);
    sR += att * dR; sM += att * dM;
  }
  return uSunI * (sR * BR * pR + sM * uMie * pM) + sMS * BR * uMS;
}
void main(){
  vec2 uv = gl_FragCoord.xy / uLutRes;
  gl_FragColor = vec4(enc(atmosphere(lutDir(uv))), 1.0);
}`;

const REFL_FRAG =
  SHARED +
  `
uniform vec2 uLutRes;
uniform sampler2D uAtm;
void main(){
  vec2 uv = gl_FragCoord.xy / uLutRes;
  vec3 rd = lutDir(uv);
  vec3 sky = dec(texture2D(uAtm, uv).rgb);
  vec3 amb = dec(texture2D(uAtm, vec2(0.5, 0.82)).rgb) * 1.3;
  vec4 c = cloudLayer(rd, amb, 1.0 / 128.0, 0.55);
  gl_FragColor = vec4(enc(mix(sky, c.rgb, c.a)), 1.0);
}`;

const buildMainFrag = (lodExt: boolean) =>
  (lodExt ? '#extension GL_EXT_shader_texture_lod : enable\n#define HAS_LOD 1\n#define SAMPLE_LOD(s, uv, l) texture2DLodEXT(s, uv, l)\n' : '#define SAMPLE_LOD(s, uv, l) texture2D(s, uv)\n') +
  SHARED +
  `
uniform vec2 uRes;
uniform vec3 uCam, uFwd, uRight, uUp;
uniform float uExpo;
uniform sampler2D uAtm;
uniform sampler2D uRefl;
uniform vec4 uRip[${NRIP}];
uniform float uRipS[${NRIP}];

vec3 atmAt(vec3 rd){ return dec(texture2D(uAtm, lutUV(rd)).rgb); }

vec3 noised(vec2 x){
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = hash12(i), b = hash12(i + vec2(1.0, 0.0)), c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
              du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}

float smithL(float c, float m){
  float a = c / (m * sqrt(max(1.0 - c * c, 1e-6)));
  if (a >= 1.6) return 0.0;
  return (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a);
}

// sun glitter: Gaussian distribution of sub-pixel wave slopes (anisotropic)
float glint(vec3 V, vec3 N, vec3 L, vec2 s2){
  vec3 H = normalize(L + V);
  vec3 Tx = normalize(vec3(N.y, -N.x, 0.0));
  vec3 Tz = cross(N, Tx);
  float zH = max(dot(H, N), 1e-3);
  float zx = dot(H, Tx) / zH, zz = dot(H, Tz) / zH;
  float p = exp(-0.5 * (zx * zx / s2.x + zz * zz / s2.y)) / (2.0 * PI * sqrt(s2.x * s2.y));
  float zV = max(dot(V, N), 0.01), zL = max(dot(L, N), 0.01);
  float m = sqrt(s2.x + s2.y);
  float fr = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  float zH2 = zH * zH;
  return fr * p / ((1.0 + smithL(zV, m) + smithL(zL, m)) * 4.0 * zV * zH2 * zH2);
}

vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 rd = normalize(uRight * uv.x + uUp * uv.y + uFwd * F);
  float pix = 1.0 / (uRes.y * F);
  float mu = dot(rd, uSun);
  vec3 amb = dec(texture2D(uAtm, vec2(0.5, 0.82)).rgb) * 1.3;
  vec3 col;

  if (rd.y >= 0.0){
    col = atmAt(rd);
    float x = (1.0 - mu) / (1.0 - cos(${SUN_R}));
    float disc = 1.0 - smoothstep(0.82, 1.06, x);
    float limb = sqrt(max(1.0 - x, 0.0));
    col += uSunCol * disc * (0.45 + 0.55 * limb) * 900.0;
    vec4 c = cloudLayer(rd, amb, pix, 1.0);
    col = mix(col, c.rgb, c.a);
  } else {
    float t = min(-uCam.y / rd.y, 9000.0);
    vec3 pos = uCam + rd * t;
    vec2 vd = normalize(rd.xz);
    float fpl = t * pix;
    float fpd = fpl / max(-rd.y, 0.002);

    vec2 slope = vec2(0.0);
    float sharp = 0.0, hgt = 0.0;
    vec2 sig2 = vec2(0.0022);
    float k = 0.1;
    for (int i = 0; i < 26; i++){
      float fi = float(i);
      float r1 = hash11(fi * 17.13 + 1.7), r2 = hash11(fi * 5.71 + 3.1), r3 = hash11(fi * 11.37 + 9.4);
      float spread = 0.35 + fi / 25.0;
      float ang = 3.3 + (r1 * 2.0 - 1.0) * spread;
      vec2 d = vec2(sin(ang), cos(ang));
      float s = 0.062 * (0.7 + 0.6 * r2);
      float w = sqrt(9.81 * k);
      float ph = k * dot(d, pos.xz) - w * uTime + r3 * 6.2832;
      float pr = dot(d, vd);
      float fpe = sqrt(pr * pr * fpd * fpd + (1.0 - pr * pr) * fpl * fpl);
      float res = smoothstep(2.5, 7.0, 6.2832 / (k * fpe));
      float c = cos(ph), sn = sin(ph);
      slope += d * (s * c * res);
      sharp += 0.7 * s * sn * res;
      hgt += s / k * sn * res;
      sig2 += 0.5 * s * s * (1.0 - res * res) * d * d;
      k *= 1.23;
    }

    // fine chop near the camera
    vec2 dq = pos.xz * 2.2 + vec2(0.0, uTime * 0.9);
    vec3 n1 = noised(dq);
    vec3 n2 = noised(dq * 2.1 + vec2(uTime * 0.6, 3.1));
    float r1 = smoothstep(2.5, 7.0, 0.45 / fpd), r2 = smoothstep(2.5, 7.0, 0.21 / fpd);
    slope += n1.yz * (2.2 * 0.012) * r1 + n2.yz * (4.6 * 0.004) * r2;

    // touch / click ripples
    for (int i = 0; i < ${NRIP}; i++){
      vec4 R = uRip[i];
      float age = uTime - R.z;
      if (age > 0.0 && age < 10.0){
        vec2 dv = pos.xz - R.xy;
        float dd = length(dv) + 1e-4;
        float kk = dd / R.w - age * 1.6;
        float env = exp(-kk * kk * 0.1) * exp(-age * 0.42) * smoothstep(0.0, 0.3, age);
        float sl = cos(kk * 4.5) * env * uRipS[i] * 0.16;
        sl *= smoothstep(2.5, 6.0, 1.4 * R.w / fpd);
        slope += dv / dd * sl;
      }
    }

    vec3 N = normalize(vec3(-slope.x, 1.0 - sharp, -slope.y));
    vec3 V = -rd;
    float sg = sqrt(sig2.x + sig2.y);
    vec3 r = reflect(rd, N);
    r.y = abs(r.y) + sg * 0.7;
    r = normalize(r);
    float nv = clamp(dot(N, V) + sg * 0.9, 0.0, 1.0);
    float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
    float lod = log2(max(2.0 * sg * 163.0, 1.0));
    vec3 skyR = dec(SAMPLE_LOD(uRefl, lutUV(r), lod).rgb);

    vec3 body = vec3(0.006, 0.014, 0.024) * (dot(amb, vec3(0.3, 0.5, 0.2)) * 2.0 + 0.05);
    col = skyR * fres * 0.86 + body * (1.0 - fres);
    col += uSunCol * 0.55 * glint(V, N, uSun, sig2);
    col += uSunCol * vec3(0.05, 0.12, 0.10) * 0.03 * max(hgt, 0.0) * pow(max(mu, 0.0), 8.0);

    vec3 hz = atmAt(normalize(vec3(rd.x, 0.0005, rd.z)));
    col = mix(hz, col, exp(-t / 16000.0));
  }

  // lens bloom around the sun
  float th2 = 2.0 * (1.0 - mu);
  col += uSunCol * (0.045 * exp(-th2 * 2600.0) + 0.010 * exp(-th2 * 160.0));

  // ── Stylised over-read: pull the Solare sunrise palette (indigo zenith →
  // rose/amber horizon → deep teal ocean) and keep the horizon sun disc warm
  // and luminous so the scene reads even on small/soft screens.
  col *= uExpo;
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));

  // horizon proximity 0..1 (sky & sea both) — concentrate warmth near the horizon band
  float horiz = exp(-abs(rd.y) * 9.0);
  float horizSky = (rd.y >= 0.0) ? exp(-rd.y * 7.0) : 0.0;
  // twilight indigo in the sky zenith, saturated cyan-teal in the water
  vec3 zenithTint = vec3(0.10, 0.08, 0.20);
  vec3 dawnTint = vec3(1.0, 0.52, 0.24);
  vec3 seaTint = vec3(0.05, 0.16, 0.24);
  if (rd.y >= 0.0) {
    col = mix(col * mix(vec3(1.0), zenithTint * 3.2, smoothstep(0.05, 0.45, rd.y)), col * dawnTint * 1.08, horizSky * 0.85);
  } else {
    col = mix(col * seaTint * 2.6, col * dawnTint * 0.95, exp(-(-rd.y) * 5.0) * 0.75);
  }
  // sun disc + warm bloom — clearly visible rising over the horizon
  float sunVisible = smoothstep(0.0, 0.007, uSun.y);
  float sunCore = smoothstep(0.9992, 0.99985, mu) * sunVisible;
  float sunHalo = (pow(max(mu, 0.0), 1800.0) * 0.9 + pow(max(mu, 0.0), 260.0) * 0.28 + pow(max(mu, 0.0), 24.0) * 0.12) * sunVisible;
  col += vec3(1.0, 0.78, 0.46) * sunCore * 1.6;
  col += vec3(1.0, 0.55, 0.22) * sunHalo * (0.55 + 0.45 * horiz);
  // bright horizon line glow
  col += vec3(1.0, 0.58, 0.28) * horiz * 0.22 * (0.4 + 0.6 * smoothstep(-0.04, 0.02, rd.y) * (1.0 - smoothstep(0.02, 0.12, rd.y)));
  col = clamp(col, 0.0, 1.0);

  vec2 q = gl_FragCoord.xy / uRes;
  col *= 0.88 + 0.12 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.25);
  float grain = hash12(gl_FragCoord.xy + floor(uTime * 24.0) * 37.0) - 0.5;
  col += grain * 0.018 * (0.35 + 0.65 * (1.0 - dot(col, vec3(0.33))));
  gl_FragColor = vec4(col, 1.0);
}`;

/* ───────────── GL helpers ───────────── */

interface Target {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}

interface Program {
  prog: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error('createShader failed');
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader compile failed');
  return s;
}

function linkProgram(gl: WebGLRenderingContext, fragSrc: string, precision: 'highp' | 'mediump' = 'highp'): Program {
  const prog = gl.createProgram();
  if (!prog) throw new Error('createProgram failed');
  // `SHARED` declares `precision highp float;`. When the context only supports
  // mediump (mobile / SwiftShader), swap the declaration so the shader still
  // compiles instead of failing with a compiler error.
  const source = precision === 'mediump' ? fragSrc.replace('precision highp float;', 'precision mediump float;') : fragSrc;
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, source));
  gl.bindAttribLocation(prog, 0, 'p');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link failed');
  const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
  const u: Record<string, WebGLUniformLocation | null> = {};
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(prog, i);
    if (!info) continue;
    const name = info.name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(prog, name);
  }
  return { prog, u };
}

function createTarget(gl: WebGLRenderingContext, w: number, h: number, mip: boolean): Target {
  const tex = gl.createTexture();
  if (!tex) throw new Error('createTexture failed');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplete');
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fb, w, h };
}

/* ───────────── Hot-air balloons (2D overlay layer) ───────────── */

interface Balloon {
  x: number; // 0..1 across the hero width (current)
  baseY: number; // fraction from bottom (0 = horizon area, 1 = top)
  scale: number;
  speed: number; // fraction of width per second
  bob: number;
  phase: number;
  hue: 'amber' | 'ink' | 'dawn';
}

function makeBalloons(): Balloon[] {
  // Deliberately small, subtle silhouettes drifting in the sky band — the hero
  // headline owns the visual weight; balloons reinforce the sunrise mood.
  const defs: Balloon[] = [
    { x: 0.08, baseY: 0.62, scale: 0.46, speed: 0.0046, bob: 6, phase: 0.4, hue: 'amber' },
    { x: 0.12, baseY: 0.94, scale: 0.3, speed: 0.0034, bob: 4, phase: 2.1, hue: 'ink' },
    { x: 0.88, baseY: 0.66, scale: 0.4, speed: 0.0042, bob: 5, phase: 4.3, hue: 'dawn' },
    { x: 0.9, baseY: 0.92, scale: 0.24, speed: 0.0026, bob: 3, phase: 5.4, hue: 'amber' },
  ];
  return defs;
}

function drawBalloon(ctx: CanvasRenderingContext2D, b: Balloon, x: number, y: number, lift: number, t: number) {
  const s = b.scale * lift;
  if (s <= 0.02) return;
  ctx.save();
  ctx.translate(x, y + Math.sin(t * 0.55 + b.phase) * b.bob * s);
  ctx.rotate(Math.sin(t * 0.21 + b.phase) * 0.03);
  ctx.scale(s, s);

  const palette =
    b.hue === 'amber'
      ? { main: 'rgba(196,92,30,0.62)', edge: 'rgba(240,150,84,0.78)', dark: 'rgba(92,42,16,0.7)' }
      : b.hue === 'dawn'
        ? { main: 'rgba(170,76,30,0.52)', edge: 'rgba(236,160,104,0.66)', dark: 'rgba(66,30,14,0.62)' }
        : { main: 'rgba(120,96,88,0.3)', edge: 'rgba(196,170,160,0.42)', dark: 'rgba(44,34,32,0.5)' };

  // Envelope: wide top, tapering throat
  const g = ctx.createLinearGradient(-26, -34, 26, 30);
  g.addColorStop(0, palette.edge);
  g.addColorStop(0.55, palette.main);
  g.addColorStop(1, palette.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -34);
  ctx.bezierCurveTo(26, -34, 30, -8, 22, 10);
  ctx.bezierCurveTo(17, 20, 11, 24, 8, 27);
  ctx.lineTo(-8, 27);
  ctx.bezierCurveTo(-11, 24, -17, 20, -22, 10);
  ctx.bezierCurveTo(-30, -8, -26, -34, 0, -34);
  ctx.closePath();
  ctx.fill();

  // Gores (vertical panels)
  ctx.strokeStyle = 'rgba(13,10,18,0.28)';
  ctx.lineWidth = 1.4;
  for (const k of [-0.55, 0, 0.55]) {
    ctx.beginPath();
    ctx.moveTo(0, -33);
    ctx.bezierCurveTo(k * 30, -24, k * 32, 6, k * 11, 26);
    ctx.stroke();
  }
  // Horizontal band
  ctx.fillStyle = 'rgba(13,10,18,0.22)';
  ctx.beginPath();
  ctx.moveTo(-25, -2);
  ctx.quadraticCurveTo(0, 4, 25, -2);
  ctx.lineTo(23, 6);
  ctx.quadraticCurveTo(0, 12, -23, 6);
  ctx.closePath();
  ctx.fill();

  // Rigging + basket
  ctx.strokeStyle = 'rgba(13,10,18,0.75)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-7, 27);
  ctx.lineTo(-5, 36);
  ctx.moveTo(7, 27);
  ctx.lineTo(5, 36);
  ctx.stroke();
  ctx.fillStyle = 'rgba(20,14,12,0.9)';
  ctx.fillRect(-6, 36, 12, 8);
  ctx.fillStyle = 'rgba(249,115,22,0.55)';
  ctx.fillRect(-6, 36, 12, 2.2);
  ctx.restore();
}

/* ───────────── Component ───────────── */

export interface HeroOceanProps {
  className?: string;
  /**
   * Bump this number to replay the hero intro (sunrise + balloons lift) without
   * remounting the whole page — used when the user clicks "Beranda" on the
   * landing navigation while already on the landing page.
   */
  restartKey?: number;
}

export function HeroOcean({ className = '', restartKey = 0 }: HeroOceanProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const firstRunRef = useRef(true);
  const introTimeRef = useRef(0);
  const introBaseRef = useRef(0);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    if (!wrap || !canvas || !overlay) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    } catch {
      gl = null;
    }

    let P: { atm?: Program; refl?: Program; main?: Program } = {};
    let T: { atm?: Target; refl?: Target } = {};

    const rip = new Float32Array(NRIP * 4);
    const ripS = new Float32Array(NRIP);
    let ripIdx = 0;
    for (let i = 0; i < NRIP; i++) {
      rip[i * 4 + 2] = -100;
      rip[i * 4 + 3] = 1;
    }

    const maxScale = Math.min(window.devicePixelRatio || 1, 1.5);
    let scale = maxScale;
    let glOk = false;
    let lastSunKey = '';
    // `time` is the scene clock for waves/wind; the intro clock (sunrise rise +
    // balloon lift-in) is tracked separately so clicking "Beranda" can replay
    // the intro without resetting the ocean phase.
    let time = introTimeRef.current; // resume scene clock across replays
    let last = performance.now();
    let rafId = 0;
    let visible = true;
    let perfAcc = 0;
    let perfN = 0;
    let lastDownscale = -99;

    // camera & sun
    const pointer = { x: 0, y: 0, nx: 0, ny: 0, active: false, down: false, touch: false, lastMove: -99 };
    const smooth = { x: 0, y: 0 };
    const cam = { pos: [0, CAM_H, 0] as V3, fwd: [0, 0, 1] as V3, right: [1, 0, 0] as V3, up: [0, 1, 0] as V3 };
    let sunDir: V3 = [0, 0, 1];
    let sunCol: V3 = [0, 0, 0];
    let sunColC: V3 = [0, 0, 0];

    const updateScene = (t: number) => {
      const hx = Math.sin(t * 0.31) * 0.0016 + Math.sin(t * 0.73 + 1.3) * 0.0007;
      const hy = Math.sin(t * 0.27 + 0.6) * 0.0012 + Math.sin(t * 0.91) * 0.0005;
      const yaw = smooth.x * 0.045 + hx;
      const pitch = BASE_PITCH + smooth.y * 0.018 + hy;
      cam.fwd = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
      cam.right = norm([cam.fwd[2], 0, -cam.fwd[0]]);
      cam.up = cross(cam.fwd, cam.right);
      cam.pos = [0, CAM_H, 0];

      // Seconds since mount / last replay — independent from the scene clock
      // so replaying the intro does not reset the ocean wave phase.
      const it = introTimeRef.current > 0 ? t - introTimeRef.current : t;
      const rise = reduceMotion ? 1 : Math.sin(clamp((it - 0.2) / 9.0, 0, 1) * Math.PI * 0.5);
      const elev = -0.035 + 0.053 * rise;
      sunDir = norm([0, Math.sin(elev), Math.cos(elev)]);
      const safe = norm([0, Math.max(Math.sin(elev), 0.0004), Math.cos(elev)]);
      const vis = smoothstep(0.0, 0.009, elev);
      sunCol = sunTransmittance(CAM_H, safe).map((v) => v * vis) as V3;
      sunColC = sunTransmittance(2600, sunDir);
    };

    /**
     * Detect the best fragment float precision the driver supports.
     *
     * IMPORTANT: `getShaderPrecisionFormat` returning null/0 does NOT mean the
     * context is unusable — it is a strong signal that the browser is masking
     * GPU details (anti-fingerprinting, privacy/enterprise policies, remote
     * desktop, or software rendering). In that case we do not give up: we
     * try `highp` first (WebGL 1 requires highp for float in fragment shaders
     * on OpenGL ES 3 / most desktop drivers), then fall back to `mediump`.
     */
    const detectFragmentPrecision = (): 'highp' | 'mediump' => {
      if (!gl) return 'mediump';
      try {
        const hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
        if (hp && hp.precision >= 20) return 'highp';
        const mp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT);
        if (mp && mp.precision >= 10) return 'mediump';
      } catch {
        // getShaderPrecisionFormat can throw on lost/broken contexts
      }
      // Masked/unavailable precision info → still attempt, highp first.
      return 'highp';
    };

    let fragPrecision: 'highp' | 'mediump' = 'highp';

    const initGL = () => {
      if (!gl) return;
      const firstPrec = detectFragmentPrecision();
      const order: ('highp' | 'mediump')[] = firstPrec === 'highp' ? ['highp', 'mediump'] : ['mediump', 'highp'];
      let lastErr: unknown = null;
      for (const prec of order) {
        try {
          fragPrecision = prec;
          const lodExt = !!gl.getExtension('EXT_shader_texture_lod');
          P.atm = linkProgram(gl, ATM_FRAG, fragPrecision);
          P.refl = linkProgram(gl, REFL_FRAG, fragPrecision);
          P.main = linkProgram(gl, buildMainFrag(lodExt), fragPrecision);
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          // Shader failed to compile/link under this precision — clean up and try the other.
          P = {};
        }
      }
      if (lastErr) throw lastErr;
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      T.atm = createTarget(gl, 256, 64, false);
      T.refl = createTarget(gl, 512, 128, true);
      glOk = true;
    };

    /**
     * Some browsers (notably Firefox with `webgl.disabled`, or contexts blocked by
     * anti-fingerprinting) hand out a context object whose precision queries are
     * masked AND whose shader compiler fails. Treat an initial context as valid
     * only if we can compile+link the shaders; otherwise we fall through to the
     * CSS sunrise.
     */
    const contextAlive = (): boolean => {
      if (!gl) return false;
      try {
        return !gl.isContextLost();
      } catch {
        return false;
      }
    };

    // On restartKey bumps (user clicked "Beranda"), remember the current scene
    // time as the intro baseline so the sunrise rise + balloon lift-in replay
    // while the ocean keeps its phase.
    if (!firstRunRef.current) {
      introTimeRef.current = introBaseRef.current;
    }
    firstRunRef.current = false;
    const intro = () => (introTimeRef.current > 0 ? time - introTimeRef.current : time); // seconds since mount / replay

    // Track whether the WebGL canvas has produced at least one successful frame.
    // The CSS sunrise is visible underneath until that happens, and the canvas
    // fades in over ~450ms so the swap never looks like a flash/blink.
    let glReady = false;
    const revealCanvas = () => {
      if (glReady) return;
      glReady = true;
      try {
        // CSS ([data-hero-ocean][data-gl-ready='1']) drives the 450ms cross-fade.
        wrap.dataset.glReady = '1';
      } catch {
        // ignore
      }
    };

    if (gl && !reduceMotion) {
      try {
        if (!contextAlive()) throw new Error('context lost');
        initGL();
        // Compile/link alone does not prove the context renders: verify one
        // draw does not leave us on a lost context.
        if (!contextAlive()) throw new Error('context lost during init');
      } catch (e) {
        console.warn('[HeroOcean] WebGL unavailable, using CSS fallback.', e);
        gl = null;
        glOk = false;
      }
    }

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const cw = Math.max(1, rect.width || window.innerWidth);
      const ch = Math.max(1, rect.height || window.innerHeight);
      if (glOk) {
        const w = Math.max(1, Math.round(cw * scale));
        const h = Math.max(1, Math.round(ch * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      overlay.width = Math.round(cw * dpr);
      overlay.height = Math.round(ch * dpr);
    };

    const setShared = (u: Record<string, WebGLUniformLocation | null>) => {
      if (!gl) return;
      gl.uniform3fv(u.uSun, sunDir);
      gl.uniform3fv(u.uSunCol, sunCol);
      gl.uniform3fv(u.uSunColC, sunColC);
      gl.uniform1f(u.uTime, time);
      gl.uniform2f(u.uWind, 6.0, -2.0);
      gl.uniform1f(u.uCover, 0.56);
    };

    const renderGL = () => {
      if (!gl || !glOk || !P.atm || !P.refl || !P.main || !T.atm || !T.refl) return;
      const key = sunDir.map((v) => v.toFixed(5)).join();
      if (key !== lastSunKey) {
        lastSunKey = key;
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.atm.fb);
        gl.viewport(0, 0, 256, 64);
        gl.useProgram(P.atm.prog);
        setShared(P.atm.u);
        gl.uniform2f(P.atm.u.uLutRes, 256, 64);
        gl.uniform1f(P.atm.u.uMie, MIE);
        gl.uniform1f(P.atm.u.uSunI, SUN_I);
        const ms = smoothstep(-0.06, 0.02, sunDir[1]);
        gl.uniform3f(P.atm.u.uMS, 3.0 * ms, 1.75 * ms, 1.2 * ms);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.refl.fb);
      gl.viewport(0, 0, 512, 128);
      gl.useProgram(P.refl.prog);
      setShared(P.refl.u);
      gl.uniform2f(P.refl.u.uLutRes, 512, 128);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, T.atm.tex);
      gl.uniform1i(P.refl.u.uAtm, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, T.refl.tex);
      gl.generateMipmap(gl.TEXTURE_2D);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(P.main.prog);
      const u = P.main.u;
      setShared(u);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, T.atm.tex);
      gl.uniform1i(u.uAtm, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, T.refl.tex);
      gl.uniform1i(u.uRefl, 1);
      // The canvas itself cross-fades in (see revealCanvas), so the shader should
      // already be at full brightness on its first frame — otherwise the swap
      // would show a dark flash. Keep only a very short warm-up for the sun rise.
      const expo = (0.92 + 0.08 * Math.sin(clamp(time / 1.2, 0, 1) * Math.PI * 0.5)) * EXPOSURE;
      gl.uniform2f(u.uRes, canvas.width, canvas.height);
      gl.uniform3fv(u.uCam, cam.pos);
      gl.uniform3fv(u.uFwd, cam.fwd);
      gl.uniform3fv(u.uRight, cam.right);
      gl.uniform3fv(u.uUp, cam.up);
      gl.uniform1f(u.uExpo, expo);
      gl.uniform4fv(u.uRip, rip);
      gl.uniform1fv(u.uRipS, ripS);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    /* Overlay: balloons + soft sun haze hint */
    const balloons = makeBalloons();
    const drawOverlay = (dt: number) => {
      const ctx = overlay.getContext('2d');
      if (!ctx) return;
      const cw = overlay.width;
      const ch = overlay.height;
      ctx.clearRect(0, 0, cw, ch);
      // Balloons live in the top and bottom sky bands, always clear of the
      // centered headline: baseY 0.5..0.68 = lower sky just above the horizon,
      // baseY 0.86..1.0 = top corners.
      const lowerBand = ch * 0.17; // fraction from bottom above horizon line (~0.77 from top)
      for (const b of balloons) {
        b.x += b.speed * dt;
        if (b.x > 1.18) b.x = -0.18;
        const px = b.x * cw;
        const k = clamp((b.baseY - 0.5) / 0.5, 0, 1);
        // k<0.45: lower sky (just above horizon); k>=0.45: top corners (above headline)
        const py = k < 0.45 ? ch * 0.77 - lowerBand * (0.45 + k * 0.6) : ch * 0.12 + ch * 0.08 * (1 - (k - 0.45) / 0.55);
        const liftIn = clamp((intro() - 1.2) / 5, 0, 1);
        drawBalloon(ctx, b, px, py, 0.55 + 0.45 * liftIn, time);
      }
    };

    /* Ripples on click/tap */
    const addRipple = (clientX: number, clientY: number, strength: number) => {
      const rect = wrap.getBoundingClientRect();
      const h = rect.height;
      const ux = (clientX - rect.left - rect.width / 2) / h;
      const uy = -(clientY - rect.top - h / 2) / h;
      let rd = norm([
        cam.right[0] * ux + cam.up[0] * uy + cam.fwd[0] * F,
        cam.right[1] * ux + cam.up[1] * uy + cam.fwd[1] * F,
        cam.right[2] * ux + cam.up[2] * uy + cam.fwd[2] * F,
      ]);
      if (rd[1] > -0.012) rd = norm([rd[0], -0.04, rd[2]]);
      const dist = Math.min(cam.pos[1] / -rd[1], 160);
      rip[ripIdx * 4] = cam.pos[0] + rd[0] * dist;
      rip[ripIdx * 4 + 1] = cam.pos[2] + rd[2] * dist;
      rip[ripIdx * 4 + 2] = time;
      rip[ripIdx * 4 + 3] = Math.max(0.5, dist / 16);
      ripS[ripIdx] = strength;
      ripIdx = (ripIdx + 1) % NRIP;
    };

    const horizonPx = () => wrap.getBoundingClientRect().height * 0.77;

    const onMove = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      pointer.active = true;
      pointer.touch = e.pointerType === 'touch';
      pointer.lastMove = time;
      if (pointer.down && e.clientY - rect.top > horizonPx()) addRipple(e.clientX, e.clientY, 0.45);
    };
    const onDown = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
      pointer.down = true;
      // Only ripple when the pointer is over the water (lower ~30% of the hero).
      if (e.clientY - rect.top > horizonPx()) addRipple(e.clientX, e.clientY, 1.0);
    };
    const onUp = () => {
      pointer.down = false;
    };
    const onLeave = () => {
      pointer.active = false;
      pointer.down = false;
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('blur', onLeave);
    document.documentElement.addEventListener('mouseleave', onLeave);
    window.addEventListener('resize', resize);

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((en) => en.isIntersecting);
      },
      { threshold: 0 },
    );
    io.observe(wrap);
    const onVis = () => {
      visible = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVis);

    resize();

    const adapt = (dtMs: number) => {
      if (!glOk) return;
      perfAcc += dtMs;
      perfN++;
      if (perfN < 40) return;
      const avg = perfAcc / perfN;
      perfAcc = 0;
      perfN = 0;
      if (avg > 24 && scale > 0.4) {
        scale = Math.max(0.4, scale * 0.82);
        lastDownscale = time;
        resize();
      } else if (avg < 13 && scale < maxScale && time - lastDownscale > 12) {
        scale = Math.min(maxScale, scale * 1.1);
        resize();
      }
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dtMs = Math.min(100, now - last);
      last = now;
      if (!visible || reduceMotion) return;
      const dt = dtMs / 1000;
      time += dt;

      const k = 1 - Math.exp(-dt * 3.2);
      smooth.x = lerp(smooth.x, pointer.active ? pointer.nx : 0, k);
      smooth.y = lerp(smooth.y, pointer.active ? pointer.ny : 0, k);

      updateScene(time);
      if (glOk) {
        // If the GPU resets or the browser blocks WebGL *after* init, the
        // context silently becomes lost (isContextLost → true, draw calls are
        // no-ops). Detect it, keep the canvas hidden so the CSS sunrise below
        // stays visible, and stop trying every frame.
        if (gl && gl.isContextLost()) {
          glOk = false;
          try {
            // Data attribute drives the CSS fade-out → CSS sunrise reappears.
            delete wrap.dataset.glReady;
          } catch {
            // ignore
          }
          return;
        }
        renderGL();
        // First frame is on screen → cross-fade the canvas in over the CSS sunrise.
        if (!glReady && contextAlive()) revealCanvas();
        adapt(dtMs);
      }
      drawOverlay(dt);
    };

    // If reduceMotion only, still render one static frame (motion is skipped in
    // the RAF loop via `if (!visible || reduceMotion) return`).
    if (reduceMotion) {
      time = 9.5;
      updateScene(time);
      if (glOk) {
        renderGL();
        revealCanvas();
      }
      drawOverlay(0);
    } else {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('blur', onLeave);
      document.documentElement.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVis);
      io.disconnect();
      try {
        // Free GL objects but NEVER call WEBGL_lose_context.loseContext():
        // the canvas element is reused on re-mount (React StrictMode runs
        // effect → cleanup → effect with the *same* <canvas>), so killing the
        // context here made the second mount fail and dropped the hero to the
        // CSS fallback (the "blink").
        if (gl && T.atm && T.refl) {
          gl.deleteTexture(T.atm.tex);
          gl.deleteFramebuffer(T.atm.fb);
          gl.deleteTexture(T.refl.tex);
          gl.deleteFramebuffer(T.refl.fb);
          if (P.atm) gl.deleteProgram(P.atm.prog);
          if (P.refl) gl.deleteProgram(P.refl.prog);
          if (P.main) gl.deleteProgram(P.main.prog);
        }
      } catch {
        // ignore cleanup errors
      }
      try {
        delete wrap.dataset.glReady;
      } catch {
        // ignore
      }
      // Preserve the scene clock for a replay (restartKey bump) so the ocean
      // keeps its wave phase and only the intro (sunrise/balloons) restarts.
      introBaseRef.current = time;
    };
  }, [restartKey]);

  return (
    <div
      ref={wrapRef}
      className={`absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
      data-hero-ocean=""
    >
      {/* Fallback sunrise gradient behind the canvas (visible before WebGL draws / when unsupported).
          Also holds animated CSS layers (cloud drift, sun pulse, water shimmer) that keep
          the hero alive even on devices where WebGL is blocked by anti-fingerprinting
          extensions or only exposes low-precision shaders. */}
      <div className="hero-ocean-fallback absolute inset-0" />
      <div className="hero-fallback-clouds pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="hero-fallback-sun pointer-events-none absolute" aria-hidden="true" />
      <div className="hero-fallback-shimmer pointer-events-none absolute inset-x-0" aria-hidden="true" />
      {/* CSS-only balloons (always animated, matches the 2D canvas balloons on WebGL path) */}
      <div className="hero-fallback-balloon hero-fallback-balloon-a pointer-events-none absolute" aria-hidden="true" />
      <div className="hero-fallback-balloon hero-fallback-balloon-b pointer-events-none absolute" aria-hidden="true" />
      <div className="hero-fallback-balloon hero-fallback-balloon-c pointer-events-none absolute" aria-hidden="true" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" style={{ display: 'block' }} />
      <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" style={{ display: 'block' }} />
      {/* Legibility vignette — light touch only: darken the top bar and the very bottom,
          and a soft radial behind the headline so the sunrise stays vivid and visible. */}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(13,10,18,0.5)_0%,rgba(13,10,18,0.12)_22%,rgba(13,10,18,0)_40%,rgba(13,10,18,0.08)_70%,rgba(13,10,18,0.55)_100%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_44%_34%_at_50%_40%,rgba(13,10,18,0.34)_0%,rgba(13,10,18,0.12)_50%,transparent_72%)]" />
    </div>
  );
}

export default HeroOcean;
