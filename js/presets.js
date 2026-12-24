/**
 * Concert Stage Lighting Presets + Portrait Filters (including Flash G7x2)
 * All adjustments are non-destructive and combine cleanly with full-res export.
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
  // Portrait texture & flash optics (0 to 100)
  flashLight: 0,     // Direct camera flash center lift + subtle 3D depth vignette
  skinSmooth: 0,     // Edge-preserving skin-only blemish softening (keeps eyes/hair sharp)
  sharpen: 0,        // Crisp detail/makeup unsharp mask sharpening
  // Vintage film optics & split-toning
  filmFade: 0,       // 0 to 100: Lifted matte film black point (soft vintage toe)
  filmGrain: 0,      // 0 to 100: Organic luminance-weighted 35mm film grain
  vignette: 0,       // 0 to 100: Gentle vintage lens corner falloff
  shadowWarm: 0,     // -100 (cool teal/blue shadows) to +100 (warm amber shadows)
  shadowGreen: 0,    // -100 (magenta shadows) to +100 (olive/green film shadows)
  highlightWarm: 0,  // -100 (cool highlights) to +100 (creamy warm ivory highlights)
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
    kind: 'finish',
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

/**
 * Curated Portrait Filters (stackable on top of stage-light removal OR standalone!)
 * Values represent 100% strength; each filter has a recommended defaultStrength
 * (e.g. 閃光 G7×2 defaults to 20%, matching Lin Xiang's viral Meitu recipe!).
 */
export const PORTRAIT_FILTERS = [
  {
    id: 'flash-g7x2',
    name: '閃光 G7×2',
    badge: '林襄同款',
    accent: 'linear-gradient(135deg, #FFF5E4 0%, #FFE0C2 55%, #C9E7FF 100%)',
    defaultStrength: 20,
    description: '立體閃光補光＋保邊微柔膚＋細節銳化，暗光逆光秒變通透生圖（預設 20%）',
    // Calibrated so 20% = subtle viral daily glow, 40-65% = dramatic night/backlit rescue
    values: {
      temperature: -16,
      tint: 14,
      exposure: 48,
      contrast: 22,
      highlights: -26,
      shadows: 66,
      whites: 72,
      dehaze: 18,
      saturation: -10,
      vibrance: 24,
      suppressYellow: 34,
      flashLight: 96,
      skinSmooth: 68,
      sharpen: 54,
    },
  },
  {
    id: 'ccd-flash',
    name: 'CCD 冷白閃光',
    badge: '夜拍人氣',
    accent: 'linear-gradient(135deg, #E2F2FF 0%, #B8DCFA 55%, #8CBCE8 100%)',
    defaultStrength: 35,
    description: '復古數位機冷白直打閃光，去黃提亮、人物突出、背景帶氛圍壓暗',
    values: {
      temperature: -30,
      tint: 10,
      exposure: 28,
      contrast: 28,
      highlights: -18,
      shadows: 42,
      whites: 58,
      dehaze: 16,
      saturation: -16,
      vibrance: 18,
      suppressYellow: 48,
      flashLight: 100,
      skinSmooth: 46,
      sharpen: 44,
    },
  },
  {
    id: 'peach-glow',
    name: '蜜桃水光肌',
    badge: '韓系粉嫩',
    accent: 'linear-gradient(135deg, #FFE8EE 0%, #FFD0DC 55%, #FFE4CC 100%)',
    defaultStrength: 35,
    description: '白裡透粉的水光奶油肌感，柔和暗部陰影、自然好氣色不假面',
    values: {
      temperature: 10,
      tint: 26,
      exposure: 24,
      contrast: -4,
      highlights: -16,
      shadows: 46,
      whites: 48,
      dehaze: 6,
      saturation: -4,
      vibrance: 22,
      suppressYellow: 26,
      flashLight: 46,
      skinSmooth: 74,
      sharpen: 24,
    },
  },
  {
    id: 'clear-film',
    name: '清透日系膠片',
    badge: '透明感',
    accent: 'linear-gradient(135deg, #E5F6F4 0%, #D5EEF5 55%, #F2F0E4 100%)',
    defaultStrength: 40,
    description: '日雜微青清透膠片色調，高光柔順、膚色乾淨自然、耐看不失真',
    values: {
      temperature: -18,
      tint: -6,
      exposure: 18,
      contrast: -8,
      highlights: -24,
      shadows: 40,
      whites: 30,
      dehaze: -6,
      saturation: -14,
      vibrance: 16,
      suppressYellow: 28,
      flashLight: 22,
      skinSmooth: 34,
      sharpen: 18,
    },
  },
  {
    id: 'night-rescue',
    name: '暗光夜拍救星',
    badge: '黑臉必備',
    accent: 'linear-gradient(135deg, #FEF3C7 0%, #FDE68A 55%, #CBD5E1 100%)',
    defaultStrength: 45,
    description: '專救逆光大黑臉與超暗現場，強力拉亮臉部、壓高光不過曝並維持清晰',
    values: {
      temperature: -8,
      tint: 8,
      exposure: 64,
      contrast: 16,
      highlights: -44,
      shadows: 86,
      whites: 68,
      dehaze: 22,
      saturation: -6,
      vibrance: 22,
      suppressYellow: 22,
      flashLight: 82,
      skinSmooth: 44,
      sharpen: 46,
    },
  },
  {
    id: 'k-idol-hd',
    name: '韓系生圖質感',
    badge: '高清立體',
    accent: 'linear-gradient(135deg, #F1F5F9 0%, #E2E8F0 55%, #DBEAFE 100%)',
    defaultStrength: 35,
    description: '站姐直出精修感：乾淨白皙微冷膚色、立體光影、睫毛與妝容高清銳化',
    values: {
      temperature: -22,
      tint: 10,
      exposure: 20,
      contrast: 22,
      highlights: -20,
      shadows: 36,
      whites: 56,
      dehaze: 20,
      saturation: -12,
      vibrance: 20,
      suppressYellow: 40,
      flashLight: 58,
      skinSmooth: 52,
      sharpen: 68,
    },
  },
];

