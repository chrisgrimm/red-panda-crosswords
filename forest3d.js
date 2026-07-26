/* Fullscreen forest backdrop for the play view: dusk gradient, bokeh
   foliage, swaying bamboo at the edges, drifting leaves, fireflies.
   One fragment shader, no assets. mountForest(canvas) starts it;
   the loop idles while the canvas is hidden. */
'use strict';

(function () {

const VERT = `
  attribute vec2 aPos;
  void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `
  precision mediump float;
  uniform vec2 uRes;
  uniform float uTime;

  float h21(vec2 p){ p = fract(p*vec2(234.34, 435.345)); p += dot(p, p+34.23); return fract(p.x*p.y); }

  void main(){
    vec2 uv = gl_FragCoord.xy / uRes;           // 0..1, y up
    float t = uTime;

    // Dusk-forest gradient: deep green floor, warm cream sky.
    vec3 floorC = vec3(0.16, 0.24, 0.13);
    vec3 midC   = vec3(0.42, 0.52, 0.30);
    vec3 skyC   = vec3(0.96, 0.90, 0.80);
    vec3 col = mix(floorC, midC, smoothstep(0.0, 0.55, uv.y));
    col = mix(col, skyC, smoothstep(0.5, 1.05, uv.y));
    // Warm sun glow upper-left.
    col += vec3(0.35, 0.22, 0.08) * exp(-3.5*length(uv - vec2(0.2, 0.95)));

    // Bokeh foliage, three drifting depth layers.
    for (int L = 0; L < 3; L++) {
      float fl = float(L);
      float scale = 5.0 + fl*4.0;
      vec2 gv = uv*scale + vec2(t*(0.010 + 0.012*fl), fl*7.3);
      vec2 id = floor(gv);
      vec2 fr = fract(gv) - 0.5;
      float rnd = h21(id);
      vec2 c = vec2(rnd - 0.5, fract(rnd*9.0) - 0.5)*0.7;
      float r = 0.18 + 0.20*fract(rnd*5.0);
      float d = length(fr - c);
      float glow = (1.0 - smoothstep(r*0.6, r, d)) * (0.05 + 0.05*fl);
      vec3 leafC = mix(vec3(0.30, 0.42, 0.20), vec3(0.65, 0.45, 0.22), fract(rnd*3.0));
      col = mix(col, leafC, glow * smoothstep(0.9, 0.4, uv.y));
    }

    // Bamboo culms hugging the side edges.
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float side = fi < 3.0 ? 0.0 : 1.0;
      float x0 = mix(0.035 + 0.055*fi, 0.965 - 0.055*(fi - 3.0), side);
      float sway = 0.008 * sin(t*0.5 + fi*1.7 + uv.y*3.0);
      float w = 0.011 + 0.004*fract(fi*0.37);
      float d = abs(uv.x - x0 - sway);
      float culm = 1.0 - smoothstep(w*0.7, w, d);
      if (culm > 0.0) {
        float shade = 0.5 + 0.5*cos((uv.x - x0)/w*1.5);
        vec3 bc = mix(vec3(0.35, 0.48, 0.22), vec3(0.62, 0.74, 0.38), shade);
        float node = smoothstep(0.012, 0.004, abs(fract(uv.y*6.0 + fi*0.4) - 0.5) - 0.47);
        bc *= 1.0 - 0.35*node;
        col = mix(col, bc, culm*0.85);
      }
    }

    // Falling leaves.
    vec2 asp = vec2(uRes.x/uRes.y, 1.0);
    for (int i = 0; i < 10; i++) {
      float fi = float(i);
      float seed = h21(vec2(fi, 3.7));
      float fall = fract(seed + t*(0.03 + 0.03*seed));
      vec2 lp = vec2(fract(seed*7.0 + 0.12*sin(t*0.8 + fi)), 1.05 - fall*1.15);
      vec2 dvec = (uv - lp)*asp;
      float ang = t*(1.0 + seed) + fi;
      float ca = cos(ang), sa = sin(ang);
      dvec = mat2(ca, -sa, sa, ca)*dvec;
      float leaf = 1.0 - smoothstep(0.5, 1.0,
        length(dvec / vec2(0.016, 0.006*(0.4 + abs(cos(ang*0.7))))));
      vec3 lc = mix(vec3(0.45, 0.58, 0.28), vec3(0.72, 0.40, 0.18), fract(seed*11.0));
      col = mix(col, lc, leaf*0.85);
    }

    // Fireflies in the undergrowth.
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float s = h21(vec2(fi, 9.1));
      vec2 fp = vec2(0.15 + 0.7*fract(s*5.0 + 0.05*sin(t*0.3 + fi)),
                     0.08 + 0.22*fract(s*9.0 + 0.04*cos(t*0.4 + fi*2.0)));
      float tw = 0.5 + 0.5*sin(t*(1.5 + s) + fi*2.6);
      float g = exp(-length((uv - fp)*asp)*90.0) * tw;
      col += vec3(0.9, 0.85, 0.4)*g*0.7;
    }

    // Vignette.
    float vig = 1.0 - 0.35*length(uv - 0.5);
    gl_FragColor = vec4(col*vig, 1.0);
  }`;

window.mountForest = function mountForest(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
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
  const uRes = gl.getUniformLocation(prog, 'uRes');
  const uTime = gl.getUniformLocation(prog, 'uTime');

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dpr = Math.min(devicePixelRatio || 1, 1.25);
  const t0 = performance.now();
  function frame(now) {
    if (canvas.style.display !== 'none' && !document.hidden && canvas.isConnected) {
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, reduced ? 20.0 : (now - t0) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return true;
};

})();
