/**
 * Lossless Concert Photo Color-Correction Engine
 * - Real-time GPU preview via WebGL (GLSL ES 1.00 for universal mobile/desktop support)
 * - Exact-parity Float32 CPU fallback when WebGL is unavailable
 * - Tiled Full-Resolution Export (never downscales — supports 24MP–60MP+ photos safely on iOS/Android)
 * - Smart Concert Midtone Auto-White-Balance & Stage-Cast Analyzer
 */

import { injectJpegMetadata } from './exif.js';
import { isIdentityParams } from './presets.js';

const VERTEX_SHADER_SRC = `
  attribute vec2 a_position;
  attribute vec2 a_texCoord;
  varying vec2 v_texCoord;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texCoord = a_texCoord;
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision highp float;

  uniform sampler2D u_image;
  uniform float u_temp;
  uniform float u_tint;
  uniform float u_exposure;
  uniform float u_contrast;
  uniform float u_highlights;
  uniform float u_shadows;
  uniform float u_whites;
  uniform float u_dehaze;
  uniform float u_saturation;
  uniform float u_vibrance;

  uniform float u_supBlue;
  uniform float u_supRed;
  uniform float u_supPurple;
  uniform float u_supGreen;
  uniform float u_supYellow;
  uniform float u_supCyan;
  uniform float u_supPink;

  varying vec2 v_texCoord;

  float getLuma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  vec3 rgbToHsl(vec3 c) {
    float maxC = max(c.r, max(c.g, c.b));
    float minC = min(c.r, min(c.g, c.b));
    float l = 0.5 * (maxC + minC);
    float d = maxC - minC;
    float s = 0.0;
    float h = 0.0;
    if (d > 1e-5) {
      s = (l > 0.5) ? (d / (2.0 - maxC - minC)) : (d / (maxC + minC));
      if (maxC == c.r) {
        h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
      } else if (maxC == c.g) {
        h = (c.b - c.r) / d + 2.0;
      } else {
        h = (c.r - c.g) / d + 4.0;
      }
      h /= 6.0;
    }
    return vec3(h, s, l);
  }

  float hue2rgb(float p, float q, float t) {
    if (t < 0.0) t += 1.0;
    if (t > 1.0) t -= 1.0;
    if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
    if (t < 0.5) return q;
    if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
    return p;
  }

  vec3 hslToRgb(vec3 hsl) {
    float h = hsl.x;
    float s = hsl.y;
    float l = hsl.z;
    if (s <= 1e-5) {
      return vec3(l);
    }
    float q = (l < 0.5) ? (l * (1.0 + s)) : (l + s - l * s);
    float p = 2.0 * l - q;
    return vec3(
      hue2rgb(p, q, h + 1.0 / 3.0),
      hue2rgb(p, q, h),
      hue2rgb(p, q, h - 1.0 / 3.0)
    );
  }

  float hueWeight(float hDeg, float centerDeg, float halfWidthDeg) {
    float diff = abs(mod(hDeg - centerDeg + 540.0, 360.0) - 180.0);
    return 1.0 - smoothstep(0.0, halfWidthDeg, diff);
  }

  vec3 softClip(vec3 c) {
    // Gentle highlight shoulder above 0.92 to avoid harsh LED clipping
    vec3 over = max(c - vec3(0.92), vec3(0.0));
    vec3 base = min(c, vec3(0.92));
    vec3 rolled = base + (vec3(0.08) * (over / (over + vec3(0.08))));
    return clamp(rolled, 0.0, 1.0);
  }

  void main() {
    vec4 texel = texture2D(u_image, v_texCoord);
    vec3 c = texel.rgb;

    // 1. Pre-suppression stage LED overload relief (rescues detail in clipped red/blue LED washes)
    if (u_supRed > 0.001) {
      float redExcess = max(0.0, c.r - max(c.g, c.b));
      float relief = redExcess * u_supRed * 0.42;
      c.r -= relief * 0.74;
      c.g += relief * 0.32;
      c.b += relief * 0.28;
      c = clamp(c, 0.0, 1.0);
    }
    if (u_supBlue > 0.001) {
      float blueExcess = max(0.0, c.b - max(c.r, c.g));
      float relief = blueExcess * u_supBlue * 0.44;
      c.b -= relief * 0.78;
      c.r += relief * 0.34;
      c.g += relief * 0.20;
      c = clamp(c, 0.0, 1.0);
    }

    // 2. Photographic White Balance (Exponential Temperature & Tint with luminance preservation)
    if (abs(u_temp) > 0.001 || abs(u_tint) > 0.001) {
      float lumaBefore = getLuma(c);
      vec3 gain = vec3(
        pow(2.0,  u_temp * 0.65 + u_tint * 0.28),
        pow(2.0, -u_tint * 0.44),
        pow(2.0, -u_temp * 0.72 + u_tint * 0.28)
      );
      vec3 wb = c * gain;
      float lumaAfter = max(getLuma(wb), 1e-4);
      float preserve = mix(1.0, lumaBefore / lumaAfter, 0.76);
      c = softClip(wb * preserve);
    }

    // 3. Targeted Stage-Light Selective Color Suppression (7 bands in HSL)
    float anySup = u_supBlue + u_supRed + u_supPurple + u_supGreen + u_supYellow + u_supCyan + u_supPink;
    if (anySup > 0.001) {
      vec3 hsl = rgbToHsl(c);
      float hDeg = hsl.x * 360.0;
      float satGate = smoothstep(0.04, 0.26, hsl.y);

      float wBlue   = hueWeight(hDeg, 224.0, 52.0) * u_supBlue;
      float wRed    = hueWeight(hDeg, 2.0,   38.0) * u_supRed;
      float wPurple = hueWeight(hDeg, 278.0, 46.0) * u_supPurple;
      float wGreen  = hueWeight(hDeg, 122.0, 48.0) * u_supGreen;
      float wYellow = hueWeight(hDeg, 50.0,  36.0) * u_supYellow;
      float wCyan   = hueWeight(hDeg, 184.0, 44.0) * u_supCyan;
      float wPink   = hueWeight(hDeg, 322.0, 42.0) * u_supPink;

      float totalSatDrop = clamp(
        (wBlue * 0.74 + wRed * 0.64 + wPurple * 0.80 + wGreen * 0.76 + wYellow * 0.68 + wCyan * 0.76 + wPink * 0.78) * satGate,
        0.0,
        0.90
      );
      hsl.y *= (1.0 - totalSatDrop);

      // Gentle luminance compensation so neutralized stage casts restore natural face clarity
      float lumDelta = (
        wBlue * 0.055 +
        wPurple * 0.050 +
        wGreen * 0.040 +
        wCyan * 0.045 +
        wPink * 0.045 -
        wRed * 0.025 -
        wYellow * 0.025
      ) * satGate * (1.0 - abs(2.0 * hsl.z - 1.0));
      hsl.z = clamp(hsl.z + lumDelta, 0.0, 1.0);

      // Subtle hue nudging toward natural warm skin for residual cast
      float hueNudge = (wRed * 0.022 - wYellow * 0.012) * satGate;
      hsl.x = fract(hsl.x + hueNudge);

      c = hslToRgb(hsl);
    }

    // 4. Dehaze / Stage Fog Removal
    if (abs(u_dehaze) > 0.001) {
      float darkCh = min(c.r, min(c.g, c.b));
      if (u_dehaze > 0.0) {
        float hazeLift = u_dehaze * 0.16;
        float veil = hazeLift * (1.0 - smoothstep(0.0, 0.75, darkCh));
        c = (c - vec3(veil * 0.65)) / max(1.0 - hazeLift * 0.55, 0.65);
        c = clamp(c, 0.0, 1.0);
      } else {
        float mist = (-u_dehaze) * 0.14;
        c = mix(c, vec3(0.88), mist * 0.45);
      }
    }

    // 5. Exposure (smooth EV curve with highlight protection)
    if (abs(u_exposure) > 0.001) {
      float ev = pow(2.0, u_exposure * 0.95);
      c = softClip(c * ev);
    }

    // 6. Highlights, Shadows & Face/Key Light (Whites)
    if (abs(u_highlights) > 0.001 || abs(u_shadows) > 0.001 || abs(u_whites) > 0.001) {
      float luma = getLuma(c);
      float hiMask = smoothstep(0.42, 1.0, luma);
      float shMask = 1.0 - smoothstep(0.0, 0.56, luma);
      // Bell-shaped facial midtone-to-upper-midtone mask for "面光提亮"
      float faceMask = smoothstep(0.14, 0.50, luma) * (1.0 - smoothstep(0.72, 1.0, luma));

      float delta =
        u_highlights * 0.28 * hiMask +
        u_shadows * 0.26 * shMask +
        u_whites * 0.24 * (faceMask * 0.85 + hiMask * 0.25);

      // Scale channels proportionally to preserve hue while adjusting brightness
      float targetLuma = clamp(luma + delta, 0.0, 1.0);
      if (luma > 1e-4) {
        float ratio = targetLuma / luma;
        c = softClip(mix(c + vec3(delta), c * ratio, 0.65));
      } else {
        c = clamp(c + vec3(max(0.0, delta)), 0.0, 1.0);
      }
    }

    // 7. Contrast (smooth S-curve around midtone)
    if (abs(u_contrast) > 0.001) {
      float factor = 1.0 + u_contrast * 0.55;
      c = clamp((c - 0.5) * factor + 0.5, 0.0, 1.0);
    }

    // 8. Vibrance (skin-protected smart saturation) & Saturation
    if (abs(u_vibrance) > 0.001 || abs(u_saturation) > 0.001) {
      float luma = getLuma(c);
      float maxC = max(c.r, max(c.g, c.b));
      float minC = min(c.r, min(c.g, c.b));
      float sat = maxC - minC;

      if (abs(u_vibrance) > 0.001) {
        vec3 hsl = rgbToHsl(c);
        float hDeg = hsl.x * 360.0;
        float skinMask = hueWeight(hDeg, 26.0, 22.0);
        float vibWeight = (1.0 - sat) * (1.0 - skinMask * 0.45);
        float vibScale = 1.0 + u_vibrance * 0.72 * vibWeight;
        c = clamp(mix(vec3(luma), c, max(0.0, vibScale)), 0.0, 1.0);
      }

      if (abs(u_saturation) > 0.001) {
        float satScale = 1.0 + u_saturation * 0.85;
        c = clamp(mix(vec3(getLuma(c)), c, max(0.0, satScale)), 0.0, 1.0);
      }
    }

    gl_FragColor = vec4(clamp(c, 0.0, 1.0), texel.a);
  }
`;

