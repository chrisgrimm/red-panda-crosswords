/* Raymarched 3D red panda, two modes:
   - 'head': the home-screen bust (drag to look, boop, blep).
   - 'walker': a full-body panda that lives on a strip above the board —
     walks/runs along the rim to your column, sits and watches, jumps on
     word completion, does zoomies on solve, lies down to sleep.
   mountPanda3D(canvas, opts) -> controller:
     setLook(x, y), setTargetX(u01), pulse(mood), setSleep(on),
     boop(withWah), celebrate()
   Self-contained WebGL, no libraries; hides itself if WebGL is missing. */
'use strict';

(function () {

const VERT = `
  attribute vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

/* Shared GLSL: helpers + head model, parameterized so the walker can
   mount the same head on a body. */
const COMMON = `
  precision highp float;
  uniform vec2 uRes;
  uniform float uTime;
  uniform float uBoop;
  uniform float uBlep;
  uniform float uHappy;
  uniform float uSad;
  uniform float uSleep;

  mat2 rot2(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
  float smin(float a, float b, float k){
    float h = clamp(0.5 + 0.5*(b-a)/k, 0.0, 1.0);
    return mix(b, a, h) - k*h*(1.0-h);
  }
  float sdEll(vec3 p, vec3 r){
    return (length(p/r) - 1.0) * min(min(r.x, r.y), r.z);
  }
  float sdCap(vec3 p, vec3 a, vec3 b, float r){
    vec3 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba)/dot(ba, ba), 0.0, 1.0);
    return length(pa - ba*h) - r;
  }

  // Head SDF in head-local space. ids: 1 fur, 2 ear, 3 eye, 4 nose,
  // 5 muzzle, 6 tongue.
  vec2 headMap(vec3 p){
    vec3 q = vec3(abs(p.x), p.y, p.z);
    float head = sdEll(p, vec3(1.0, 0.92, 0.95));
    head = smin(head, sdEll(q - vec3(0.62, -0.25, 0.28), vec3(0.42, 0.34, 0.34)), 0.18);
    vec3 mp = p - vec3(0.0, -0.28, 0.80);
    mp.z /= (1.0 - 0.35*uBoop);
    float muzzle = sdEll(mp, vec3(0.40, 0.32, 0.38));
    float droop = 0.22*uSad;
    float perk = 0.08*uHappy + 0.10*uBoop*sin(uTime*22.0);
    vec3 ep = q - vec3(0.60 + droop*0.5, 0.78 - droop + perk, -0.05);
    float ear = sdEll(ep, vec3(0.30, 0.34, 0.16));
    float lid = max(uSleep, 0.7*uHappy);
    float eye = sdEll(q - vec3(0.34, 0.10, 0.84),
                      vec3(0.10, max(0.015, 0.11*(1.0 - lid)), 0.07));
    vec3 np = p - vec3(0.0, -0.16, 1.13);
    np.z /= (1.0 - 0.4*uBoop);
    float nose = sdEll(np, vec3(0.13, 0.09, 0.09));
    float d = head; float id = 1.0;
    if (muzzle < d) { d = muzzle; id = 5.0; }
    d = smin(d, muzzle, 0.10);
    if (ear < d) { d = ear; id = 2.0; }
    else d = smin(d, ear, 0.04);
    if (eye < d) { d = eye; id = 3.0; }
    if (nose < d) { d = nose; id = 4.0; }
    float blep = max(uBlep, 0.8*uHappy);
    if (blep > 0.02) {
      vec3 tp = p - vec3(0.0, -0.52 - 0.10*blep, 0.98);
      float tongue = sdEll(tp, vec3(0.11, 0.16*blep + 0.01, 0.10));
      if (tongue < d) { d = tongue; id = 6.0; }
    }
    return vec2(d, id);
  }

  vec3 headFurColor(vec3 p){
    vec3 q = vec3(abs(p.x), p.y, p.z);
    vec3 russet = vec3(0.72, 0.33, 0.16);
    vec3 cream = vec3(0.97, 0.92, 0.82);
    vec3 darkPatch = vec3(0.45, 0.22, 0.12);
    vec3 col = russet;
    float patch = length((q - vec3(0.36, -0.02, 0.80)) / vec3(0.20, 0.26, 0.30));
    col = mix(darkPatch, col, smoothstep(0.9, 1.15, patch));
    float brow = length((q - vec3(0.34, 0.38, 0.78)) / vec3(0.16, 0.12, 0.28));
    col = mix(cream, col, smoothstep(0.8, 1.1, brow));
    float cheek = length((q - vec3(0.72, -0.28, 0.42)) / vec3(0.34, 0.30, 0.36));
    col = mix(cream, col, smoothstep(0.75, 1.15, cheek));
    float lid = max(uSleep, 0.7*uHappy);
    if (lid > 0.55) {
      vec2 e = (q.xy - vec2(0.34, 0.10)) / vec2(0.11, 0.075);
      float arc = abs(length(e) - 1.0);
      float front = smoothstep(0.55, 0.75, q.z);
      float below = smoothstep(0.15, -0.35, e.y);
      col = mix(vec3(0.16, 0.10, 0.07), col,
                1.0 - (1.0 - smoothstep(0.10, 0.28, arc)) * front * below
                      * smoothstep(0.55, 0.8, lid));
    }
    return col;
  }

  vec3 headColorFor(float id, vec3 pHead){
    if (id < 1.5) return headFurColor(pHead);
    if (id < 2.5) return mix(vec3(0.40, 0.19, 0.10), vec3(0.96, 0.90, 0.80),
                             smoothstep(-0.15, 0.25, pHead.z + 0.05));
    if (id < 3.5) return vec3(0.09, 0.06, 0.05);
    if (id < 4.5) return vec3(0.12, 0.08, 0.07);
    if (id < 5.5) return vec3(0.96, 0.90, 0.80);
    return vec3(0.91, 0.45, 0.52);
  }

  vec3 shade(vec3 alb, vec3 n, vec3 rd, float gloss, float shin){
    vec3 key  = normalize(vec3(0.5, 0.7, 0.6));
    vec3 fill = normalize(vec3(-0.7, 0.1, 0.5));
    float dif = max(dot(n, key), 0.0);
    float df2 = max(dot(n, fill), 0.0)*0.35;
    vec3 hv = normalize(key - rd);
    float spec = pow(max(dot(n, hv), 0.0), shin)*gloss;
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
    vec3 col = alb*(0.34 + 0.75*dif + df2);
    col += vec3(1.0, 0.97, 0.92)*spec;
    col += vec3(0.95, 0.55, 0.35)*fres*0.30;
    return pow(col, vec3(0.4545));
  }`;

const FRAG_HEAD = COMMON + `
  uniform float uYaw;
  uniform float uPitch;

  vec3 headNormal(vec3 p){
    vec2 e = vec2(0.002, 0.0);
    return normalize(vec3(
      headMap(p+e.xyy).x - headMap(p-e.xyy).x,
      headMap(p+e.yxy).x - headMap(p-e.yxy).x,
      headMap(p+e.yyx).x - headMap(p-e.yyx).x));
  }

  void main(){
    vec2 uv = (gl_FragCoord.xy*2.0 - uRes) / uRes.y;
    vec3 ro = vec3(0.0, 0.05, 3.2);
    vec3 rd = normalize(vec3(uv, -2.2));
    float breathe = uSleep * 0.03 * sin(uTime*1.6);
    float bob = 0.04*sin(uTime*0.9) + breathe;
    float yaw = uYaw + 0.06*sin(uTime*0.5)*(1.0 - uSleep);
    float pitch = uPitch + 0.03*cos(uTime*0.7) + 0.22*uSleep - 0.06*uHappy;
    float roll = 0.18*uSleep;
    ro.yz = rot2(pitch)*ro.yz;  rd.yz = rot2(pitch)*rd.yz;
    ro.xz = rot2(yaw)*ro.xz;    rd.xz = rot2(yaw)*rd.xz;
    ro.xy = rot2(roll)*ro.xy;   rd.xy = rot2(roll)*rd.xy;
    ro.y -= bob;

    float t = 0.0, id = 0.0, m = 1e9;
    bool hit = false;
    vec3 p;
    for (int i = 0; i < 72; i++) {
      p = ro + rd*t;
      vec2 h = headMap(p);
      m = min(m, h.x/max(t, 0.5));
      if (h.x < 0.0015) { hit = true; id = h.y; break; }
      t += h.x*0.9;
      if (t > 7.0) break;
    }
    float pix = 1.5/uRes.y;
    if (!hit) {
      float edge = 1.0 - smoothstep(0.2*pix, 3.0*pix, m);
      gl_FragColor = vec4(vec3(0.85, 0.45, 0.25)*edge*0.35, edge*0.35);
      return;
    }
    vec3 n = headNormal(p);
    float gloss = id > 2.5 && id < 4.5 ? 1.0 : 0.15;
    float shin = id > 2.5 && id < 4.5 ? 50.0 : 16.0;
    gl_FragColor = vec4(shade(headColorFor(id, p), n, rd, gloss, shin), 1.0);
  }`;

const FRAG_BODY = COMMON + `
  uniform float uPanX;    // panda center, scene units
  uniform float uDir;     // facing: +1 right, -1 left
  uniform float uGait;    // leg-cycle phase
  uniform float uSpeed;   // 0 idle .. 1 full run
  uniform float uSit;     // 0 standing .. 1 sitting
  uniform float uLie;     // 0 .. 1 lying down (sleep)
  uniform float uJump;    // jump height 0..1
  uniform float uLookX;   // head look
  uniform float uLookY;

  const float GROUND = -1.05;

  // ids reused from head; 10 body fur, 11 leg, 12 tail (banded).
  vec2 bodyMap(vec3 wp){
    vec3 p = wp;
    p.x -= uPanX;
    p.x *= uDir;                       // face along +x
    p.y -= GROUND + 0.62 + 0.85*uJump
           + 0.04*abs(sin(uGait))*uSpeed
           - 0.22*uLie;
    float lean = -0.10*uSpeed + 0.55*uSit + 0.25*uLie;
    p.xy = rot2(-lean)*p.xy;           // sit tips the torso up

    // torso
    vec3 bp = p;
    bp.y /= (1.0 - 0.25*uLie);
    float body = sdEll(bp, vec3(0.55, 0.36, 0.32));
    float d = body; float id = 10.0;

    // head on the front shoulder
    float hs = 0.40;
    vec3 hp = (p - vec3(0.52, 0.42 - 0.18*uLie, 0.0)) / hs;
    hp.xz = rot2(-uLookX*uDir)*hp.xz;
    hp.yz = rot2(uLookY + 0.25*uLie)*hp.yz;
    hp.xz = rot2(-1.15)*hp.xz;         // face mostly toward camera
    vec2 hh = headMap(hp);
    float hd = hh.x * hs;
    if (hd < d) { d = hd; id = hh.y; }
    d = smin(d, hd, 0.06);

    // legs: swing while moving, fold when sitting/lying
    float swing = 0.30*uSpeed*(1.0 - uSit)*(1.0 - uLie);
    float lift = 0.16*uSpeed*(1.0 - uSit)*(1.0 - uLie);
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float front = fi < 2.0 ? 1.0 : 0.0;
      float side = mod(fi, 2.0) < 1.0 ? 1.0 : -1.0;
      float ph = uGait + fi*1.57;
      float hipX = mix(-0.34, 0.36, front);
      vec3 hip = vec3(hipX, -0.10, side*0.20);
      float footX = hipX + swing*sin(ph) + 0.14*uSit*(1.0 - front)
                    + 0.3*uLie;
      float footY = -0.62 + lift*max(0.0, sin(ph + 1.57))
                    + 0.85*uJump*0.25 + 0.28*uLie;
      // sitting plants the front paws, folds the rear
      footY += 0.10*uSit*(1.0 - front);
      vec3 foot = vec3(footX, footY, side*0.22);
      float leg = sdCap(p, hip, foot, 0.085);
      if (leg < d) { d = smin(d, leg, 0.05); id = 11.0; }
      else d = smin(d, leg, 0.05);
    }

    // the famous ringed tail: chain of blobs curving behind
    float curl = 0.5 + 1.6*uSit + 1.2*uLie;
    vec3 tp = vec3(-0.50, 0.05, 0.0);
    float tr = 0.15;
    float tail = 1e9;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float sway = 0.10*sin(uTime*2.0 + fi*0.7)*(0.3 + uSpeed);
      tp += vec3(-0.17*cos(fi*0.24*curl), 0.10*sin(fi*0.30*curl) + 0.015*fi, sway*0.35);
      tail = smin(tail, length(p - tp) - (tr - 0.012*fi), 0.09);
    }
    if (tail < d) { d = smin(d, tail, 0.07); id = 12.0; }
    else d = smin(d, tail, 0.07);

    return vec2(d, id);
  }

  vec3 bodyNormal(vec3 p){
    vec2 e = vec2(0.0025, 0.0);
    return normalize(vec3(
      bodyMap(p+e.xyy).x - bodyMap(p-e.xyy).x,
      bodyMap(p+e.yxy).x - bodyMap(p-e.yxy).x,
      bodyMap(p+e.yyx).x - bodyMap(p-e.yyx).x));
  }

  void main(){
    vec2 uv = (gl_FragCoord.xy*2.0 - uRes) / uRes.y;
    vec3 ro = vec3(0.0, 0.15, 3.4);
    vec3 rd = normalize(vec3(uv, -2.3));

    // Cheap bound: skip marching when the ray passes far from the panda.
    vec3 cen = vec3(uPanX, GROUND + 0.75, 0.0);
    vec3 oc = cen - ro;
    float tca = dot(oc, rd);
    float dd = length(oc - rd*tca);
    float shadow = 0.0;
    {
      // Contact shadow on the rim plane.
      float tg = (GROUND + 0.02 - ro.y)/rd.y;
      if (tg > 0.0) {
        vec3 gp = ro + rd*tg;
        float sd = length((gp.xz - cen.xz)/vec2(0.75, 0.5));
        shadow = (1.0 - smoothstep(0.4, 1.0, sd)) * 0.35 * (1.0 - 0.6*uJump);
      }
    }
    if (dd > 1.9) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, shadow);
      return;
    }

    float t = max(0.0, tca - 1.9), id = 0.0;
    bool hit = false;
    vec3 p;
    for (int i = 0; i < 80; i++) {
      p = ro + rd*t;
      vec2 h = bodyMap(p);
      if (h.x < 0.002) { hit = true; id = h.y; break; }
      t += h.x*0.85;
      if (t > tca + 2.5) break;
    }
    if (!hit) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, shadow);
      return;
    }

    vec3 n = bodyNormal(p);
    vec3 alb;
    float gloss = 0.15, shin = 16.0;
    if (id < 9.0) {
      // head materials: recover head-local point for the fur masks
      vec3 lp = p; lp.x -= uPanX; lp.x *= uDir;
      lp.y -= GROUND + 0.62 + 0.85*uJump - 0.22*uLie;
      float lean = -0.10*uSpeed + 0.55*uSit + 0.25*uLie;
      lp.xy = rot2(-lean)*lp.xy;
      vec3 hp = (lp - vec3(0.52, 0.42 - 0.18*uLie, 0.0)) / 0.40;
      hp.xz = rot2(-uLookX*uDir)*hp.xz;
      hp.yz = rot2(uLookY + 0.25*uLie)*hp.yz;
      hp.xz = rot2(-1.15)*hp.xz;
      alb = headColorFor(id, hp);
      if (id > 2.5 && id < 4.5) { gloss = 1.0; shin = 50.0; }
    } else if (id < 10.5) {
      // russet back fading to dark belly
      vec3 lp = p; lp.x -= uPanX;
      float belly = smoothstep(0.15, -0.25, lp.y - (GROUND + 0.62));
      alb = mix(vec3(0.72, 0.33, 0.16), vec3(0.22, 0.13, 0.09), belly);
    } else if (id < 11.5) {
      alb = vec3(0.20, 0.12, 0.08);      // dark legs, like the real deal
    } else {
      // ringed tail: bands along its length
      vec3 lp = p; lp.x -= uPanX; lp.x *= uDir;
      float band = sin((lp.x + 0.5)*14.0);
      alb = mix(vec3(0.72, 0.33, 0.16), vec3(0.38, 0.19, 0.10),
                smoothstep(-0.2, 0.2, band));
    }
    vec3 col = shade(alb, n, rd, gloss, shin);
    gl_FragColor = vec4(col, 1.0);
  }`;

let activeRafs = {};

window.mountPanda3D = function mountPanda3D(canvas, opts) {
  opts = opts || {};
  const mode = opts.mode || 'head';
  if (!canvas) return null;
  cancelAnimationFrame(activeRafs[mode] || 0);
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) { canvas.style.display = 'none'; return null; }

  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    return s;
  }
  const vs = shader(gl.VERTEX_SHADER, VERT);
  const fs = shader(gl.FRAGMENT_SHADER, mode === 'walker' ? FRAG_BODY : FRAG_HEAD);
  if (!vs || !fs) { canvas.style.display = 'none'; return null; }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.style.display = 'none'; return null; }
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  ['uRes', 'uTime', 'uBoop', 'uBlep', 'uHappy', 'uSad', 'uSleep',
   'uYaw', 'uPitch',
   'uPanX', 'uDir', 'uGait', 'uSpeed', 'uSit', 'uLie', 'uJump', 'uLookX', 'uLookY']
    .forEach(n => U[n] = gl.getUniformLocation(prog, n));

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const st = {
    yaw: 0.35, pitch: 0.05, yawVel: 0, lookYaw: 0.35, lookPitch: 0.05,
    boop: 0, boopVel: 0, blep: 0, blepTarget: 0,
    happy: 0, sad: 0, sleep: 0, sleepTarget: 0,
    dragging: false, lastX: 0, lastY: 0, moved: 0, downT: 0,
    // walker state
    x: -0.15, targetX: 0.5, vx: 0, dir: 1, gait: 0,
    sit: 0, jump: 0, jumpVel: 0,
    zoomiesUntil: 0, settleAt: 0,
    lookX: 0, lookY: 0, lookTX: 0, lookTY: 0.25,
  };

  if (mode === 'head' && opts.drag !== false) {
    canvas.addEventListener('pointerdown', e => {
      st.dragging = true; st.moved = 0; st.downT = performance.now();
      st.lastX = e.clientX; st.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!st.dragging) return;
      const dx = e.clientX - st.lastX, dy = e.clientY - st.lastY;
      st.moved += Math.abs(dx) + Math.abs(dy);
      st.yaw += dx * 0.01; st.yawVel = dx * 0.01;
      st.lookYaw = st.yaw;
      st.pitch = Math.max(-0.5, Math.min(0.5, st.pitch + dy * 0.006));
      st.lookPitch = st.pitch;
      st.lastX = e.clientX; st.lastY = e.clientY;
    });
    canvas.addEventListener('pointerup', () => {
      const quick = st.moved < 6 && performance.now() - st.downT < 350;
      st.dragging = false;
      if (quick) api.boop(true);
    });
    canvas.addEventListener('pointercancel', () => { st.dragging = false; });
  } else {
    canvas.addEventListener('pointerdown', () => api.boop(true));
  }
  canvas.addEventListener('dblclick', e => { e.preventDefault(); st.blepTarget = 1 - st.blepTarget; });
  canvas.style.touchAction = 'pan-y';

  const dpr = Math.min(devicePixelRatio || 1, mode === 'walker' ? 1.25 : 1.5);
  function resize() {
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
  }

  // Scene half-width at the panda plane, so x in [0,1] maps across it.
  function sceneSpan() {
    return (canvas.clientWidth / Math.max(1, canvas.clientHeight)) * (3.4 / 2.3);
  }

  const t0 = performance.now();
  let last = t0;
  function frame(now) {
    if (!canvas.isConnected) return;
    if (document.hidden) { activeRafs[mode] = requestAnimationFrame(frame); return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    resize();

    st.boopVel += (-120 * st.boop - 9 * st.boopVel) * dt;
    st.boop = Math.max(-0.3, Math.min(1.0, st.boop + st.boopVel * dt));
    st.blep += (st.blepTarget - st.blep) * Math.min(1, dt * 6);
    st.happy = Math.max(0, st.happy - dt * 0.7);
    st.sad = Math.max(0, st.sad - dt * 0.5);
    st.sleep += (st.sleepTarget - st.sleep) * Math.min(1, dt * 2.5);

    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform1f(U.uTime, reduced ? 1.0 : (now - t0) / 1000);
    gl.uniform1f(U.uBoop, st.boop);
    gl.uniform1f(U.uBlep, st.blep);
    gl.uniform1f(U.uHappy, Math.min(1, st.happy));
    gl.uniform1f(U.uSad, Math.min(1, st.sad));
    gl.uniform1f(U.uSleep, st.sleep);

    if (mode === 'head') {
      if (!st.dragging) {
        st.yaw += (st.lookYaw - st.yaw) * Math.min(1, dt * 5) + st.yawVel;
        st.yawVel *= 0.9;
        st.pitch += (st.lookPitch - st.pitch) * Math.min(1, dt * 5);
      }
      gl.uniform1f(U.uYaw, st.yaw);
      gl.uniform1f(U.uPitch, st.pitch);
    } else {
      // --- walker behavior ---
      const zooming = now < st.zoomiesUntil;
      let target = st.targetX;
      if (zooming) target = 0.5 + 0.48 * Math.sin(now / 260);
      const dx = target - st.x;
      const maxV = zooming ? 2.2 : 1.35;
      const want = Math.max(-maxV, Math.min(maxV, dx * 6));
      st.vx += (want - st.vx) * Math.min(1, dt * 8);
      if (reduced) { st.x = target; st.vx = 0; }
      else st.x += st.vx * dt;
      const speed = Math.min(1, Math.abs(st.vx) / 1.1);
      if (Math.abs(st.vx) > 0.05) st.dir += ((st.vx > 0 ? 1 : -1) - st.dir) * Math.min(1, dt * 10);
      st.gait += dt * (4.0 + 14.0 * speed) * (speed > 0.02 ? 1 : 0);
      // settle into a sit when parked; zoomies and travel stand back up
      const parked = Math.abs(dx) < 0.02 && Math.abs(st.vx) < 0.08 && !zooming;
      if (parked) { if (!st.settleAt) st.settleAt = now; }
      else st.settleAt = 0;
      const wantSit = parked && st.settleAt && now - st.settleAt > 700 ? 1 : 0;
      st.sit += (wantSit * (1 - st.sleep) - st.sit) * Math.min(1, dt * 3);
      // jumps: spring with gravity
      if (zooming && st.jump < 0.02 && Math.abs(st.x - 0.5) > 0.42) st.jumpVel = 3.2;
      st.jumpVel -= 9.5 * dt;
      st.jump = Math.max(0, st.jump + st.jumpVel * dt);
      if (st.jump === 0 && st.jumpVel < 0) st.jumpVel = 0;
      st.lookX += (st.lookTX - st.lookX) * Math.min(1, dt * 5);
      st.lookY += (st.lookTY - st.lookY) * Math.min(1, dt * 5);

      const span = sceneSpan();
      gl.uniform1f(U.uPanX, (st.x - 0.5) * 2 * span * 0.92);
      gl.uniform1f(U.uDir, st.dir >= 0 ? 1 : -1);
      gl.uniform1f(U.uGait, st.gait);
      gl.uniform1f(U.uSpeed, speed);
      gl.uniform1f(U.uSit, st.sit);
      gl.uniform1f(U.uLie, st.sleep);
      gl.uniform1f(U.uJump, Math.min(1, st.jump));
      gl.uniform1f(U.uLookX, st.lookX);
      gl.uniform1f(U.uLookY, st.lookY);
    }

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    activeRafs[mode] = requestAnimationFrame(frame);
  }
  activeRafs[mode] = requestAnimationFrame(frame);

  const api = {
    setLook(x, y) {
      if (mode === 'head') {
        if (st.dragging) return;
        st.lookYaw = Math.max(-0.8, Math.min(0.8, x * 0.7));
        st.lookPitch = Math.max(-0.45, Math.min(0.45, -y * 0.4));
      } else {
        st.lookTX = Math.max(-0.9, Math.min(0.9, x * 0.9));
        st.lookTY = Math.max(-0.2, Math.min(0.6, 0.25 + y * 0.35));
      }
    },
    setTargetX(u) { st.targetX = Math.max(0.03, Math.min(0.97, u)); },
    pulse(mood) {
      if (mood === 'happy') {
        st.happy = 1.4; st.sleepTarget = 0;
        if (mode === 'walker' && st.jump < 0.05) st.jumpVel = 2.6;
      } else if (mood === 'sad') { st.sad = 1.6; st.sleepTarget = 0; }
    },
    setSleep(on) { st.sleepTarget = on ? 1 : 0; },
    boop(withWah) {
      st.boopVel += 10;
      st.sleepTarget = 0;
      if (mode === 'walker' && st.jump < 0.05) st.jumpVel = 1.8;
      if (withWah) {
        if (navigator.vibrate) navigator.vibrate(30);
        const r = canvas.getBoundingClientRect();
        const pop = document.createElement('div');
        pop.className = 'float-wah';
        pop.textContent = 'wah!';
        pop.style.left = (r.left + r.width * (mode === 'walker' ? st.x : 0.5)) + 'px';
        pop.style.top = (r.top + 6) + 'px';
        document.body.appendChild(pop);
        setTimeout(() => pop.remove(), 900);
      }
    },
    celebrate() {
      st.happy = 3.5; st.sleepTarget = 0;
      if (mode === 'walker') { st.zoomiesUntil = performance.now() + 3800; st.jumpVel = 3.0; }
      else st.boopVel += 8;
    },
  };
  return api;
};

})();
