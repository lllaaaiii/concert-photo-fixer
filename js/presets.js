/**
 * Concert Stage Lighting Presets & Parameter Schema
 * All adjustments are non-destructive and combined linearly with master preset strength.
 */

export const DEFAULT_SLIDERS = Object.freeze({
  temperature: 0,    // -100 (冷/藍) to +100 (暖/黃)
  tint: 0,           // -100 (綠) to +100 (洋紅)
  exposure: 0,       // -100 to +100
  contrast: 0,       // -100 to +100
  highlights: 0,     // -100 to +100
  shadows: 0,        // -100 to +100
  whites: 0,         // -100 to +100 (面光提亮)
  dehaze: 0,         // -100 to +100 (去霧清透)
  saturation: 0,     // -100 to +100
  vibrance: 0,       // -100 to +100
  // Targeted stage-light cast suppression (0 to 100)
  suppressBlue: 0,
  suppressRed: 0,
  suppressPurple: 0,
  suppressGreen: 0,
  suppressYellow: 0,
  suppressCyan: 0,
  suppressPink: 0,
});

export const SLIDER_KEYS = Object.keys(DEFAULT_SLIDERS);

export const PRESETS = [
  {
    id: 'remove-blue',
    name: '去藍光',
    dotColor: '#3B82F6',
    description: '往黃裡補，壓藍色，臉從發青變回正常',
    kind: 'cast',
    values: {
      temperature: 48,
      tint: 8,
      exposure: 6,
      contrast: 8,
      highlights: -10,
      shadows: 12,
      whites: 6,
      dehaze: 12,
      saturation: -4,
      vibrance: 10,
      suppressBlue: 78,
      suppressCyan: 24,
    },
  },
  {
    id: 'remove-red',
    name: '去紅光',
    dotColor: '#EF4444',
    description: '往冷裡拉，壓紅色，救回被紅光糊住的臉',
    kind: 'cast',
    values: {
      temperature: -42,
      tint: -24,
      exposure: 4,
      contrast: 12,
      highlights: -26,
      shadows: 14,
      whites: 8,
      dehaze: 10,
      saturation: -12,
      vibrance: 8,
      suppressRed: 84,
      suppressPink: 22,
    },
  },
  {
    id: 'remove-purple',
    name: '去紫光',
    dotColor: '#9333EA',
    description: '補綠抵洋紅，單獨壓紫色，紫霧散開',
    kind: 'cast',
    values: {
      temperature: 14,
      tint: -46,
      exposure: 6,
      contrast: 10,
      highlights: -12,
      shadows: 10,
      whites: 8,
      dehaze: 22,
      saturation: -6,
      vibrance: 8,
      suppressPurple: 86,
      suppressPink: 34,
      suppressBlue: 18,
    },
  },
  {
    id: 'remove-green',
    name: '去綠光',
    dotColor: '#22C55E',
    description: '補洋紅抵綠，壓綠色，臉不再發綠發灰',
    kind: 'cast',
    values: {
      temperature: 16,
      tint: 50,
      exposure: 6,
      contrast: 8,
      highlights: -8,
      shadows: 10,
      whites: 8,
      dehaze: 12,
      saturation: -4,
      vibrance: 12,
      suppressGreen: 84,
      suppressCyan: 20,
    },
  },
  {
    id: 'remove-yellow',
    name: '去黃光',
    dotColor: '#EAB308',
    description: '暖黃燈往藍裡補，壓黃色，救回蠟黃的臉',
    kind: 'cast',
    values: {
      temperature: -46,
      tint: 10,
      exposure: 4,
      contrast: 8,
      highlights: -14,
      shadows: 8,
      whites: 10,
      dehaze: 8,
      saturation: -6,
      vibrance: 6,
      suppressYellow: 78,
    },
  },
  {
    id: 'remove-cyan',
    name: '去青光',
    dotColor: '#06B6D4',
    description: '補紅抵青，壓青色，臉從發青發冷變暖回來',
    kind: 'cast',
    values: {
      temperature: 38,
      tint: 34,
      exposure: 6,
      contrast: 8,
      highlights: -10,
      shadows: 12,
      whites: 6,
      dehaze: 12,
      saturation: -4,
      vibrance: 10,
      suppressCyan: 84,
      suppressBlue: 26,
      suppressGreen: 16,
    },
  },
  {
    id: 'remove-pink',
    name: '去粉/洋紅光',
    dotColor: '#EC4899',
    description: '補綠抵洋紅並往冷拉，壓粉色，粉霧散開',
    kind: 'cast',
    values: {
      temperature: -18,
      tint: -50,
      exposure: 5,
      contrast: 10,
      highlights: -14,
      shadows: 10,
      whites: 8,
      dehaze: 22,
      saturation: -8,
      vibrance: 6,
      suppressPink: 86,
      suppressPurple: 32,
      suppressRed: 20,
    },
  },
  {
    id: 'cool-white',
    name: '冷白面光',
    dotColor: '#DCE8F5',
    dotBorder: '#B6CBE0',
    description: '偏色救回後用：提亮面光，膚色白皙偏冷',
    kind: 'finish', // Can be used standalone OR stacked on top of any cast preset
    values: {
      temperature: -14,
      tint: 4,
      exposure: 12,
      contrast: 6,
      highlights: -10,
      shadows: 16,
      whites: 32,
      dehaze: 6,
      saturation: -10,
      vibrance: 6,
      suppressYellow: 18,
    },
  },
  {
    id: 'auto',
    name: '自動校正',
    dotColor: '#F59E0B',
    description: '分析畫面平均色，估計偏色並反向補償',
    kind: 'auto',
    values: {},
  },
];

