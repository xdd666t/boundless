import { createImageDataCompat } from '../wasm';
import type { ColorAdjustments } from './colorTypes';
import { applyColorAdjustmentsCpu } from './cpuColorPipeline';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_texelSize;
uniform float u_exposure;
uniform float u_brightness;
uniform float u_contrast;
uniform float u_highlights;
uniform float u_shadows;
uniform float u_temperature;
uniform float u_tint;
uniform float u_vibrance;
uniform float u_saturation;
uniform float u_sharpen;
uniform float u_vignette;
uniform float u_grain;
uniform float u_grayscale;
uniform float u_invert;
in vec2 v_uv;
out vec4 outColor;

float hashNoise(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec4 base = texture(u_tex, uv);
  vec3 c = base.rgb;

  if (u_sharpen > 0.0) {
    vec3 l = texture(u_tex, uv + vec2(-u_texelSize.x, 0.0)).rgb;
    vec3 r = texture(u_tex, uv + vec2(u_texelSize.x, 0.0)).rgb;
    vec3 t = texture(u_tex, uv + vec2(0.0, -u_texelSize.y)).rgb;
    vec3 b = texture(u_tex, uv + vec2(0.0, u_texelSize.y)).rgb;
    vec3 lap = c * 4.0 - (l + r + t + b);
    c += lap * (u_sharpen * 0.85);
  }

  c = c * pow(2.0, u_exposure * 2.0) + u_brightness * 0.5;
  c = (c - 0.5) * (1.0 + u_contrast) + 0.5;

  float lum = dot(clamp(c, 0.0, 1.0), vec3(0.2126, 0.7152, 0.0722));
  float shWeight = (1.0 - lum) * (1.0 - lum);
  float hiWeight = lum * lum;
  c += (u_shadows * 0.45 * shWeight + u_highlights * 0.45 * hiWeight);

  float temp = u_temperature * 0.16;
  float tint = u_tint * 0.14;
  c.r += temp + tint * 0.3;
  c.g -= tint * 0.6;
  c.b += -temp + tint * 0.3;

  float avg = (c.r + c.g + c.b) / 3.0;
  float mx = max(c.r, max(c.g, c.b));
  float vibAmt = u_vibrance * (1.0 - min(1.0, abs(mx - avg) * 2.5));
  float satFactor = max(0.0, 1.0 + u_saturation + vibAmt);
  float gray = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(gray), c, satFactor);

  if (u_grayscale > 0.0) {
    float bw = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(c, vec3(bw), u_grayscale);
  }
  if (u_invert > 0.0) {
    c = mix(c, 1.0 - clamp(c, 0.0, 1.0), u_invert);
  }
  if (u_vignette > 0.0) {
    float dist = length(v_uv - 0.5) * 1.4142;
    c *= max(0.0, 1.0 - u_vignette * dist * dist * 0.92);
  }
  if (u_grain > 0.0) {
    float n = (hashNoise(gl_FragCoord.xy) - 0.5) * u_grain * 0.14;
    c += n;
  }

  outColor = vec4(clamp(c, 0.0, 1.0), base.a);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 shader creation failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? 'unknown shader error';
    gl.deleteShader(shader);
    throw new Error(info);
  }
  return shader;
}

function linkColorProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  const program = gl.createProgram();
  if (!program) throw new Error('WebGL2 program creation failed');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) ?? 'program link error';
    gl.deleteProgram(program);
    throw new Error(info);
  }
  return program;
}

function setColorUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  adj: ColorAdjustments,
  width: number,
  height: number
): void {
  const set1f = (name: string, val: number) => {
    const loc = gl.getUniformLocation(program, name);
    if (loc) gl.uniform1f(loc, val);
  };
  const texelLoc = gl.getUniformLocation(program, 'u_texelSize');
  if (texelLoc) gl.uniform2f(texelLoc, 1 / Math.max(1, width), 1 / Math.max(1, height));
  set1f('u_exposure', adj.exposure / 100);
  set1f('u_brightness', adj.brightness / 100);
  set1f('u_contrast', adj.contrast / 100);
  set1f('u_highlights', adj.highlights / 100);
  set1f('u_shadows', adj.shadows / 100);
  set1f('u_temperature', adj.temperature / 100);
  set1f('u_tint', adj.tint / 100);
  set1f('u_vibrance', adj.vibrance / 100);
  set1f('u_saturation', adj.saturation / 100);
  set1f('u_sharpen', adj.sharpen / 100);
  set1f('u_vignette', adj.vignette / 100);
  set1f('u_grain', adj.grain / 100);
  set1f('u_grayscale', adj.grayscale / 100);
  set1f('u_invert', adj.invert / 100);
}

