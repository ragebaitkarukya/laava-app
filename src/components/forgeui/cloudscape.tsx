/**
 * An animated sky: soft clouds drifting over a gradient from `colorBottom` through `colorMid` to `colorTop`, drawn
 * by one WebGL pass (layered noise, warped by itself so the clouds roll rather than slide). The owner asked for
 * ForgeUI's Cloudscape behind the upgrade panel (2026-11-15); its source is not public, so this is our own with
 * the same props. It holds still for people who ask for less motion, stops drawing when off screen, and is a
 * plain gradient where WebGL is missing.
 */

import React, { useEffect, useRef } from 'react';

export interface CloudscapeProps {
  colorBottom?: string;
  colorMid?: string;
  colorTop?: string;
  /** 1 is a slow drift; 2 twice as fast; 0 still. */
  speed?: number;
  height?: string | number;
  className?: string;
  style?: React.CSSProperties;
}

const VERTEX = `attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAGMENT = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uBottom;
uniform vec3 uMid;
uniform vec3 uTop;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 turn = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) {
    v += a * noise(p);
    p = turn * p;
    a *= 0.5;
  }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = vec2(uv.x * uRes.x / uRes.y, uv.y) * 2.4;
  float t = uTime * 0.035;
  vec2 q = vec2(fbm(p + vec2(t, 0.0)), fbm(p + vec2(-t * 0.6, 1.7)));
  float c = fbm(p + 1.7 * q + vec2(t * 1.3, t * 0.15));
  vec3 sky = uv.y < 0.5 ? mix(uBottom, uMid, smoothstep(0.0, 0.5, uv.y)) : mix(uMid, uTop, smoothstep(0.5, 1.0, uv.y));
  float cloud = smoothstep(0.40, 0.80, c);
  vec3 col = mix(sky, vec3(1.0), cloud * 0.85);
  col -= vec3(0.06, 0.05, 0.02) * smoothstep(0.58, 0.92, c) * (1.0 - uv.y);
  gl_FragColor = vec4(col, 1.0);
}`;

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0');
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export default function Cloudscape({ colorBottom = '#87ceeb', colorMid = '#f8f8f8', colorTop = '#ffffff', speed = 1, height = '100%', className = '', style }: CloudscapeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl', { antialias: false, premultipliedAlpha: false });
    if (!canvas || !gl) return; // the gradient behind the canvas shows instead

    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);

    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const [uRes, uTime] = [uniform('uRes'), uniform('uTime')];
    gl.uniform3fv(uniform('uBottom'), rgb(colorBottom));
    gl.uniform3fv(uniform('uMid'), rgb(colorMid));
    gl.uniform3fv(uniform('uTop'), rgb(colorTop));

    // A soft sky needs no more than this many pixels: sharper costs the GPU for nothing anyone sees.
    const fit = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
    };
    const sized = new ResizeObserver(fit);
    sized.observe(canvas);
    fit();

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches || speed === 0;
    let frame = 0;
    let visible = true;
    const began = performance.now();
    const draw = (now: number) => {
      gl.uniform1f(uTime, still ? 12 : ((now - began) / 1000) * speed + 12);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!still && visible) frame = requestAnimationFrame(draw);
    };
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      cancelAnimationFrame(frame);
      if (visible) frame = requestAnimationFrame(draw);
    });
    seen.observe(canvas);
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      sized.disconnect();
      seen.disconnect();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, [colorBottom, colorMid, colorTop, speed]);

  return (
    <div className={`relative overflow-hidden ${className}`} style={{ height, background: `linear-gradient(to top, ${colorBottom}, ${colorMid} 50%, ${colorTop})`, ...style }}>
      <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden />
    </div>
  );
}