/**
 * Exact-parity CPU Float32 pixel processor (fallback when WebGL is unavailable).
 */
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function cpuHueWeight(hDeg, centerDeg, halfWidthDeg) {
  let diff = ((hDeg - centerDeg + 540) % 360) - 180;
  if (diff < 0) diff = -diff;
  return 1 - smoothstep(0, halfWidthDeg, diff);
}

function cpuRgbToHsl(r, g, b) {
  const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
  const l = 0.5 * (maxC + minC);
  const d = maxC - minC;
  let s = 0;
  let h = 0;
  if (d > 1e-5) {
    s = l > 0.5 ? d / (2 - maxC - minC) : d / (maxC + minC);
    if (maxC === r) {
      h = (g - b) / d + (g < b ? 6 : 0);
    } else if (maxC === g) {
      h = (b - r) / d + 2;
    } else {
      h = (r - g) / d + 4;
    }
    h /= 6;
  }
  return [h, s, l];
}

function cpuHue2Rgb(p, q, t) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 0.5) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function cpuHslToRgb(h, s, l) {
  if (s <= 1e-5) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    cpuHue2Rgb(p, q, h + 1 / 3),
    cpuHue2Rgb(p, q, h),
    cpuHue2Rgb(p, q, h - 1 / 3),
  ];
}