export class WebGL2ColorEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private vbo: WebGLBuffer | null = null;
  private sourceWidth = 0;
  private sourceHeight = 0;
  private fallbackSource: ImageData | null = null;
  public readonly mode: 'webgl2' | 'canvas2d';

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    try {
      const gl = canvas.getContext('webgl2', {
        preserveDrawingBuffer: true,
        premultipliedAlpha: false,
        alpha: true,
      });
      if (gl) {
        this.gl = gl;
        this.initGlResources(gl);
        this.mode = 'webgl2';
        return;
      }
    } catch {
      this.gl = null;
    }
    this.mode = 'canvas2d';
  }

  private initGlResources(gl: WebGL2RenderingContext): void {
    this.program = linkColorProgram(gl);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  setSourceImageData(source: ImageData): void {
    this.sourceWidth = source.width;
    this.sourceHeight = source.height;
    this.canvas.width = source.width;
    this.canvas.height = source.height;
    this.fallbackSource = source;

    if (this.gl && this.texture) {
      this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);
      this.gl.texImage2D(
        this.gl.TEXTURE_2D,
        0,
        this.gl.RGBA,
        source.width,
        source.height,
        0,
        this.gl.RGBA,
        this.gl.UNSIGNED_BYTE,
        source.data
      );
    }
  }

  render(adj: ColorAdjustments): void {
    if (this.sourceWidth <= 0 || this.sourceHeight <= 0) return;
    if (this.gl && this.program && this.texture && this.vbo) {
      const gl = this.gl;
      gl.viewport(0, 0, this.sourceWidth, this.sourceHeight);
      gl.useProgram(this.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(gl.getUniformLocation(this.program, 'u_tex'), 0);
      setColorUniforms(gl, this.program, adj, this.sourceWidth, this.sourceHeight);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      const posLoc = gl.getAttribLocation(this.program, 'a_pos');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }
    if (this.fallbackSource) {
      const processed = applyColorAdjustmentsCpu(this.fallbackSource, adj);
      const ctx = this.canvas.getContext('2d');
      if (ctx) ctx.putImageData(processed, 0, 0);
    }
  }

  readPixels(): ImageData | null {
    if (this.sourceWidth <= 0 || this.sourceHeight <= 0) return null;
    if (this.gl) {
      const w = this.sourceWidth;
      const h = this.sourceHeight;
      const raw = new Uint8Array(w * h * 4);
      this.gl.readPixels(0, 0, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, raw);
      const flipped = new Uint8ClampedArray(w * h * 4);
      const rowBytes = w * 4;
      for (let y = 0; y < h; y += 1) {
        const srcOff = (h - 1 - y) * rowBytes;
        flipped.set(raw.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
      }
      return createImageDataCompat(flipped, w, h);
    }
    const ctx = this.canvas.getContext('2d');
    return ctx ? ctx.getImageData(0, 0, this.sourceWidth, this.sourceHeight) : null;
  }

  dispose(): void {
    if (this.gl) {
      if (this.texture) this.gl.deleteTexture(this.texture);
      if (this.vbo) this.gl.deleteBuffer(this.vbo);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.gl = null;
    this.texture = null;
    this.vbo = null;
    this.program = null;
    this.fallbackSource = null;
  }
}

export function renderColorAdjustedImageData(
  source: ImageData,
  adj: ColorAdjustments
): ImageData {
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      const engine = new WebGL2ColorEngine(canvas);
      if (engine.mode === 'webgl2') {
        engine.setSourceImageData(source);
        engine.render(adj);
        const pixels = engine.readPixels();
        engine.dispose();
        if (pixels) return pixels;
      }
      engine.dispose();
    } catch {
      // Fall back to deterministic CPU pipeline
    }
  }
  return applyColorAdjustmentsCpu(source, adj);
}
