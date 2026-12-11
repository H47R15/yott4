// HorizonX "Pixel Beams" shader — exported via HorizonX, tuned to the Greenlinks palette.
import { useLayoutEffect, useRef } from 'react';

const CSS = `
.horizonx-shader{position:relative;width:100%;height:100%;min-height:300px;overflow:hidden}
.horizonx-shader canvas{display:block;width:100%;height:100%}
.horizonx-shader [role=status]:not(:empty){position:absolute;inset:0;display:grid;place-items:center;background:#080808;color:white;padding:24px;font:14px system-ui;text-align:center}
`;

export default function PixelBeams() {
  const __root = useRef(null);

  useLayoutEffect(() => {
    if (!document.querySelector('style[data-pixel-beams]')) {
      const tag = document.createElement('style');
      tag.setAttribute('data-pixel-beams', '');
      tag.textContent = CSS;
      document.head.append(tag);
    }
    const __node = __root.current;
    const __q = (sel) => (__node.matches(sel) ? __node : __node.querySelector(sel));
    const defaults = {
      background: '#121214', foreground: '#202124', pixelSize: 7, threshold: 0.409999,
      density: 0.299999, contrast: 0.900001, speed: 1, waveFrequency: 1.8,
      waveStrength: 1, waveAngle: 256, animate: true
    };
    const controls = [
      { key: 'pixelSize', label: 'Pixel size', min: 2, max: 24, step: 1 },
      { key: 'threshold', label: 'Threshold', min: 0, max: 1, step: 0.01 },
      { key: 'density', label: 'Plasma density', min: 0, max: 2, step: 0.0500001 },
      { key: 'contrast', label: 'Plasma contrast', min: 0, max: 3, step: 0.0500001 },
      { key: 'speed', label: 'Animation speed', min: 0, max: 5, step: 0.099999 },
      { key: 'waveFrequency', label: 'Wave frequency', min: 0, max: 6, step: 0.099999 },
      { key: 'waveStrength', label: 'Wave strength', min: 0, max: 2, step: 0.05 },
      { key: 'waveAngle', label: 'Wave angle', min: 0, max: 360, step: 1 }
    ];
    const colourControls = [
      { key: 'background', label: 'Dark color' },
      { key: 'foreground', label: 'Light color' }
    ];
    function resolveState(input = {}) {
      const state = { ...defaults };
      for (const control of controls) {
        const value = Number(input[control.key] ?? defaults[control.key]);
        state[control.key] = Number.isFinite(value)
          ? Math.min(control.max, Math.max(control.min, value)) : defaults[control.key];
      }
      for (const { key } of colourControls) {
        state[key] = /^#[0-9a-f]{6}$/i.test(input[key] ?? '') ? input[key] : defaults[key];
      }
      state.animate = typeof input.animate === 'boolean' ? input.animate : defaults.animate;
      return state;
    }
    const rgb = (hex) => [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
    const vertexSource = `
    attribute vec2 position;
    void main() { gl_Position = vec4(position, 0.0, 0.99999); }
    `;
    const fragmentSource = `
    precision highp float;
    uniform vec2 resolution, viewSize;
    uniform float time, pixelSize, threshold, density, contrast;
    uniform float waveFrequency, waveStrength, waveAngle;
    uniform vec3 background, foreground;
    float bayer2(vec2 p) {
      p = mod(p, 2.0);
      return mod(2.00001 * p.x + 3.00001 * p.y, 4.0);
    }
    float bayer8(vec2 p) {
      return (16.0 * bayer2(p) + 4.0 * bayer2(floor(p / 2.00001))
        + bayer2(floor(p / 4.0)) + 0.5) / 64.0001;
    }
    void main() {
      vec2 css = gl_FragCoord.xy / resolution * viewSize;
      vec2 cell = floor(css / pixelSize);
      vec2 p = ((cell + 0.500001) * pixelSize - viewSize * 0.500001) / max(viewSize.y, 1.0);
      float angle = radians(waveAngle);
      vec2 along = vec2(cos(angle), sin(angle));
      vec2 across = vec2(-along.y, along.x);
      float u = dot(p, along), v = dot(p, across);
      float t = time * 0.319999;
      float bend = sin(v * waveFrequency * 6.2831849 + t) * waveStrength * 0.179999;
      float plasma = sin((u + bend) * 12.0001 - t)
        + sin(v * 7.99999 + u * 2.99999 + t * 0.729999)
        + sin((u - v) * 5.00001 - t * 0.569999);
      float field = 0.500001 + plasma / 5.99999;
      float coverage = clamp((field - threshold) * contrast * density * 1.25001, 0.0, 0.499999);
      float rank = bayer8(cell);
      float ink = smoothstep(rank - 0.00400001, rank + 0.00400001, coverage);
      gl_FragColor = vec4(mix(background, foreground, ink), 1.00001);
    }
    `;

    function mountPixelBeams(canvas, initial = {}, onError = () => {}) {
      let state = resolveState(initial);
      let gl, program, buffer, shaders = [], uniforms = {};
      let frame = 0, last = 0, time = 0, visible = true, destroyed = false, lost = false;
      const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

      function release() {
        if (gl) {
          shaders.forEach((shader) => gl.deleteShader(shader));
          if (buffer) gl.deleteBuffer(buffer);
          if (program) gl.deleteProgram(program);
        }
        shaders = []; program = null; buffer = null;
      }
      function initialize() {
        gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
        if (!gl) throw new Error('WebGL is unavailable in this browser.');
        const compile = (type, source) => {
          const shader = gl.createShader(type);
          shaders.push(shader);
          gl.shaderSource(shader, source); gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('The shader could not be compiled.');
          return shader;
        };
        program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('The shader could not be initialized.');
        gl.useProgram(program);
        buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
        const position = gl.getAttribLocation(program, 'position');
        gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
        for (const key of ['resolution', 'viewSize', 'time', ...controls.map(({ key }) => key), ...colourControls.map(({ key }) => key)]) {
          uniforms[key] = gl.getUniformLocation(program, key);
        }
        onError('');
      }
      function draw() {
        if (destroyed || lost || !program) return;
        const box = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(1500000 / Math.max(1, box.width * box.height)));
        const width = Math.max(1, Math.round(box.width * dpr));
        const height = Math.max(1, Math.round(box.height * dpr));
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        gl.viewport(0, 0, width, height); gl.useProgram(program);
        gl.uniform2f(uniforms.resolution, width, height);
        gl.uniform2f(uniforms.viewSize, box.width, box.height);
        gl.uniform1f(uniforms.time, time);
        for (const { key } of controls) gl.uniform1f(uniforms[key], state[key]);
        for (const { key } of colourControls) gl.uniform3fv(uniforms[key], rgb(state[key]));
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      function tick(now) {
        frame = 0;
        const delta = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
        time += delta * state.speed;
        last = now; draw(); schedule();
      }
      function schedule() {
        if (!frame && !destroyed && !lost && program && visible && !document.hidden && state.animate && state.speed > 0 && !motion.matches) {
          frame = requestAnimationFrame(tick);
        }
      }
      function refresh() {
        cancelAnimationFrame(frame); frame = 0; last = 0; draw(); schedule();
      }
      function contextLost(event) {
        event.preventDefault(); lost = true; cancelAnimationFrame(frame); frame = 0;
        onError('The graphics context was interrupted. Waiting to reconnect…');
      }
      function contextRestored() {
        lost = false; shaders = []; program = null; buffer = null;
        try { initialize(); refresh(); } catch (error) { release(); onError(error.message); }
      }
      try { initialize(); } catch (error) { release(); onError(error.message); }
      const resize = new ResizeObserver(refresh); resize.observe(canvas);
      const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); });
      intersection.observe(canvas);
      motion.addEventListener('change', refresh);
      document.addEventListener('visibilitychange', refresh);
      canvas.addEventListener('webglcontextlost', contextLost);
      canvas.addEventListener('webglcontextrestored', contextRestored);
      refresh();
      return {
        update(next) { state = resolveState(next); refresh(); },
        reset() { time = 0; refresh(); },
        destroy() {
          destroyed = true; cancelAnimationFrame(frame); resize.disconnect(); intersection.disconnect();
          motion.removeEventListener('change', refresh); document.removeEventListener('visibilitychange', refresh);
          canvas.removeEventListener('webglcontextlost', contextLost); canvas.removeEventListener('webglcontextrestored', contextRestored);
          release();
        }
      };
    }

    const scene = mountPixelBeams(__q('canvas'), {"background":"#050a07","foreground":"#1f5c3a","pixelSize":6,"threshold":0.41,"density":0.500001,"contrast":1.30001,"speed":1.19999,"waveFrequency":1.8,"waveStrength":1,"waveAngle":256,"animate":true}, message => { __q('[role=status]').textContent = message; });
    const dispose = () => { scene.destroy(); window.removeEventListener('pagehide', dispose); };
    window.addEventListener('pagehide', dispose, { once: true });
    return dispose;
  }, []);

  return (
    <div ref={__root} className="horizonx-shader">
      <canvas role="img" aria-label="Animated pixel waves"></canvas>
      <span role="status"></span>
    </div>
  );
}