/**
 * Curated Vintage Film Filters (matching reference soft-matte warm-gray & warm-olive film looks)
 * Fully stackable with Stage Light removal & Portrait Filters, or usable standalone.
 */
export const VINTAGE_FILTERS = [
  {
    id: 'vintage-warm-fade',
    name: '復古暖灰',
    badge: '自然淡彩',
    accent: 'linear-gradient(135deg, #EAE6DF 0%, #CFC8BC 55%, #8D9499 100%)',
    defaultStrength: 85,
    description: '微暖奶油灰調、霧面柔黑暗部與細膩底片顆粒，降低數位刺眼飽和度（對應參考圖 1）',
    values: {
      temperature: 14,
      tint: 2,
      exposure: 2,
      contrast: -12,
      highlights: -18,
      shadows: 14,
      whites: -4,
      dehaze: -6,
      saturation: -24,
      vibrance: -8,
      suppressBlue: 24,
      filmFade: 38,
      filmGrain: 26,
      vignette: 18,
      shadowWarm: -8,
      shadowGreen: 10,
      highlightWarm: 26,
    },
  },
  {
    id: 'vintage-olive-film',
    name: '復古暖綠',
    badge: '富士懷舊',
    accent: 'linear-gradient(135deg, #ECE8D8 0%, #C6C5A8 55%, #6A7668 100%)',
    defaultStrength: 85,
    description: '奶油微暖高光＋經典橄欖青暗部、柔和霧面黑階與銀鹽顆粒（對應參考圖 2）',
    values: {
      temperature: 22,
      tint: -14,
      exposure: 0,
      contrast: -8,
      highlights: -20,
      shadows: 10,
      whites: -4,
      dehaze: -4,
      saturation: -28,
      vibrance: -10,
      suppressBlue: 34,
      suppressCyan: 18,
      filmFade: 42,
      filmGrain: 30,
      vignette: 22,
      shadowWarm: -16,
      shadowGreen: 34,
      highlightWarm: 38,
    },
  },
  {
    id: 'vintage-busan-seasalt',
    name: '釜山海鹽奶白',
    badge: '韓系海風',
    accent: 'linear-gradient(135deg, #F4F2ED 0%, #BBD0D4 55%, #6B8B94 100%)',
    defaultStrength: 85,
    description: '明亮空氣感奶白高光＋莫蘭迪海鹽藍綠與柔和青灰暗部，海景晴天與白牆旅拍秒出韓系清透感',
    values: {
      temperature: 6,
      tint: -2,
      exposure: 16,
      contrast: -16,
      highlights: -24,
      shadows: 36,
      whites: 10,
      dehaze: -18,
      saturation: -32,
      vibrance: -8,
      suppressBlue: 28,
      suppressGreen: 38,
      suppressYellow: 26,
      skinSmooth: 18,
      filmFade: 34,
      filmGrain: 8,
      vignette: 0,
      shadowWarm: -20,
      shadowGreen: 16,
      highlightWarm: 20,
    },
  },
  {
    id: 'vintage-cream-morandi',
    name: '奶油奶杏',
    badge: '莫蘭迪灰',
    accent: 'linear-gradient(135deg, #F3ECE2 0%, #D9CFC2 55%, #8F877E 100%)',
    defaultStrength: 85,
    description: '溫柔奶杏奶油白牆＋燕麥暖灰暗部、低飽和莫蘭迪霧感，巷弄街景與日常人像都柔和耐看',
    values: {
      temperature: 14,
      tint: 4,
      exposure: 10,
      contrast: -16,
      highlights: -22,
      shadows: 26,
      whites: 6,
      dehaze: -14,
      saturation: -30,
      vibrance: -10,
      suppressBlue: 34,
      suppressGreen: 36,
      suppressYellow: 22,
      skinSmooth: 20,
      filmFade: 34,
      filmGrain: 12,
      vignette: 6,
      shadowWarm: 18,
      shadowGreen: 4,
      highlightWarm: 30,
    },
  },
  {
    id: 'vintage-kodak-gold',
    name: '柯達金黃',
    badge: 'Gold 200',
    accent: 'linear-gradient(135deg, #FCE7C2 0%, #E7BE7D 55%, #8C6D4B 100%)',
    defaultStrength: 75,
    description: '溫暖蜂蜜金黃高光、柔和暖棕暗部與輕復古顆粒，日常街拍與陽光咖啡廳超有味',
    values: {
      temperature: 34,
      tint: 6,
      exposure: 4,
      contrast: -6,
      highlights: -16,
      shadows: 12,
      whites: 2,
      dehaze: -4,
      saturation: -14,
      vibrance: 6,
      suppressBlue: 28,
      filmFade: 32,
      filmGrain: 24,
      vignette: 20,
      shadowWarm: 16,
      shadowGreen: 8,
      highlightWarm: 46,
    },
  },
  {
    id: 'vintage-classic-chrome',
    name: '富士清冷',
    badge: '紀實底片',
    accent: 'linear-gradient(135deg, #E3ECEF 0%, #AFC2C9 55%, #566872 100%)',
    defaultStrength: 75,
    description: '收斂低飽和、青灰暗部與克制柔和的高光，呈現 Classic Chrome 日系紀實質感',
    values: {
      temperature: -12,
      tint: -8,
      exposure: 2,
      contrast: 4,
      highlights: -24,
      shadows: 10,
      whites: -6,
      dehaze: 4,
      saturation: -32,
      vibrance: -12,
      suppressBlue: 20,
      suppressYellow: 18,
      filmFade: 30,
      filmGrain: 22,
      vignette: 16,
      shadowWarm: -28,
      shadowGreen: 18,
      highlightWarm: 10,
    },
  },
  {
    id: 'vintage-hk-800t',
    name: '港風霓虹',
    badge: '800T 電影',
    accent: 'linear-gradient(135deg, #F6D2B8 0%, #6D9D9B 55%, #1E3B42 100%)',
    defaultStrength: 75,
    description: '電影青綠暗部搭配暖紅霓虹高光，夜晚街景、散場街拍一秒出王家衛膠片感',
    values: {
      temperature: -10,
      tint: -12,
      exposure: -2,
      contrast: 10,
      highlights: -18,
      shadows: 14,
      whites: 0,
      dehaze: 4,
      saturation: -12,
      vibrance: 8,
      suppressYellow: 16,
      filmFade: 36,
      filmGrain: 34,
      vignette: 28,
      shadowWarm: -38,
      shadowGreen: 36,
      highlightWarm: 42,
    },
  },
  {
    id: 'vintage-lomo-fade',
    name: '懷舊褪色',
    badge: '老照片感',
    accent: 'linear-gradient(135deg, #EFE3D0 0%, #C5AE96 55%, #6B5C54 100%)',
    defaultStrength: 80,
    description: '明顯霧面褪色黑階、復古暗角與明顯銀鹽顆粒，一鍵拉滿 90 年代舊相片氛圍',
    values: {
      temperature: 26,
      tint: 4,
      exposure: 2,
      contrast: -18,
      highlights: -24,
      shadows: 20,
      whites: -8,
      dehaze: -12,
      saturation: -34,
      vibrance: -14,
      suppressBlue: 32,
      filmFade: 62,
      filmGrain: 42,
      vignette: 36,
      shadowWarm: 12,
      shadowGreen: 16,
      highlightWarm: 44,
    },
  },
];

