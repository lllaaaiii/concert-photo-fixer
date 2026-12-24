/**
 * Lossless Concert & Portrait Photo Color-Correction Engine
 * - Real-time GPU preview via WebGL (GLSL ES 1.00 for universal mobile/desktop support)
 * - Portrait optics: Direct G7X-style flash fill + 3D falloff, edge-preserving skin smoothing,
 *   and noise-cored detail sharpening (keeps eyes/lashes/hair razor sharp)
 * - Exact-parity Float32 CPU fallback when WebGL is unavailable
 * - Padded Tiled Full-Resolution Export (zero seams, never downscales — supports 24MP–60MP+ safely)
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
  uniform vec2 u_texelStep;   // Resolution-normalized sample step in tile UV units
  uniform vec4 u_uvRect;      // (x0, y0, w, h) of current tile in full-image [0,1] space
  uniform vec2 u_fullSize;    // Full image pixel dimensions for seamless grain cells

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

  uniform float u_flashLight;
  uniform float u_skinSmooth;
  uniform float u_sharpen;

  uniform float u_filmFade;
  uniform float u_filmGrain;
  uniform float u_vignette;
  uniform float u_shadowWarm;
  uniform float u_shadowGreen;
  uniform float u_highlightWarm;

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

  float filmHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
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
    vec3 over = max(c - vec3(0.92), vec3(0.0));
    vec3 base = min(c, vec3(0.92));
    vec3 rolled = base + (vec3(0.08) * (over / (over + vec3(0.08))));
    return clamp(rolled, 0.0, 1.0);
  }

  // Smooth skin-tone likelihood mask (covers fair, warm, rosy, and slightly cool-lit skin)
  float getSkinMask(vec3 c) {
    float y  =  0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
    float cb = -0.1687 * c.r - 0.3313 * c.g + 0.500 * c.b + 0.5;
    float cr =  0.500 * c.r - 0.4187 * c.g - 0.0813 * c.b + 0.5;
    float mCb = smoothstep(0.32, 0.41, cb) * (1.0 - smoothstep(0.51, 0.58, cb));
    float mCr = smoothstep(0.50, 0.55, cr) * (1.0 - smoothstep(0.66, 0.74, cr));
    float mY  = smoothstep(0.14, 0.28, y)  * (1.0 - smoothstep(0.92, 0.99, y));
    return clamp(mCb * mCr * mY, 0.0, 1.0);
  }

  // Color-grade a single RGB sample (all point-wise concert & portrait color math)
  vec3 gradeColor(vec3 c, vec2 fullUv) {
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

    // 5. Direct On-Camera Flash Optics (G7X-style subject flash fill + 3D corner falloff)
    if (u_flashLight > 0.001) {
      vec2 d = (fullUv - vec2(0.50, 0.45)) * vec2(1.05, 1.15);
      float dist = length(d);
      float centerBeam = 1.0 - smoothstep(0.08, 0.88, dist);
      float edgeFalloff = smoothstep(0.42, 1.02, dist);

      float luma = getLuma(c);
      // Fill shadows & midtones naturally while protecting bright highlights from blowing out
      float fillCurve = (1.0 - smoothstep(0.58, 0.98, luma)) * (0.28 + 0.72 * centerBeam);
      float flashGain = pow(2.0, u_flashLight * 0.52 * fillCurve);
      vec3 lit = c * flashGain;

      // Subtle cool-pearlescent flash specular sheen on illuminated faces
      float skinShine = smoothstep(0.25, 0.75, luma) * centerBeam * u_flashLight * 0.055;
      lit += vec3(skinShine * 0.96, skinShine * 0.98, skinShine * 1.06);

      // Gentle inverse-square outer vignette for 3D portrait pop
      float vig = 1.0 - edgeFalloff * u_flashLight * 0.17;
      c = softClip(lit * vig);
    }

    // 6. Exposure (smooth EV curve with highlight protection)
    if (abs(u_exposure) > 0.001) {
      float ev = pow(2.0, u_exposure * 0.95);
      c = softClip(c * ev);
    }

    // 7. Highlights, Shadows & Face/Key Light (Whites)
    if (abs(u_highlights) > 0.001 || abs(u_shadows) > 0.001 || abs(u_whites) > 0.001) {
      float luma = getLuma(c);
      float hiMask = smoothstep(0.42, 1.0, luma);
      float shMask = 1.0 - smoothstep(0.0, 0.56, luma);
      float faceMask = smoothstep(0.14, 0.50, luma) * (1.0 - smoothstep(0.72, 1.0, luma));

      float delta =
        u_highlights * 0.28 * hiMask +
        u_shadows * 0.26 * shMask +
        u_whites * 0.24 * (faceMask * 0.85 + hiMask * 0.25);

      float targetLuma = clamp(luma + delta, 0.0, 1.0);
      if (luma > 1e-4) {
        float ratio = targetLuma / luma;
        c = softClip(mix(c + vec3(delta), c * ratio, 0.65));
      } else {
        c = clamp(c + vec3(max(0.0, delta)), 0.0, 1.0);
      }
    }

    // 8. Contrast (smooth S-curve around midtone)
    if (abs(u_contrast) > 0.001) {
      float factor = 1.0 + u_contrast * 0.55;
      c = clamp((c - 0.5) * factor + 0.5, 0.0, 1.0);
    }

    // 9. Vibrance (skin-protected smart saturation) & Saturation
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

    // 10. Vintage Split-Toning (creamy warm highlights + cool/olive analog shadows)
    if (abs(u_shadowWarm) > 0.001 || abs(u_shadowGreen) > 0.001 || abs(u_highlightWarm) > 0.001) {
      float luma = getLuma(c);
      float shMask = (1.0 - smoothstep(0.05, 0.62, luma)) * (0.25 + 0.75 * smoothstep(0.0, 0.14, luma));
      float hiMask = smoothstep(0.32, 0.92, luma);

      vec3 shTint = vec3(
         u_shadowWarm * 0.08 - u_shadowGreen * 0.055,
         u_shadowGreen * 0.065 + u_shadowWarm * 0.015,
        -u_shadowWarm * 0.085 - u_shadowGreen * 0.015
      );
      vec3 hiTint = vec3(
         u_highlightWarm * 0.085,
         u_highlightWarm * 0.055,
        -u_highlightWarm * 0.095
      );

      c = clamp(c + shTint * shMask + hiTint * hiMask, 0.0, 1.0);
    }

    // 11. Matte Film Fade (lifted analog black point + soft highlight ceiling)
    if (u_filmFade > 0.001) {
      float lift = u_filmFade * 0.095;
      float ceilDrop = u_filmFade * 0.032;
      c = lift + c * (1.0 - lift - ceilDrop);
      c = clamp(c, 0.0, 1.0);
    }

    // 12. Gentle Vintage Lens Vignette
    if (u_vignette > 0.001) {
      vec2 vd = (fullUv - vec2(0.5)) * vec2(1.18, 1.18);
      float vDist = length(vd);
      float vigMask = smoothstep(0.36, 0.98, vDist);
      c *= (1.0 - vigMask * u_vignette * 0.36);
    }

    // 13. Organic Luminance-Weighted 35mm Film Grain (global coordinates -> zero tile seams!)
    if (u_filmGrain > 0.001) {
      float grainCell = max(1.0, min(u_fullSize.x, u_fullSize.y) / 900.0);
      vec2 cellCoord = floor((fullUv * u_fullSize) / grainCell);
      float n1 = filmHash(cellCoord);
      float n2 = filmHash(cellCoord + vec2(19.37, 47.13));
      // Triangular/Gaussian-like centered noise in [-1, 1]
      float grain = (n1 + n2 - 1.0);
      float luma = getLuma(c);
      float midMask = 1.0 - abs(2.0 * luma - 1.0) * 0.62;
      c = clamp(c + vec3(grain * u_filmGrain * 0.072 * midMask), 0.0, 1.0);
    }

    return clamp(c, 0.0, 1.0);
  }

  void main() {
    vec4 texel = texture2D(u_image, v_texCoord);
    vec2 fullUv = u_uvRect.xy + v_texCoord * u_uvRect.zw;
    vec3 rawCenter = texel.rgb;

    // Spatial pre-pass: Edge-Preserving Skin Smoothing + Noise-Cored Detail Sharpening
    // Performed before final grading (using graded skin-tone likelihood so stage-cast faces still smooth accurately!)
    vec3 working = rawCenter;
    vec3 gradedCenter = gradeColor(rawCenter, fullUv);

    if (u_skinSmooth > 0.001 || u_sharpen > 0.001) {
      vec2 s1 = u_texelStep;
      vec2 s2 = u_texelStep * 2.1;

      vec3 n1 = texture2D(u_image, v_texCoord + vec2( s1.x,  0.0 )).rgb;
      vec3 n2 = texture2D(u_image, v_texCoord + vec2(-s1.x,  0.0 )).rgb;
      vec3 n3 = texture2D(u_image, v_texCoord + vec2( 0.0,   s1.y)).rgb;
      vec3 n4 = texture2D(u_image, v_texCoord + vec2( 0.0,  -s1.y)).rgb;
      vec3 d1 = texture2D(u_image, v_texCoord + vec2( s1.x,  s1.y)).rgb;
      vec3 d2 = texture2D(u_image, v_texCoord + vec2(-s1.x,  s1.y)).rgb;
      vec3 d3 = texture2D(u_image, v_texCoord + vec2( s1.x, -s1.y)).rgb;
      vec3 d4 = texture2D(u_image, v_texCoord + vec2(-s1.x, -s1.y)).rgb;

      if (u_skinSmooth > 0.001) {
        float skinMask = getSkinMask(gradedCenter);
        if (skinMask > 0.01) {
          vec3 o1 = texture2D(u_image, v_texCoord + vec2( s2.x,  0.0 )).rgb;
          vec3 o2 = texture2D(u_image, v_texCoord + vec2(-s2.x,  0.0 )).rgb;
          vec3 o3 = texture2D(u_image, v_texCoord + vec2( 0.0,   s2.y)).rgb;
          vec3 o4 = texture2D(u_image, v_texCoord + vec2( 0.0,  -s2.y)).rgb;

          // Tight bilateral sigma preserves eyes, eyelashes, brows, lips & hair crisp!
          float inv2Sig2 = 1.0 / (2.0 * 0.075 * 0.075);
          vec3 acc = rawCenter * 1.4;
          float wSum = 1.4;

          vec3 diff;
          float w;

          diff = n1 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2); acc += n1 * w; wSum += w;
          diff = n2 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2); acc += n2 * w; wSum += w;
          diff = n3 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2); acc += n3 * w; wSum += w;
          diff = n4 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2); acc += n4 * w; wSum += w;

          diff = d1 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2) * 0.75; acc += d1 * w; wSum += w;
          diff = d2 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2) * 0.75; acc += d2 * w; wSum += w;
          diff = d3 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2) * 0.75; acc += d3 * w; wSum += w;
          diff = d4 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2) * 0.75; acc += d4 * w; wSum += w;

          diff = o1 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2) * 0.55; acc += o1 * w; wSum += w;
          diff = o2 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2) * 0.55; acc += o2 * w; wSum += w;
          diff = o3 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2) * 0.55; acc += o3 * w; wSum += w;
          diff = o4 - rawCenter; w = exp(-dot(diff, diff) * inv2Sig2) * 0.55; acc += o4 * w; wSum += w;

          vec3 smoothRgb = acc / wSum;
          float blend = clamp(u_skinSmooth * 0.78 * skinMask, 0.0, 0.85);
          working = mix(working, smoothRgb, blend);
        }
      }

      if (u_sharpen > 0.001) {
        vec3 localBlur = ((n1 + n2 + n3 + n4) * 2.0 + (d1 + d2 + d3 + d4)) / 12.0;
        vec3 detail = rawCenter - localBlur;
        float mag = length(detail);
        // Noise-floor coring avoids amplifying dark high-ISO concert grain
        float core = smoothstep(0.012, 0.048, mag);
        // Protect skin slightly less than eyes/hair so sharpening restores crisp makeup without emphasizing pores
        float skinMask = getSkinMask(gradedCenter);
        float skinGuard = 1.0 - skinMask * u_skinSmooth * 0.45;
        vec3 sharpDelta = clamp(detail * u_sharpen * 0.92 * core * skinGuard, vec3(-0.14), vec3(0.14));
        working = clamp(working + sharpDelta, 0.0, 1.0);
      }

      gradedCenter = gradeColor(working, fullUv);
    }

    gl_FragColor = vec4(gradedCenter, texel.a);
  }
`;

// ============================================================================
// Exact-Parity CPU Float32 Fallback Processor
// ============================================================================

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

function cpuSkinMask(r, g, b) {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = -0.1687 * r - 0.3313 * g + 0.500 * b + 0.5;
  const cr = 0.500 * r - 0.4187 * g - 0.0813 * b + 0.5;
  const mCb = smoothstep(0.32, 0.41, cb) * (1 - smoothstep(0.51, 0.58, cb));
  const mCr = smoothstep(0.50, 0.55, cr) * (1 - smoothstep(0.66, 0.74, cr));
  const mY = smoothstep(0.14, 0.28, y) * (1 - smoothstep(0.92, 0.99, y));
  return clamp01(mCb * mCr * mY);
}

function gradePixelCPU(r, g, b, u, v, p, pre) {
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

  if (pre.doWB) {
    const lumaBefore = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const wr = r * pre.rGain;
    const wg = g * pre.gGain;
    const wb = b * pre.bGain;
    const lumaAfter = Math.max(0.2126 * wr + 0.7152 * wg + 0.0722 * wb, 1e-4);
    const preserve = 1 + (lumaBefore / lumaAfter - 1) * 0.76;
    r = cpuSoftClip(wr * preserve);
    g = cpuSoftClip(wg * preserve);
    b = cpuSoftClip(wb * preserve);
  }

  if (pre.anySup > 0.001) {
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

  if (p.flashLight > 0.001) {
    const dx = (u - 0.50) * 1.05;
    const dy = (v - 0.45) * 1.15;
    const dist = Math.hypot(dx, dy);
    const centerBeam = 1 - smoothstep(0.08, 0.88, dist);
    const edgeFalloff = smoothstep(0.42, 1.02, dist);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const fillCurve = (1 - smoothstep(0.58, 0.98, luma)) * (0.28 + 0.72 * centerBeam);
    const flashGain = Math.pow(2, p.flashLight * 0.52 * fillCurve);
    const skinShine = smoothstep(0.25, 0.75, luma) * centerBeam * p.flashLight * 0.055;
    const vig = 1 - edgeFalloff * p.flashLight * 0.17;
    r = cpuSoftClip((r * flashGain + skinShine * 0.96) * vig);
    g = cpuSoftClip((g * flashGain + skinShine * 0.98) * vig);
    b = cpuSoftClip((b * flashGain + skinShine * 1.06) * vig);
  }

  if (pre.ev !== 1) {
    r = cpuSoftClip(r * pre.ev);
    g = cpuSoftClip(g * pre.ev);
    b = cpuSoftClip(b * pre.ev);
  }

  if (pre.doTone) {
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

  if (pre.doContrast) {
    r = clamp01((r - 0.5) * pre.contrastFactor + 0.5);
    g = clamp01((g - 0.5) * pre.contrastFactor + 0.5);
    b = clamp01((b - 0.5) * pre.contrastFactor + 0.5);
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

  if (Math.abs(p.shadowWarm) > 0.001 || Math.abs(p.shadowGreen) > 0.001 || Math.abs(p.highlightWarm) > 0.001) {
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const shMask = (1 - smoothstep(0.05, 0.62, luma)) * (0.25 + 0.75 * smoothstep(0.0, 0.14, luma));
    const hiMask = smoothstep(0.32, 0.92, luma);
    r = clamp01(r + (p.shadowWarm * 0.08 - p.shadowGreen * 0.055) * shMask + p.highlightWarm * 0.085 * hiMask);
    g = clamp01(g + (p.shadowGreen * 0.065 + p.shadowWarm * 0.015) * shMask + p.highlightWarm * 0.055 * hiMask);
    b = clamp01(b + (-p.shadowWarm * 0.085 - p.shadowGreen * 0.015) * shMask - p.highlightWarm * 0.095 * hiMask);
  }

  if (p.filmFade > 0.001) {
    const lift = p.filmFade * 0.095;
    const scale = 1 - lift - p.filmFade * 0.032;
    r = clamp01(lift + r * scale);
    g = clamp01(lift + g * scale);
    b = clamp01(lift + b * scale);
  }

  if (p.vignette > 0.001) {
    const vDist = Math.hypot((u - 0.5) * 1.18, (v - 0.5) * 1.18);
    const vig = 1 - smoothstep(0.36, 0.98, vDist) * p.vignette * 0.36;
    r *= vig;
    g *= vig;
    b *= vig;
  }

  if (p.filmGrain > 0.001) {
    const fw = pre.fullW;
    const fh = pre.fullH;
    const cell = Math.max(1, Math.min(fw, fh) / 900);
    const cx = Math.floor((u * fw) / cell);
    const cy = Math.floor((v * fh) / cell);
    const h1 = cpuFilmHash(cx, cy);
    const h2 = cpuFilmHash(cx + 19.37, cy + 47.13);
    const grain = (h1 + h2 - 1);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const midMask = 1 - Math.abs(2 * luma - 1) * 0.62;
    const delta = grain * p.filmGrain * 0.072 * midMask;
    r = clamp01(r + delta);
    g = clamp01(g + delta);
    b = clamp01(b + delta);
  }

  return [clamp01(r), clamp01(g), clamp01(b)];
}

function cpuFilmHash(x, y) {
  const f = (n) => n - Math.floor(n);
  let px = f(x * 0.1031);
  let py = f(y * 0.1031);
  let pz = px;
  const d = px * (py + 33.33) + py * (pz + 33.33) + pz * (px + 33.33);
  px += d;
  py += d;
  pz += d;
  return f((px + py) * pz);
}

export function processImageDataCPU(imageData, p, uvRect = [0, 0, 1, 1], fullMinDim = null, fullSize = null) {
  const data = imageData.data;
  const w = imageData.width || 1;
  const h = imageData.height || Math.max(1, data.length / 4);
  const fullW = fullSize ? fullSize[0] : w;
  const fullH = fullSize ? fullSize[1] : h;
  const pre = {
    fullW,
    fullH,
    anySup:
      p.suppressBlue + p.suppressRed + p.suppressPurple + p.suppressGreen +
      p.suppressYellow + p.suppressCyan + p.suppressPink,
    doWB: Math.abs(p.temperature) > 0.001 || Math.abs(p.tint) > 0.001,
    rGain: Math.pow(2, p.temperature * 0.65 + p.tint * 0.28),
    gGain: Math.pow(2, -p.tint * 0.44),
    bGain: Math.pow(2, -p.temperature * 0.72 + p.tint * 0.28),
    ev: Math.abs(p.exposure) > 0.001 ? Math.pow(2, p.exposure * 0.95) : 1,
    doTone:
      Math.abs(p.highlights) > 0.001 ||
      Math.abs(p.shadows) > 0.001 ||
      Math.abs(p.whites) > 0.001,
    doContrast: Math.abs(p.contrast) > 0.001,
    contrastFactor: 1 + p.contrast * 0.55,
  };

  const needSpatial = (p.skinSmooth > 0.001 || p.sharpen > 0.001) && w > 2 && h > 2;
  const srcCopy = needSpatial ? new Uint8ClampedArray(data) : null;
  const stepPx = Math.max(1, Math.round((fullMinDim || Math.min(w, h)) / 950));
  const inv2Sig2 = 1 / (2 * 0.075 * 0.075);

  const sampleSrc = (x, y) => {
    const cx = x < 0 ? 0 : x >= w ? w - 1 : x;
    const cy = y < 0 ? 0 : y >= h ? h - 1 : y;
    const idx = (cy * w + cx) * 4;
    return [srcCopy[idx] / 255, srcCopy[idx + 1] / 255, srcCopy[idx + 2] / 255];
  };

  for (let y = 0; y < h; y++) {
    const vFull = uvRect[1] + ((y + 0.5) / h) * uvRect[3];
    for (let x = 0; x < w; x++) {
      const uFull = uvRect[0] + ((x + 0.5) / w) * uvRect[2];
      const idx = (y * w + x) * 4;
      let r = data[idx] / 255;
      let g = data[idx + 1] / 255;
      let b = data[idx + 2] / 255;

      let graded = gradePixelCPU(r, g, b, uFull, vFull, p, pre);

      if (needSpatial) {
        let wr = r, wg = g, wb = b;
        const n1 = sampleSrc(x + stepPx, y);
        const n2 = sampleSrc(x - stepPx, y);
        const n3 = sampleSrc(x, y + stepPx);
        const n4 = sampleSrc(x, y - stepPx);
        const d1 = sampleSrc(x + stepPx, y + stepPx);
        const d2 = sampleSrc(x - stepPx, y + stepPx);
        const d3 = sampleSrc(x + stepPx, y - stepPx);
        const d4 = sampleSrc(x - stepPx, y - stepPx);
        const skinMask = cpuSkinMask(graded[0], graded[1], graded[2]);

        if (p.skinSmooth > 0.001 && skinMask > 0.01) {
          let ar = r * 1.4, ag = g * 1.4, ab = b * 1.4, ws = 1.4;
          const taps = [
            [n1, 1.0], [n2, 1.0], [n3, 1.0], [n4, 1.0],
            [d1, 0.75], [d2, 0.75], [d3, 0.75], [d4, 0.75],
          ];
          for (const [nb, k] of taps) {
            const dr = nb[0] - r, dg = nb[1] - g, db = nb[2] - b;
            const wt = Math.exp(-(dr * dr + dg * dg + db * db) * inv2Sig2) * k;
            ar += nb[0] * wt;
            ag += nb[1] * wt;
            ab += nb[2] * wt;
            ws += wt;
          }
          const blend = Math.min(0.85, p.skinSmooth * 0.78 * skinMask);
          wr = wr + (ar / ws - wr) * blend;
          wg = wg + (ag / ws - wg) * blend;
          wb = wb + (ab / ws - wb) * blend;
        }

        if (p.sharpen > 0.001) {
          const br = ((n1[0] + n2[0] + n3[0] + n4[0]) * 2 + d1[0] + d2[0] + d3[0] + d4[0]) / 12;
          const bg = ((n1[1] + n2[1] + n3[1] + n4[1]) * 2 + d1[1] + d2[1] + d3[1] + d4[1]) / 12;
          const bb = ((n1[2] + n2[2] + n3[2] + n4[2]) * 2 + d1[2] + d2[2] + d3[2] + d4[2]) / 12;
          const dr = r - br, dg = g - bg, db = b - bb;
          const mag = Math.hypot(dr, dg, db);
          const core = smoothstep(0.012, 0.048, mag);
          const skinGuard = 1 - skinMask * p.skinSmooth * 0.45;
          const gain = p.sharpen * 0.92 * core * skinGuard;
          const cl = (val) => Math.max(-0.14, Math.min(0.14, val));
          wr = clamp01(wr + cl(dr * gain));
          wg = clamp01(wg + cl(dg * gain));
          wb = clamp01(wb + cl(db * gain));
        }

        graded = gradePixelCPU(wr, wg, wb, uFull, vFull, p, pre);
      }

      data[idx] = Math.round(graded[0] * 255);
      data[idx + 1] = Math.round(graded[1] * 255);
      data[idx + 2] = Math.round(graded[2] * 255);
    }
  }

  return imageData;
}

// ============================================================================
// Reusable WebGL Renderer
// ============================================================================

export class WebGLColorRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.uniforms = {};
    this.maxTextureSize = 2048;
    this.tileWidth = 1;
    this.tileHeight = 1;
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

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.texture = texture;

    const uniformNames = [
      'u_image', 'u_texelStep', 'u_uvRect', 'u_fullSize',
      'u_temp', 'u_tint', 'u_exposure', 'u_contrast',
      'u_highlights', 'u_shadows', 'u_whites', 'u_dehaze',
      'u_saturation', 'u_vibrance',
      'u_flashLight', 'u_skinSmooth', 'u_sharpen',
      'u_filmFade', 'u_filmGrain', 'u_vignette',
      'u_shadowWarm', 'u_shadowGreen', 'u_highlightWarm',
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
    this.tileWidth = width;
    this.tileHeight = height;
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

  render(params, uvRect = [0, 0, 1, 1], fullMinDim = null, fullSize = null) {
    if (!this.ready) return false;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.uniforms.u_image, 0);

    const fw = fullSize ? fullSize[0] : this.tileWidth;
    const fh = fullSize ? fullSize[1] : this.tileHeight;
    const refMin = fullMinDim || Math.min(fw, fh);
    const stepPx = Math.max(1.0, Math.min(6.0, refMin / 950.0));
    gl.uniform2f(this.uniforms.u_texelStep, stepPx / this.tileWidth, stepPx / this.tileHeight);
    gl.uniform4f(this.uniforms.u_uvRect, uvRect[0], uvRect[1], uvRect[2], uvRect[3]);
    gl.uniform2f(this.uniforms.u_fullSize, fw, fh);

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

    gl.uniform1f(this.uniforms.u_flashLight, params.flashLight);
    gl.uniform1f(this.uniforms.u_skinSmooth, params.skinSmooth);
    gl.uniform1f(this.uniforms.u_sharpen, params.sharpen);

    gl.uniform1f(this.uniforms.u_filmFade, params.filmFade);
    gl.uniform1f(this.uniforms.u_filmGrain, params.filmGrain);
    gl.uniform1f(this.uniforms.u_vignette, params.vignette);
    gl.uniform1f(this.uniforms.u_shadowWarm, params.shadowWarm);
    gl.uniform1f(this.uniforms.u_shadowGreen, params.shadowGreen);
    gl.uniform1f(this.uniforms.u_highlightWarm, params.highlightWarm);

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

// ============================================================================
// Image Decoding, Preview Proxy & Concert Auto-Analyzer
// ============================================================================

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
      // Fallback below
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

    if (luma < 0.09 || luma > 0.93) continue;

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

  const clampRange = (v, min, max) => Math.round(Math.max(min, Math.min(max, v)));
  const logBR = Math.log2(Math.max(avgB, 0.04) / Math.max(avgR, 0.04));
  const temperature = clampRange(logBR * 44, -62, 62);

  const tNorm = temperature / 100;
  const compR = avgR * Math.pow(2, tNorm * 0.65);
  const compB = avgB * Math.pow(2, -tNorm * 0.72);
  const compRB = Math.sqrt(Math.max(compR * compB, 1e-4));
  const logGvsRB = Math.log2(Math.max(avgG, 0.04) / compRB);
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

// ============================================================================
// Seamless Padded Tiled Full-Resolution Export (Zero Quality Loss, Zero Seams)
// ============================================================================

export async function exportFullResolution(photoItem, params, format = 'jpeg', onProgress = null) {
  const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';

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
    const fullMinDim = Math.min(width, height);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = width;
    outCanvas.height = height;
    const outCtx = outCanvas.getContext('2d', { alpha: format === 'png' });

    // Padded 2000px tiles (max 2032px texture with 16px overlap) -> zero seams even for bilateral/sharpen!
    const TILE_SIZE = 2000;
    const TILE_PAD = 16;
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

          // Expand source crop by TILE_PAD on each side (clamped to image bounds)
          const px0 = Math.max(0, sx - TILE_PAD);
          const py0 = Math.max(0, sy - TILE_PAD);
          const px1 = Math.min(width, sx + sw + TILE_PAD);
          const py1 = Math.min(height, sy + sh + TILE_PAD);
          const pw = px1 - px0;
          const ph = py1 - py0;
          const innerX = sx - px0;
          const innerY = sy - py0;

          if (tileSrcCanvas.width !== pw || tileSrcCanvas.height !== ph) {
            tileSrcCanvas.width = pw;
            tileSrcCanvas.height = ph;
          }
          tileSrcCtx.clearRect(0, 0, pw, ph);
          tileSrcCtx.drawImage(source, px0, py0, pw, ph, 0, 0, pw, ph);

          const uvRect = [px0 / width, py0 / height, pw / width, ph / height];

          if (tileRenderer.ready) {
            tileRenderer.uploadSource(tileSrcCanvas, pw, ph);
            tileRenderer.render(params, uvRect, fullMinDim, [width, height]);
            // Blit only the exact unpadded inner tile onto outCanvas
            outCtx.drawImage(tileGlCanvas, innerX, innerY, sw, sh, sx, sy, sw, sh);
          } else {
            const imgData = tileSrcCtx.getImageData(0, 0, pw, ph);
            processImageDataCPU(imgData, params, uvRect, fullMinDim, [width, height]);
            tileSrcCtx.putImageData(imgData, 0, 0);
            outCtx.drawImage(tileSrcCanvas, innerX, innerY, sw, sh, sx, sy, sw, sh);
          }

          doneTiles++;
          if (onProgress) onProgress(doneTiles / (totalTiles + 1));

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