function cpuSoftClip(v) {
  if (v <= 0) return 0;
  if (v <= 0.92) return v;
  const over = v - 0.92;
  return clamp01(0.92 + 0.08 * (over / (over + 0.08)));
}

export function processImageDataCPU(imageData, p) {
  const data = imageData.data;
  const len = data.length;
  const anySup =
    p.suppressBlue + p.suppressRed + p.suppressPurple + p.suppressGreen +
    p.suppressYellow + p.suppressCyan + p.suppressPink;
  const doWB = Math.abs(p.temperature) > 0.001 || Math.abs(p.tint) > 0.001;
  const rGain = Math.pow(2, p.temperature * 0.65 + p.tint * 0.28);
  const gGain = Math.pow(2, -p.tint * 0.44);
  const bGain = Math.pow(2, -p.temperature * 0.72 + p.tint * 0.28);
  const ev = Math.abs(p.exposure) > 0.001 ? Math.pow(2, p.exposure * 0.95) : 1;
  const doTone =
    Math.abs(p.highlights) > 0.001 ||
    Math.abs(p.shadows) > 0.001 ||
    Math.abs(p.whites) > 0.001;
  const doContrast = Math.abs(p.contrast) > 0.001;
  const contrastFactor = 1 + p.contrast * 0.55;

  for (let i = 0; i < len; i += 4) {
    let r = data[i] / 255;
    let g = data[i + 1] / 255;
    let b = data[i + 2] / 255;

    if (p.suppressRed > 0.001) {
      const redExcess = Math.max(0, r - Math.max(g, b));
      const relief = redExcess * p.suppressRed * 0.42;
      r = clamp01(r - relief * 0.74);
      g = clamp01(g + relief * 0.32);
      b = clamp01(b + relief * 0.28);
    }
    if (p.suppressBlue > 0.001) {
      const blueExcess = Math.max(0, b - Math.max(r, g));
      const relief = blueExcess * p.suppressBlue * 0.44;
      b = clamp01(b - relief * 0.78);
      r = clamp01(r + relief * 0.34);
      g = clamp01(g + relief * 0.20);
    }

    if (doWB) {
      const lumaBefore = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const wr = r * rGain;
      const wg = g * gGain;
      const wb = b * bGain;
      const lumaAfter = Math.max(0.2126 * wr + 0.7152 * wg + 0.0722 * wb, 1e-4);
      const preserve = 1 + (lumaBefore / lumaAfter - 1) * 0.76;
      r = cpuSoftClip(wr * preserve);
      g = cpuSoftClip(wg * preserve);
      b = cpuSoftClip(wb * preserve);
    }

    if (anySup > 0.001) {
      let [h, s, l] = cpuRgbToHsl(r, g, b);
      const hDeg = h * 360;
      const satGate = smoothstep(0.04, 0.26, s);

      const wBlue = cpuHueWeight(hDeg, 224, 52) * p.suppressBlue;
      const wRed = cpuHueWeight(hDeg, 2, 38) * p.suppressRed;
      const wPurple = cpuHueWeight(hDeg, 278, 46) * p.suppressPurple;
      const wGreen = cpuHueWeight(hDeg, 122, 48) * p.suppressGreen;
      const wYellow = cpuHueWeight(hDeg, 50, 36) * p.suppressYellow;
      const wCyan = cpuHueWeight(hDeg, 184, 44) * p.suppressCyan;
      const wPink = cpuHueWeight(hDeg, 322, 42) * p.suppressPink;

      const totalSatDrop = Math.min(
        0.90,
        Math.max(
          0,
          (wBlue * 0.74 + wRed * 0.64 + wPurple * 0.80 + wGreen * 0.76 +
            wYellow * 0.68 + wCyan * 0.76 + wPink * 0.78) * satGate
        )
      );
      s *= 1 - totalSatDrop;

      const lumDelta =
        (wBlue * 0.055 + wPurple * 0.050 + wGreen * 0.040 + wCyan * 0.045 +
          wPink * 0.045 - wRed * 0.025 - wYellow * 0.025) *
        satGate * (1 - Math.abs(2 * l - 1));
      l = clamp01(l + lumDelta);

      const hueNudge = (wRed * 0.022 - wYellow * 0.012) * satGate;
      h = (h + hueNudge + 1) % 1;

      [r, g, b] = cpuHslToRgb(h, s, l);
    }

    if (Math.abs(p.dehaze) > 0.001) {
      const darkCh = Math.min(r, g, b);
      if (p.dehaze > 0) {
        const hazeLift = p.dehaze * 0.16;
        const veil = hazeLift * (1 - smoothstep(0, 0.75, darkCh));
        const inv = 1 / Math.max(1 - hazeLift * 0.55, 0.65);
        r = clamp01((r - veil * 0.65) * inv);
        g = clamp01((g - veil * 0.65) * inv);
        b = clamp01((b - veil * 0.65) * inv);
      } else {
        const mixAmt = (-p.dehaze) * 0.14 * 0.45;
        r = r + (0.88 - r) * mixAmt;
        g = g + (0.88 - g) * mixAmt;
        b = b + (0.88 - b) * mixAmt;
      }
    }

    if (ev !== 1) {
      r = cpuSoftClip(r * ev);
      g = cpuSoftClip(g * ev);
      b = cpuSoftClip(b * ev);
    }

    if (doTone) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const hiMask = smoothstep(0.42, 1.0, luma);
      const shMask = 1 - smoothstep(0.0, 0.56, luma);
      const faceMask = smoothstep(0.14, 0.50, luma) * (1 - smoothstep(0.72, 1.0, luma));
      const delta =
        p.highlights * 0.28 * hiMask +
        p.shadows * 0.26 * shMask +
        p.whites * 0.24 * (faceMask * 0.85 + hiMask * 0.25);

      const targetLuma = clamp01(luma + delta);
      if (luma > 1e-4) {
        const ratio = targetLuma / luma;
        r = cpuSoftClip((r + delta) * 0.35 + (r * ratio) * 0.65);
        g = cpuSoftClip((g + delta) * 0.35 + (g * ratio) * 0.65);
        b = cpuSoftClip((b + delta) * 0.35 + (b * ratio) * 0.65);
      } else {
        const pos = Math.max(0, delta);
        r = clamp01(r + pos);
        g = clamp01(g + pos);
        b = clamp01(b + pos);
      }
    }

    if (doContrast) {
      r = clamp01((r - 0.5) * contrastFactor + 0.5);
      g = clamp01((g - 0.5) * contrastFactor + 0.5);
      b = clamp01((b - 0.5) * contrastFactor + 0.5);
    }

    if (Math.abs(p.vibrance) > 0.001) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      const [h] = cpuRgbToHsl(r, g, b);
      const skinMask = cpuHueWeight(h * 360, 26, 22);
      const vibScale = Math.max(0, 1 + p.vibrance * 0.72 * (1 - sat) * (1 - skinMask * 0.45));
      r = clamp01(luma + (r - luma) * vibScale);
      g = clamp01(luma + (g - luma) * vibScale);
      b = clamp01(luma + (b - luma) * vibScale);
    }

    if (Math.abs(p.saturation) > 0.001) {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const satScale = Math.max(0, 1 + p.saturation * 0.85);
      r = clamp01(luma + (r - luma) * satScale);
      g = clamp01(luma + (g - luma) * satScale);
      b = clamp01(luma + (b - luma) * satScale);
    }

    data[i] = Math.round(clamp01(r) * 255);
    data[i + 1] = Math.round(clamp01(g) * 255);
    data[i + 2] = Math.round(clamp01(b) * 255);
  }

  return imageData;
}