export const PRESET_MAP = Object.fromEntries(PRESETS.map((p) => [p.id, p]));
export const PORTRAIT_FILTER_MAP = Object.fromEntries(PORTRAIT_FILTERS.map((f) => [f.id, f]));
export const VINTAGE_FILTER_MAP = Object.fromEntries(VINTAGE_FILTERS.map((f) => [f.id, f]));

export const SLIDER_GROUPS = [
  {
    id: 'vintage',
    title: '復古底片質感（顆粒與霧面）',
    collapsed: false,
    sliders: [
      { key: 'filmGrain', label: '底片顆粒', min: 0, max: 100, leftHint: '無顆粒', rightHint: '濃郁銀鹽' },
      { key: 'filmFade', label: '霧面褪色黑階', min: 0, max: 100, leftHint: '純黑', rightHint: '柔和霧面' },
      { key: 'vignette', label: '復古暗角', min: 0, max: 100, leftHint: '無', rightHint: '明顯暗角' },
    ],
  },
  {
    id: 'portrait',
    title: '人像光效與畫質細節',
    collapsed: false,
    sliders: [
      { key: 'flashLight', label: '閃光立體補光', min: 0, max: 100, leftHint: '自然', rightHint: '強閃立體' },
      { key: 'skinSmooth', label: '自然柔膚美肌（保五官）', min: 0, max: 100, leftHint: '原膚質', rightHint: '柔滑細緻' },
      { key: 'sharpen', label: '細節與妝容銳化', min: 0, max: 100, leftHint: '原銳度', rightHint: '高清立體' },
    ],
  },
  {
    id: 'color',
    title: '白平衡與色彩',
    collapsed: true,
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
    collapsed: true,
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
    presetId: null,             // Active stage-light cast/auto preset ID or null
    coolWhite: false,           // Stackable 'cool-white' finish toggle
    presetStrength: 100,        // 0 to 150 (%) for stage-light presets
    portraitFilterId: null,     // Active portrait filter ID (e.g. 'flash-g7x2') or null
    portraitStrength: 20,       // 0 to 100 (%) for portrait filter
    vintageFilterId: null,      // Active vintage film filter ID (e.g. 'vintage-warm-fade') or null
    vintageStrength: 85,        // 0 to 100 (%) for vintage filter
    autoValues: null,           // Computed values when presetId === 'auto'
    autoSummary: '',            // Human-readable cast diagnosis from auto-correct
    sliders: { ...DEFAULT_SLIDERS },
  };
}

