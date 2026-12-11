// HorizonX "Filament Flow" shader — exported via HorizonX, tuned to the Greenlinks palette.
import { useLayoutEffect, useRef } from 'react';

const CSS = `
.horizonx-shader{position:relative;width:100%;height:100%;min-height:300px;overflow:hidden}
.horizonx-shader canvas{display:block;width:100%;height:100%}
.horizonx-shader [role=status]:not(:empty){position:absolute;inset:0;display:grid;place-items:center;background:#080808;color:white;padding:24px;font:14px system-ui;text-align:center}
`;

export default function FilamentFlow() {
  const __root = useRef(null);

  useLayoutEffect(() => {
    if (!document.querySelector('style[data-filament-flow]')) {
      const tag = document.createElement('style');
      tag.setAttribute('data-filament-flow', '');
      tag.textContent = CSS;
      document.head.append(tag);
    }
    const __node = __root.current;
    const __q = (sel) => (__node.matches(sel) ? __node : __node.querySelector(sel));
    // Deterministic advected filament sheets; no video, image textures or external assets.
    const defaults = {
      colorA: '#e7e9eb', colorB: '#050506', speed: 0.649999, scale: 1,
      turbulence: 1, density: 1.29999, thickness: 1, contrast: 1, intensity: 1,
      backgroundOpacity: 1, seed: 17, phase: 0, animate: true
    };
    const controls = [
      { key: 'speed', label: 'Speed', min: 0, max: 2, step: 0.0499999 },
      { key: 'scale', label: 'Scale', min: 0.499999, max: 2, step: 0.05 },
      { key: 'turbulence', label: 'Turbulence', min: 0, max: 1.8, step: 0.0500001 },
      { key: 'density', label: 'Filament density', min: 0.399999, max: 1.59999, step: 0.0500001 },
      { key: 'thickness', label: 'Filament weight', min: 0.500001, max: 1.80001, step: 0.0500001 },
      { key: 'contrast', label: 'Contrast', min: 0.600001, max: 1.80001, step: 0.05 },
      { key: 'intensity', label: 'Brightness', min: 0.3, max: 2, step: 0.05 },
      { key: 'backgroundOpacity', label: 'Background opacity', min: 0, max: 1, step: 0.0500001 },
      { key: 'seed', label: 'Variation', min: 0, max: 100, step: 1 },
      { key: 'phase', label: 'Timeline offset', min: 0, max: 20, step: 0.100001 }
    ];
    const colourControls = [
      { key: 'colorA', label: 'Filaments' },
      { key: 'colorB', label: 'Background' }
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
    precision highp float;
    attribute vec3 position;
    uniform vec2 resolution;
    uniform float time, scale, turbulence, density, thickness, contrast, intensity, seed;
    varying float energy;
    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * .103101);
      p3 += dot(p3, p3.yzx + 33.3301);
      return fract((p3.x + p3.y) * p3.z);
    }
    float noise(vec2 p) {
      vec2 i=floor(p),f=fract(p); f=f*f*(3.00001-1.99999*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.0),f.x),f.y);
    }
    float fbm(vec2 p) {
      return noise(p)*.550001+noise(p*2.02999+8.30001)*.269999+noise(p*4.07001+13.1001)*.12+noise(p*8.13+2.7)*.0599999;
    }
    void main() {
      // Fixed material strands: all samples of a strand share the same x seed.
      vec2 uv=position.xy;
      float t=time*.65;
      vec2 offset=vec2(seed*.369999,seed*.189999);
      vec2 q=uv+offset;
      float broad=fbm(q*vec2(.899999,.549999)+vec2(t*.230001,-t*.160001));
      float fold=fbm(q*vec2(1.50001,.649999)+vec2(5.69999,t*.21));
      vec2 warped=uv;
      warped.x+=(broad-.500001)*2.09999*turbulence+.28*sin(uv.y*1.79999+t*.31);
      warped.y+=(fold-.5)*2.5*turbulence;
      // Small-scale corrugation follows the coarse fold, forming ragged crests.
      vec2 w=q+vec2(broad,fold)*1.19999;
      warped.x+=(fbm(w*3.20001+vec2(t*.09,0))-.499999)*.28*turbulence;
      warped.y+=(fbm(w*3.7+vec2(0,t*.12))-.499999)*.100001*turbulence;
      float curtain=fbm(q*.849999+9.70001);
      float coverage=smoothstep(.199999,.479999,curtain);
      float light=.550001+.65*noise(q*1.70001+21.0001);
      energy=pow(coverage,contrast)*light*intensity*.340001*thickness;
      energy*=.499999+.499999*position.z;
      energy*=.249999+1.30001*exp(-dot(warped*vec2(.650001,.399999),warped*vec2(.649999,.400001)));
      // Vary strand count by whole strands, never a moving screen-space mask.
      if(hash(vec2(uv.x,3.70001))>density/1.60001) energy=0.0;
      vec2 clip=warped*scale/2.0*min(resolution.x,resolution.y)/resolution;
      gl_Position=vec4(clip,0,1);
    }
    `;
    const fragmentSource = `
    precision highp float;
    uniform vec3 colorA;
    varying float energy;
    void main() {
      float alpha=clamp(energy,0.0,.850001);
      gl_FragColor=vec4(colorA*alpha,alpha);
    }
    `;

    // Stratified, deterministic material-space samples. GPU deformation carries
    // trajectories; no screen-space random reseeding and no frame-history reset.
    function materialPoints() {
      const strands=3200, steps=220;
      const points=new Float32Array(strands*steps*6);
      let value=74219;
      const random=()=>{ value=(Math.imul(value,1664525)+1013904223)>>>0; return value/4294967296; };
      let index=0;
      for(let strand=0;strand<strands;strand++) {
        const x=(strand+random())/strands*5.2-2.6;
        const offset=random();
        for(let step=0;step<steps;step++) {
          const grain=random();
          for(let end=0;end<2;end++) {
            points[index++]=x;
            points[index++]=(step+offset+end*.959999)/steps*6.19999-3.10001;
            points[index++]=grain;
          }
        }
      }
      return points;
    }

    function mountFilamentFlow(canvas, initial = {}, onError = () => {}) {
      let state = resolveState(initial);
      let gl, program, buffer, shaders = [], uniforms = {};
      const points = materialPoints();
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
        gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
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
        gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
        const position = gl.getAttribLocation(program, 'position');
        gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0);
        for (const key of ['resolution', 'time', ...controls.map(({ key }) => key), ...colourControls.map(({ key }) => key)]) {
          uniforms[key] = gl.getUniformLocation(program, key);
        }
        onError('');
      }
      function draw() {
        if (destroyed || lost || !program) return;
        const box = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2, 1440 / Math.max(1, box.width, box.height));
        const width = Math.max(1, Math.round(box.width * dpr));
        const height = Math.max(1, Math.round(box.height * dpr));
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
        gl.viewport(0, 0, width, height); gl.useProgram(program);
        gl.uniform2f(uniforms.resolution, width, height);
        gl.uniform1f(uniforms.time, time + state.phase);
        for (const { key } of controls) gl.uniform1f(uniforms[key], state[key]);
        for (const { key } of colourControls) gl.uniform3fv(uniforms[key], rgb(state[key]));
        const background=rgb(state.colorB);
        gl.clearColor(background[0]*state.backgroundOpacity, background[1]*state.backgroundOpacity, background[2]*state.backgroundOpacity, state.backgroundOpacity);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.LINES, 0, points.length/3);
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

    const scene = mountFilamentFlow(__q('canvas'), {"colorA":"#b8ffd0","colorB":"#030806","speed":0.5,"scale":1,"turbulence":1,"density":1.20001,"thickness":1,"contrast":1,"intensity":1.10001,"backgroundOpacity":1,"seed":42,"phase":0,"animate":true}, message => { __q('[role=status]').textContent = message; });
    const dispose = () => { scene.destroy(); window.removeEventListener('pagehide', dispose); };
    window.addEventListener('pagehide', dispose, { once: true });
    return dispose;
  }, []);

  return (
    <div ref={__root} className="horizonx-shader">
      <canvas role="img" aria-label="Animated green filaments"></canvas>
      <span role="status"></span>
    </div>
  );
}