/**
 * Reusable WebGL Renderer bound to a canvas element.
 */
export class WebGLColorRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.uniforms = {};
    this.maxTextureSize = 2048;
    this.ready = false;
    this._init();
  }

  _compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  _init() {
    const opts = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    };
    const gl =
      this.canvas.getContext('webgl2', opts) ||
      this.canvas.getContext('webgl', opts) ||
      this.canvas.getContext('experimental-webgl', opts);

    if (!gl) return;
    this.gl = gl;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;

    const vs = this._compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = this._compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(program));
      return;
    }
    this.program = program;
    gl.useProgram(program);

    // Full-screen quad
    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const texBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0]),
      gl.STATIC_DRAW
    );
    const texLoc = gl.getAttribLocation(program, 'a_texCoord');
    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

    // Create image texture
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.texture = texture;

    const uniformNames = [
      'u_image', 'u_temp', 'u_tint', 'u_exposure', 'u_contrast',
      'u_highlights', 'u_shadows', 'u_whites', 'u_dehaze',
      'u_saturation', 'u_vibrance',
      'u_supBlue', 'u_supRed', 'u_supPurple', 'u_supGreen',
      'u_supYellow', 'u_supCyan', 'u_supPink',
    ];
    for (const name of uniformNames) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }

    this.ready = true;
  }

  uploadSource(source, width, height) {
    if (!this.ready) return false;
    const gl = this.gl;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return true;
  }

  render(params) {
    if (!this.ready) return false;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.uniforms.u_image, 0);

    gl.uniform1f(this.uniforms.u_temp, params.temperature);
    gl.uniform1f(this.uniforms.u_tint, params.tint);
    gl.uniform1f(this.uniforms.u_exposure, params.exposure);
    gl.uniform1f(this.uniforms.u_contrast, params.contrast);
    gl.uniform1f(this.uniforms.u_highlights, params.highlights);
    gl.uniform1f(this.uniforms.u_shadows, params.shadows);
    gl.uniform1f(this.uniforms.u_whites, params.whites);
    gl.uniform1f(this.uniforms.u_dehaze, params.dehaze);
    gl.uniform1f(this.uniforms.u_saturation, params.saturation);
    gl.uniform1f(this.uniforms.u_vibrance, params.vibrance);

    gl.uniform1f(this.uniforms.u_supBlue, params.suppressBlue);
    gl.uniform1f(this.uniforms.u_supRed, params.suppressRed);
    gl.uniform1f(this.uniforms.u_supPurple, params.suppressPurple);
    gl.uniform1f(this.uniforms.u_supGreen, params.suppressGreen);
    gl.uniform1f(this.uniforms.u_supYellow, params.suppressYellow);
    gl.uniform1f(this.uniforms.u_supCyan, params.suppressCyan);
    gl.uniform1f(this.uniforms.u_supPink, params.suppressPink);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return true;
  }

  destroy() {
    if (!this.gl) return;
    const ext = this.gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    this.gl = null;
    this.ready = false;
  }
}