/**
 * Computes final effective parameters in normalized shader units
 * from stage preset + coolWhite + portrait filter + vintage filter + manual sliders.
 */
export function computeEffectiveParams(settings) {
  const stageScale = (settings.presetStrength ?? 100) / 100;
  const portraitScale = (settings.portraitStrength ?? 20) / 100;
  const vintageScale = (settings.vintageStrength ?? 85) / 100;
  const effective = { ...DEFAULT_SLIDERS };

  // 1. Base stage-light preset (or computed auto preset)
  let baseValues = null;
  if (settings.presetId === 'auto' && settings.autoValues) {
    baseValues = settings.autoValues;
  } else if (settings.presetId && PRESET_MAP[settings.presetId]) {
    baseValues = PRESET_MAP[settings.presetId].values;
  }

  if (baseValues) {
    for (const key of SLIDER_KEYS) {
      if (baseValues[key]) {
        effective[key] += baseValues[key] * stageScale;
      }
    }
  }

  // 2. Stackable Cool White Face Light boost
  if (settings.coolWhite) {
    const cwValues = PRESET_MAP['cool-white'].values;
    for (const key of SLIDER_KEYS) {
      if (cwValues[key]) {
        effective[key] += cwValues[key] * stageScale;
      }
    }
  }

  // 3. Stackable Portrait Filter (e.g. 閃光 G7×2)
  if (settings.portraitFilterId && PORTRAIT_FILTER_MAP[settings.portraitFilterId]) {
    const pfValues = PORTRAIT_FILTER_MAP[settings.portraitFilterId].values;
    for (const key of SLIDER_KEYS) {
      if (pfValues[key]) {
        effective[key] += pfValues[key] * portraitScale;
      }
    }
  }

  // 4. Stackable Vintage Film Filter (e.g. 復古暖灰 / 復古暖綠)
  if (settings.vintageFilterId && VINTAGE_FILTER_MAP[settings.vintageFilterId]) {
    const vfValues = VINTAGE_FILTER_MAP[settings.vintageFilterId].values;
    for (const key of SLIDER_KEYS) {
      if (vfValues[key]) {
        effective[key] += vfValues[key] * vintageScale;
      }
    }
  }

  // 5. Manual fine-tuning sliders (always additive)
  for (const key of SLIDER_KEYS) {
    effective[key] += settings.sliders[key] || 0;
  }

  // 6. Clamp safely & normalize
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
    flashLight: clamp(effective.flashLight, 0, 140) / 100,
    skinSmooth: clamp(effective.skinSmooth, 0, 120) / 100,
    sharpen: clamp(effective.sharpen, 0, 120) / 100,
    filmFade: clamp(effective.filmFade, 0, 120) / 100,
    filmGrain: clamp(effective.filmGrain, 0, 120) / 100,
    vignette: clamp(effective.vignette, 0, 120) / 100,
    shadowWarm: clamp(effective.shadowWarm, -100, 100) / 100,
    shadowGreen: clamp(effective.shadowGreen, -100, 100) / 100,
    highlightWarm: clamp(effective.highlightWarm, -100, 100) / 100,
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
