/* Raymarched 3D red panda, used two ways: the home-screen hero (draggable)
   and the in-play companion that watches the cursor and reacts to the game.
   mountPanda3D(canvas, opts) returns a controller:
     setLook(x, y)   -- look toward a point, each in [-1, 1]
     pulse(mood)     -- 'happy' | 'sad' burst that decays on its own
     setSleep(on)    -- doze off / wake up
     boop()          -- nose squish
     celebrate()     -- big happy + boop + blep for a few seconds
   Self-contained WebGL, no libraries; hides itself if WebGL is missing. */
'use strict';

(function () {

const VERT = `
  attribute vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `
  precision highp float;
  uniform vec2 uRes;
  uniform float uTime;
  uniform float uYaw;
  uniform float uPitch;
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

  // Material ids: 1 head fur, 2 ear, 3 eye, 4 nose, 5 muzzle, 6 tongue.
  vec2 map(vec3 p){
    vec3 q = vec3(abs(p.x), p.y, p.z);
    float boop = uBoop;

    float head = sdEll(p, vec3(1.0, 0.92, 0.95));
    head = smin(head, sdEll(q - vec3(0.62, -0.25, 0.28), vec3(0.42, 0.34, 0.34)), 0.18);

    vec3 mp = p - vec3(0.0, -0.28, 0.80);
    mp.z /= (1.0 - 0.35*boop);
    float muzzle = sdEll(mp, vec3(0.40, 0.32, 0.38));

    float earWig = 0.10 * boop * sin(uTime*22.0);
    float droop = 0.22*uSad;
    float perk = 0.08*uHappy;
    vec3 ep = q - vec3(0.60 + droop*0.5 + earWig*0.3,
                       0.78 - droop + perk + earWig, -0.05);
    float ear = sdEll(ep, vec3(0.30, 0.34, 0.16));

    // Eyes squint shut for sleep and joyful moments.
    float lid = max(uSleep, 0.7*uHappy);
    float eye = sdEll(q - vec3(0.34, 0.10, 0.84),
                      vec3(0.10, max(0.015, 0.11*(1.0 - lid)), 0.07));

    vec3 np = p - vec3(0.0, -0.16, 1.13);
    np.z /= (1.0 - 0.4*boop);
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

  vec3 normalAt(vec3 p){
    vec2 e = vec2(0.002, 0.0);
    return normalize(vec3(
      map(p+e.xyy).x - map(p-e.xyy).x,
      map(p+e.yxy).x - map(p-e.yxy).x,
      map(p+e.yyx).x - map(p-e.yyx).x));
  }

  vec3 headColor(vec3 p){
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
    // Closed-eye happy arcs drawn onto the fur when the lids are down.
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

  vec3 earColor(vec3 p){
    float front = smoothstep(-0.15, 0.25, p.z + 0.05);
    return mix(vec3(0.40, 0.19, 0.10), vec3(0.96, 0.90, 0.80), front);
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
      vec2 h = map(p);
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

    vec3 n = normalAt(p);
    vec3 alb;
    float gloss = 0.15, shin = 16.0;
    if (id < 1.5)      alb = headColor(p);
    else if (id < 2.5) alb = earColor(p);
    else if (id < 3.5) { alb = vec3(0.09, 0.06, 0.05); gloss = 1.2; shin = 60.0; }
    else if (id < 4.5) { alb = vec3(0.12, 0.08, 0.07); gloss = 0.9; shin = 40.0; }
    else if (id < 5.5) alb = vec3(0.96, 0.90, 0.80);
    else               { alb = vec3(0.91, 0.45, 0.52); gloss = 0.5; shin = 30.0; }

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
    col = pow(col, vec3(0.4545));
    gl_FragColor = vec4(col, 1.0);
  }`;

let activeRaf = 0;

window.mountPanda3D = function mountPanda3D(canvas, opts) {
  opts = opts || {};
  cancelAnimationFrame(activeRaf);
  if (!canvas) return null;
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) { canvas.style.display = 'none'; return null; }

  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    return s;
  }
  const vs = shader(gl.VERTEX_SHADER, VERT), fs = shader(gl.FRAGMENT_SHADER, FRAG);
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
  ['uRes', 'uTime', 'uYaw', 'uPitch', 'uBoop', 'uBlep', 'uHappy', 'uSad', 'uSleep']
    .forEach(n => U[n] = gl.getUniformLocation(prog, n));

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const st = {
    yaw: 0.35, pitch: 0.05, yawVel: 0,
    lookYaw: 0.35, lookPitch: 0.05,
    boop: 0, boopVel: 0,
    blep: 0, blepTarget: 0,
    happy: 0, sad: 0, sleep: 0, sleepTarget: 0,
    dragging: false, lastX: 0, lastY: 0, moved: 0, downT: 0,
  };

  canvas.style.touchAction = 'pan-y';
  if (opts.drag !== false) {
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

  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  function resize() {
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
  }

  const t0 = performance.now();
  let last = t0;
  function frame(now) {
    if (!canvas.isConnected) return;
    if (document.hidden) { activeRaf = requestAnimationFrame(frame); return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    resize();
    if (!st.dragging) {
      st.yaw += (st.lookYaw - st.yaw) * Math.min(1, dt * 5) + st.yawVel;
      st.yawVel *= 0.9;
      st.pitch += (st.lookPitch - st.pitch) * Math.min(1, dt * 5);
    }
    st.boopVel += (-120 * st.boop - 9 * st.boopVel) * dt;
    st.boop = Math.max(-0.3, Math.min(1.0, st.boop + st.boopVel * dt));
    st.blep += (st.blepTarget - st.blep) * Math.min(1, dt * 6);
    st.happy = Math.max(0, st.happy - dt * 0.7);
    st.sad = Math.max(0, st.sad - dt * 0.5);
    st.sleep += (st.sleepTarget - st.sleep) * Math.min(1, dt * 2.5);
    gl.uniform2f(U.uRes, canvas.width, canvas.height);
    gl.uniform1f(U.uTime, reduced ? 1.0 : (now - t0) / 1000);
    gl.uniform1f(U.uYaw, st.yaw);
    gl.uniform1f(U.uPitch, st.pitch);
    gl.uniform1f(U.uBoop, st.boop);
    gl.uniform1f(U.uBlep, st.blep);
    gl.uniform1f(U.uHappy, Math.min(1, st.happy));
    gl.uniform1f(U.uSad, Math.min(1, st.sad));
    gl.uniform1f(U.uSleep, st.sleep);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    activeRaf = requestAnimationFrame(frame);
  }
  activeRaf = requestAnimationFrame(frame);

  const api = {
    setLook(x, y) {
      if (st.dragging) return;
      st.lookYaw = Math.max(-0.8, Math.min(0.8, x * 0.7));
      st.lookPitch = Math.max(-0.45, Math.min(0.45, -y * 0.4));
    },
    pulse(mood) {
      if (mood === 'happy') { st.happy = 1.4; st.sleepTarget = 0; }
      else if (mood === 'sad') { st.sad = 1.6; st.sleepTarget = 0; }
    },
    setSleep(on) { st.sleepTarget = on ? 1 : 0; },
    boop(withWah) {
      st.boopVel += 10;
      st.sleepTarget = 0;
      if (withWah) {
        if (navigator.vibrate) navigator.vibrate(30);
        const r = canvas.getBoundingClientRect();
        const pop = document.createElement('div');
        pop.className = 'float-wah';
        pop.textContent = 'wah!';
        pop.style.left = (r.left + r.width / 2) + 'px';
        pop.style.top = (r.top + 6) + 'px';
        document.body.appendChild(pop);
        setTimeout(() => pop.remove(), 900);
      }
    },
    celebrate() {
      st.happy = 3.5;
      st.boopVel += 8;
      st.sleepTarget = 0;
    },
  };
  return api;
};

})();