/**
 * Decodes an image File/Blob at 100% original resolution with EXIF orientation applied.
 */
export async function decodeFullImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'default',
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => {},
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Creates a fast preview proxy canvas (max edge capped for smooth 60fps preview)
 * while NEVER modifying the original file used for full-resolution export.
 */
export function buildPreviewCanvas(source, srcWidth, srcHeight, maxEdge = 1600) {
  const longest = Math.max(srcWidth, srcHeight);
  const scale = longest > maxEdge ? maxEdge / longest : 1;
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(srcHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return canvas;
}

/**
 * Smart Concert Stage-Light Auto-Analyzer
 * Samples illuminated midtones (ignoring pitch-black concert backgrounds and clipped lamps)
 * to estimate dominant color cast and return compensating slider values.
 */
export function analyzeColorCast(source, srcWidth, srcHeight) {
  const sampleMax = 160;
  const scale = Math.min(1, sampleMax / Math.max(srcWidth, srcHeight));
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(srcHeight * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  let sumR = 0, sumG = 0, sumB = 0, totalWeight = 0;
  let eBlue = 0, eRed = 0, ePurple = 0, eGreen = 0, eYellow = 0, eCyan = 0, ePink = 0;
  let satWeightSum = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    // Focus on illuminated subject midtones (exclude dark venue shadows & clipped LED bulbs)
    if (luma < 0.09 || luma > 0.93) continue;

    // Weight midtones near typical face/subject exposure highest
    const midWeight = 1 - Math.abs(luma - 0.48) * 1.4;
    const weight = Math.max(0.15, midWeight);

    sumR += r * weight;
    sumG += g * weight;
    sumB += b * weight;
    totalWeight += weight;

    const [hue, sat] = cpuRgbToHsl(r, g, b);
    if (sat > 0.14) {
      const hDeg = hue * 360;
      const sw = sat * weight;
      satWeightSum += sw;
      eBlue += cpuHueWeight(hDeg, 224, 48) * sw;
      eRed += cpuHueWeight(hDeg, 2, 36) * sw;
      ePurple += cpuHueWeight(hDeg, 278, 42) * sw;
      eGreen += cpuHueWeight(hDeg, 122, 46) * sw;
      eYellow += cpuHueWeight(hDeg, 50, 34) * sw;
      eCyan += cpuHueWeight(hDeg, 184, 40) * sw;
      ePink += cpuHueWeight(hDeg, 322, 38) * sw;
    }
  }

  if (totalWeight < 1e-3) {
    return {
      values: { exposure: 8, shadows: 14, dehaze: 8 },
      summary: '畫面整體偏暗，已輕微提亮暗部與清透度',
    };
  }

  const avgR = sumR / totalWeight;
  const avgG = sumG / totalWeight;
  const avgB = sumB / totalWeight;
  const gray = (avgR + avgG + avgB) / 3;

  // Step 1: Estimate reverse temperature (blue vs yellow) cleanly via log2(B/R)
  const clampRange = (v, min, max) => Math.round(Math.max(min, Math.min(max, v)));
  const logBR = Math.log2(Math.max(avgB, 0.04) / Math.max(avgR, 0.04));
  const temperature = clampRange(logBR * 44, -62, 62);

  // Step 2: Estimate green vs magenta tint AFTER temperature compensation
  // so strong blue lighting doesn't falsely trigger negative (green-adding) tint!
  const tNorm = temperature / 100;
  const compR = avgR * Math.pow(2, tNorm * 0.65);
  const compB = avgB * Math.pow(2, -tNorm * 0.72);
  const compRB = Math.sqrt(Math.max(compR * compB, 1e-4));
  const logGvsRB = Math.log2(Math.max(avgG, 0.04) / compRB);
  // Positive logGvsRB means image is too green -> need positive tint (magenta);
  // Negative logGvsRB means image is too purple/magenta -> need negative tint (green).
  const tint = clampRange(logGvsRB * 56, -54, 54);

  const norm = Math.max(totalWeight * 0.28, 1e-4);
  const bandScores = [
    { key: 'suppressBlue', label: '藍光', score: eBlue / norm },
    { key: 'suppressRed', label: '紅光', score: eRed / norm },
    { key: 'suppressPurple', label: '紫光', score: ePurple / norm },
    { key: 'suppressGreen', label: '綠光', score: eGreen / norm },
    { key: 'suppressYellow', label: '黃光', score: eYellow / norm },
    { key: 'suppressCyan', label: '青光', score: eCyan / norm },
    { key: 'suppressPink', label: '粉/洋紅光', score: ePink / norm },
  ].sort((a, b) => b.score - a.score);

  const values = {
    temperature,
    tint,
    exposure: clampRange((0.44 - gray) * 45, -14, 20),
    contrast: 8,
    highlights: -10,
    shadows: gray < 0.38 ? 14 : 6,
    whites: 6,
    dehaze: satWeightSum / totalWeight > 0.25 ? 14 : 8,
    saturation: -4,
    vibrance: 8,
    suppressBlue: 0,
    suppressRed: 0,
    suppressPurple: 0,
    suppressGreen: 0,
    suppressYellow: 0,
    suppressCyan: 0,
    suppressPink: 0,
  };

  const detected = [];
  for (const band of bandScores.slice(0, 2)) {
    if (band.score > 0.22) {
      values[band.key] = clampRange(band.score * 75, 16, 78);
      detected.push(band.label);
    }
  }

  let summary;
  if (detected.length > 0) {
    summary = `偵測到偏「${detected.join(' + ')}」舞台光，已自動反向補償`;
  } else if (Math.abs(temperature) >= 10 || Math.abs(tint) >= 10) {
    const dir = temperature > 8 ? '偏冷' : temperature < -8 ? '偏暖' : '輕微偏色';
    summary = `偵測到畫面${dir}，已自動平衡白平衡與明暗`;
  } else {
    summary = '畫面色偏輕微，已做自然明暗與清透最佳化';
  }

  return { values, summary };
}

/**
 * Exports a photo at 100% ORIGINAL FULL RESOLUTION without any downscaling.
 * Uses tiled GPU WebGL rendering (max 2048×2048 per tile) so even 48MP–60MP photos
 * never hit mobile Safari/Android WebGL texture size caps or OOM!
 */
export async function exportFullResolution(photoItem, params, format = 'jpeg', onProgress = null) {
  const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';

  // Fast path: if completely unedited and format matches original, return original bytes bit-for-bit!
  if (
    isIdentityParams(params) &&
    ((format === 'png' && photoItem.file.type === 'image/png') ||
      (format === 'jpeg' && (photoItem.file.type === 'image/jpeg' || photoItem.file.type === 'image/jpg')))
  ) {
    if (onProgress) onProgress(1);
    return {
      blob: photoItem.file,
      width: photoItem.width,
      height: photoItem.height,
      mimeType: photoItem.file.type,
      preservedExif: Boolean(photoItem.exifSegments),
      bitIdentical: true,
    };
  }

  const decoded = await decodeFullImage(photoItem.file);
  try {
    const { source, width, height } = decoded;

    // Destination full-resolution canvas
    const outCanvas = document.createElement('canvas');
    outCanvas.width = width;
    outCanvas.height = height;
    const outCtx = outCanvas.getContext('2d', { alpha: format === 'png' });

    // Tiled GPU WebGL processing (safe 2048×2048 tiles = works on every phone GPU & 60MP images)
    const TILE_SIZE = 2048;
    const tileSrcCanvas = document.createElement('canvas');
    const tileSrcCtx = tileSrcCanvas.getContext('2d', { willReadFrequently: true });
    const tileGlCanvas = document.createElement('canvas');
    const tileRenderer = new WebGLColorRenderer(tileGlCanvas);

    const cols = Math.ceil(width / TILE_SIZE);
    const rows = Math.ceil(height / TILE_SIZE);
    const totalTiles = cols * rows;
    let doneTiles = 0;

    try {
      for (let row = 0; row < rows; row++) {
        const sy = row * TILE_SIZE;
        const sh = Math.min(TILE_SIZE, height - sy);

        for (let col = 0; col < cols; col++) {
          const sx = col * TILE_SIZE;
          const sw = Math.min(TILE_SIZE, width - sx);

          if (tileSrcCanvas.width !== sw || tileSrcCanvas.height !== sh) {
            tileSrcCanvas.width = sw;
            tileSrcCanvas.height = sh;
          }
          tileSrcCtx.clearRect(0, 0, sw, sh);
          tileSrcCtx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

          if (tileRenderer.ready) {
            tileRenderer.uploadSource(tileSrcCanvas, sw, sh);
            tileRenderer.render(params);
            outCtx.drawImage(tileGlCanvas, 0, 0, sw, sh, sx, sy, sw, sh);
          } else {
            const imgData = tileSrcCtx.getImageData(0, 0, sw, sh);
            processImageDataCPU(imgData, params);
            outCtx.putImageData(imgData, sx, sy);
          }

          doneTiles++;
          if (onProgress) onProgress(doneTiles / (totalTiles + 1));

          // Yield a micro-slice on multi-tile exports so mobile UI stays responsive
          if (totalTiles > 1) {
            await new Promise((r) => setTimeout(r, 0));
          }
        }
      }
    } finally {
      tileRenderer.destroy();
      tileSrcCanvas.width = 0;
      tileSrcCanvas.height = 0;
      tileGlCanvas.width = 0;
      tileGlCanvas.height = 0;
    }

    let blob = await new Promise((resolve, reject) => {
      outCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('瀏覽器無法編碼此尺寸的圖片，請嘗試改用 JPG 98% 格式'))),
        mimeType,
        format === 'jpeg' ? 0.98 : undefined
      );
    });

    // Release large full-res backing store promptly (crucial on iOS Safari!)
    outCanvas.width = 0;
    outCanvas.height = 0;

    let preservedExif = false;
    if (format === 'jpeg' && photoItem.exifSegments) {
      blob = await injectJpegMetadata(blob, photoItem.exifSegments);
      preservedExif = true;
    }

    if (onProgress) onProgress(1);

    return {
      blob,
      width,
      height,
      mimeType,
      preservedExif,
      bitIdentical: false,
    };
  } finally {
    decoded.close();
  }
}