export const PRESET_MAP = Object.fromEntries(PRESETS.map((p) => [p.id, p]));

export const SLIDER_GROUPS = [
  {
    id: 'color',
    title: '白平衡與色彩',
    collapsed: false,
    sliders: [
      { key: 'temperature', label: '色溫', min: -100, max: 100, leftHint: '冷藍', rightHint: '暖黃' },
      { key: 'tint', label: '色調', min: -100, max: 100, leftHint: '偏綠', rightHint: '洋紅' },
      { key: 'saturation', label: '飽和度', min: -100, max: 100 },
      { key: 'vibrance', label: '自然飽和度', min: -100, max: 100 },
    ],
  },
  {
    id: 'light',
    title: '明暗與面光',
    collapsed: false,
    sliders: [
      { key: 'exposure', label: '曝光', min: -100, max: 100 },
      { key: 'whites', label: '面光提亮', min: -100, max: 100 },
      { key: 'contrast', label: '對比度', min: -100, max: 100 },
      { key: 'highlights', label: '高光救回', min: -100, max: 100 },
      { key: 'shadows', label: '陰影提亮', min: -100, max: 100 },
      { key: 'dehaze', label: '去霧清透', min: -100, max: 100 },
    ],
  },
  {
    id: 'stage',
    title: '分色燈光壓制（進階混燈微調）',
    collapsed: true,
    sliders: [
      { key: 'suppressBlue', label: '壓藍光', min: 0, max: 100, dot: '#3B82F6' },
      { key: 'suppressRed', label: '壓紅光', min: 0, max: 100, dot: '#EF4444' },
      { key: 'suppressPurple', label: '壓紫光', min: 0, max: 100, dot: '#9333EA' },
      { key: 'suppressGreen', label: '壓綠光', min: 0, max: 100, dot: '#22C55E' },
      { key: 'suppressYellow', label: '壓黃光', min: 0, max: 100, dot: '#EAB308' },
      { key: 'suppressCyan', label: '壓青光', min: 0, max: 100, dot: '#06B6D4' },
      { key: 'suppressPink', label: '壓粉/洋紅', min: 0, max: 100, dot: '#EC4899' },
    ],
  },
];

export function createInitialPhotoSettings() {
  return {
    presetId: null,         // Active cast/auto preset ID or null
    coolWhite: false,       // Stackable 'cool-white' finish toggle
    presetStrength: 100,    // 0 to 150 (%)
    autoValues: null,       // Computed values when presetId === 'auto'
    autoSummary: '',        // Human-readable cast diagnosis from auto-correct
    sliders: { ...DEFAULT_SLIDERS },
  };
}

/**
 * Computes final effective parameters in normalized [-1, 1] / [0, 1] shader units
 * from a photo's preset + coolWhite + presetStrength + manual fine-tune sliders.
 */
export function computeEffectiveParams(settings) {
  const scale = (settings.presetStrength ?? 100) / 100;
  const effective = { ...DEFAULT_SLIDERS };

  // 1. Base cast preset (or computed auto preset)
  let baseValues = null;
  if (settings.presetId === 'auto' && settings.autoValues) {
    baseValues = settings.autoValues;
  } else if (settings.presetId && PRESET_MAP[settings.presetId]) {
    baseValues = PRESET_MAP[settings.presetId].values;
  }

  if (baseValues) {
    for (const key of SLIDER_KEYS) {
      if (baseValues[key]) {
        effective[key] += baseValues[key] * scale;
      }
    }
  }

  // 2. Stackable Cool White Face Light boost
  if (settings.coolWhite) {
    const cwValues = PRESET_MAP['cool-white'].values;
    for (const key of SLIDER_KEYS) {
      if (cwValues[key]) {
        effective[key] += cwValues[key] * scale;
      }
    }
  }

  // 3. Manual fine-tuning sliders (always additive so users can adjust freely)
  for (const key of SLIDER_KEYS) {
    effective[key] += settings.sliders[key] || 0;
  }

  // 4. Clamp safely & convert from [-100..100] to normalized [-1..1] / [0..1.5]
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  return {
    temperature: clamp(effective.temperature, -150, 150) / 100,
    tint: clamp(effective.tint, -150, 150) / 100,
    exposure: clamp(effective.exposure, -150, 150) / 100,
    contrast: clamp(effective.contrast, -120, 120) / 100,
    highlights: clamp(effective.highlights, -120, 120) / 100,
    shadows: clamp(effective.shadows, -120, 120) / 100,
    whites: clamp(effective.whites, -120, 120) / 100,
    dehaze: clamp(effective.dehaze, -100, 120) / 100,
    saturation: clamp(effective.saturation, -100, 120) / 100,
    vibrance: clamp(effective.vibrance, -100, 120) / 100,
    suppressBlue: clamp(effective.suppressBlue, 0, 140) / 100,
    suppressRed: clamp(effective.suppressRed, 0, 140) / 100,
    suppressPurple: clamp(effective.suppressPurple, 0, 140) / 100,
    suppressGreen: clamp(effective.suppressGreen, 0, 140) / 100,
    suppressYellow: clamp(effective.suppressYellow, 0, 140) / 100,
    suppressCyan: clamp(effective.suppressCyan, 0, 140) / 100,
    suppressPink: clamp(effective.suppressPink, 0, 140) / 100,
  };
}

export function isIdentityParams(params) {
  for (const key of SLIDER_KEYS) {
    if (Math.abs(params[key]) > 0.0001) return false;
  }
  return true;
}
