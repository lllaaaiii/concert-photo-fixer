import {
  DEFAULT_SLIDERS,
  PORTRAIT_FILTERS,
  PORTRAIT_FILTER_MAP,
  PRESETS,
  PRESET_MAP,
  SLIDER_GROUPS,
  SLIDER_KEYS,
  VINTAGE_FILTERS,
  VINTAGE_FILTER_MAP,
  computeEffectiveParams,
  createInitialPhotoSettings,
  isIdentityParams,
} from './presets.js';
import {
  WebGLColorRenderer,
  analyzeColorCast,
  buildPreviewCanvas,
  decodeFullImage,
  exportFullResolution,
  processImageDataCPU,
} from './engine.js';
import { extractJpegMetadata } from './exif.js';
import { buildZipBlob } from './zip.js';

// ============================================================================
// Application State
// ============================================================================

const state = {
  photos: [],          // Array of PhotoItem
  activeIndex: -1,
  activeTab: 'stage',  // 'stage' | 'portrait' | 'vintage'
  exportFormat: 'jpeg', // 'jpeg' (98% + EXIF) | 'png' (Lossless)
  splitEnabled: true,
  splitPercent: 50,
  holdingOriginal: false,
  stageBgMode: 0,      // 0: dark-bg, 1: neutral-bg, 2: light-bg
  deferredInstallPrompt: null,
  busy: false,
};

let nextPhotoId = 1;
let glRenderer = null;
let cpuPreviewCtx = null;
let renderRafId = null;

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  fileInput: document.getElementById('file-input'),
  dropZone: document.getElementById('drop-zone'),
  emptyStage: document.getElementById('empty-stage'),
  previewShell: document.getElementById('preview-shell'),
  btnAddHeader: document.getElementById('btn-add-photos-header'),
  btnPickPhotos: document.getElementById('btn-pick-photos'),
  btnLoadDemo: document.getElementById('btn-load-demo'),
  btnInstallPwa: document.getElementById('btn-install-pwa'),

  metaResolution: document.getElementById('meta-resolution'),
  metaQualityTag: document.getElementById('meta-quality-tag'),
  btnToggleSplit: document.getElementById('btn-toggle-split'),
  btnHoldOriginal: document.getElementById('btn-hold-original'),
  btnStageBg: document.getElementById('btn-stage-bg'),

  photoViewport: document.getElementById('photo-viewport'),
  canvasFrame: document.getElementById('canvas-frame'),
  originalCanvas: document.getElementById('original-canvas'),
  previewCanvas: document.getElementById('preview-canvas'),
  afterLayer: document.getElementById('after-layer'),
  splitDivider: document.getElementById('split-divider'),
  badgeBefore: document.getElementById('badge-before'),
  badgeAfter: document.getElementById('badge-after'),
  badgeHold: document.getElementById('badge-hold'),

  autoBanner: document.getElementById('auto-banner'),
  autoBannerText: document.getElementById('auto-banner-text'),

  filmstripCount: document.getElementById('filmstrip-count'),
  filmstripList: document.getElementById('filmstrip-list'),
  btnApplyAll: document.getElementById('btn-apply-all'),
  btnAddMore: document.getElementById('btn-add-more'),
  btnClearAll: document.getElementById('btn-clear-all'),

  tabStage: document.getElementById('tab-stage'),
  tabPortrait: document.getElementById('tab-portrait'),
  tabVintage: document.getElementById('tab-vintage'),
  panelStage: document.getElementById('panel-stage'),
  panelPortrait: document.getElementById('panel-portrait'),
  panelVintage: document.getElementById('panel-vintage'),
  tabDotStage: document.getElementById('tab-dot-stage'),
  tabDotPortrait: document.getElementById('tab-dot-portrait'),
  tabDotVintage: document.getElementById('tab-dot-vintage'),
  activeSummaryBar: document.getElementById('active-summary-bar'),
  activePresetPill: document.getElementById('active-preset-pill'),

  presetGrid: document.getElementById('preset-grid'),
  portraitGrid: document.getElementById('portrait-grid'),
  vintageGrid: document.getElementById('vintage-grid'),
  btnClearPortrait: document.getElementById('btn-clear-portrait'),
  btnClearVintage: document.getElementById('btn-clear-vintage'),
  btnReset: document.getElementById('btn-reset'),

  sliderStrength: document.getElementById('slider-preset-strength'),
  valStrength: document.getElementById('val-preset-strength'),
  btnResetStrength: document.getElementById('btn-reset-strength'),

  sliderPortraitStrength: document.getElementById('slider-portrait-strength'),
  valPortraitStrength: document.getElementById('val-portrait-strength'),
  btnResetPortraitStrength: document.getElementById('btn-reset-portrait-strength'),
  quickStrengthBtns: document.querySelectorAll('.quick-pill[data-portrait-pct]'),

  sliderVintageStrength: document.getElementById('slider-vintage-strength'),
  valVintageStrength: document.getElementById('val-vintage-strength'),
  btnResetVintageStrength: document.getElementById('btn-reset-vintage-strength'),
  vintageQuickBtns: document.querySelectorAll('.vintage-quick-pill[data-vintage-pct]'),

  slidersContainer: document.getElementById('sliders-container'),
  exportFormatNote: document.getElementById('export-format-note'),
  segBtns: document.querySelectorAll('.seg-btn'),

  btnSaveCurrentAlbum: document.getElementById('btn-save-current-album'),
  btnSaveAllAlbum: document.getElementById('btn-save-all-album'),
  btnDownloadCurrent: document.getElementById('btn-download-current'),
  btnDownloadZip: document.getElementById('btn-download-zip'),

  progressOverlay: document.getElementById('progress-overlay'),
  progressTitle: document.getElementById('progress-title'),
  progressSub: document.getElementById('progress-sub'),
  progressFill: document.getElementById('progress-fill'),
  toastContainer: document.getElementById('toast-container'),
};

const sliderInputs = {};
const sliderValueEls = {};
const presetButtons = {};
const portraitButtons = {};
const vintageButtons = {};

// ============================================================================
// Initialization
// ============================================================================

function init() {
  initRenderer();
  buildPresetGrid();
  buildPortraitGrid();
  buildVintageGrid();
  buildSliderGroups();
  bindEvents();
  registerServiceWorker();
  updateCompareUI();
  updateActionButtons();
}

function initRenderer() {
  glRenderer = new WebGLColorRenderer(els.previewCanvas);
  if (!glRenderer.ready) {
    cpuPreviewCtx = els.previewCanvas.getContext('2d', { willReadFrequently: true });
  }
}

function buildPresetGrid() {
  els.presetGrid.innerHTML = '';
  for (const preset of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-card';
    btn.dataset.presetId = preset.id;
    btn.id = `preset-${preset.id}`;

    const dotStyle = preset.dotBorder
      ? `background:${preset.dotColor}; border:1.5px solid ${preset.dotBorder};`
      : `background:${preset.dotColor};`;

    const badgeHtml = preset.kind === 'finish'
      ? '<span class="preset-tag">可疊加</span>'
      : '';

    btn.innerHTML = `
      <div class="preset-card-head">
        <span class="preset-dot" style="${dotStyle}"></span>
        <span class="preset-name">${preset.name}</span>
        ${badgeHtml}
      </div>
      <div class="preset-desc">${preset.description}</div>
    `;

    btn.addEventListener('click', () => handlePresetClick(preset.id));
    els.presetGrid.appendChild(btn);
    presetButtons[preset.id] = btn;
  }
}

function buildPortraitGrid() {
  els.portraitGrid.innerHTML = '';
  for (const filter of PORTRAIT_FILTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `portrait-card${filter.id === 'flash-g7x2' ? ' featured' : ''}`;
    btn.dataset.portraitId = filter.id;
    btn.id = `portrait-${filter.id}`;

    btn.innerHTML = `
      <div class="portrait-head">
        <span class="portrait-swatch" style="background:${filter.accent};"></span>
        <span class="preset-name">${filter.name}</span>
        <span class="portrait-badge">${filter.badge}</span>
      </div>
      <div class="preset-desc">${filter.description}</div>
    `;

    btn.addEventListener('click', () => handlePortraitFilterClick(filter.id));
    els.portraitGrid.appendChild(btn);
    portraitButtons[filter.id] = btn;
  }
}

function buildVintageGrid() {
  els.vintageGrid.innerHTML = '';
  for (const filter of VINTAGE_FILTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'portrait-card';
    btn.dataset.vintageId = filter.id;
    btn.id = `vintage-${filter.id}`;

    btn.innerHTML = `
      <div class="portrait-head">
        <span class="portrait-swatch" style="background:${filter.accent};"></span>
        <span class="preset-name">${filter.name}</span>
        <span class="portrait-badge">${filter.badge}</span>
      </div>
      <div class="preset-desc">${filter.description}</div>
    `;

    btn.addEventListener('click', () => handleVintageFilterClick(filter.id));
    els.vintageGrid.appendChild(btn);
    vintageButtons[filter.id] = btn;
  }
}

function buildSliderGroups() {
  els.slidersContainer.innerHTML = '';
  for (const group of SLIDER_GROUPS) {
    const wrapper = document.createElement('div');
    wrapper.className = `slider-group${group.collapsed ? '' : ' open'}`;

    const headerBtn = document.createElement('button');
    headerBtn.type = 'button';
    headerBtn.className = 'slider-group-toggle';
    headerBtn.setAttribute('aria-expanded', String(!group.collapsed));
    headerBtn.innerHTML = `
      <span>${group.title}</span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
    `;
    headerBtn.addEventListener('click', () => {
      const isOpen = wrapper.classList.toggle('open');
      headerBtn.setAttribute('aria-expanded', String(isOpen));
    });

    const body = document.createElement('div');
    body.className = 'slider-group-body';

    for (const s of group.sliders) {
      const row = document.createElement('div');
      row.className = 'slider-item';

      const dotHtml = s.dot
        ? `<span class="preset-dot" style="background:${s.dot}; width:8px; height:8px;"></span>`
        : '';

      const hintsHtml = (s.leftHint || s.rightHint)
        ? `<div class="slider-item-hints"><span>${s.leftHint || ''}</span><span>${s.rightHint || ''}</span></div>`
        : '';

      row.innerHTML = `
        <div class="slider-row-head">
          <label for="slider-${s.key}" class="slider-label">${dotHtml}${s.label}</label>
          <div class="slider-value-group">
            <span class="slider-value" id="val-${s.key}">0</span>
            <button type="button" class="reset-single-btn" data-reset-key="${s.key}" title="歸零">0</button>
          </div>
        </div>
        <input type="range" id="slider-${s.key}" class="range-input" min="${s.min}" max="${s.max}" step="1" value="0" />
        ${hintsHtml}
      `;

      const input = row.querySelector(`#slider-${s.key}`);
      const valEl = row.querySelector(`#val-${s.key}`);
      const resetBtn = row.querySelector(`[data-reset-key="${s.key}"]`);

      input.addEventListener('input', () => {
        const photo = getActivePhoto();
        if (!photo) return;
        photo.settings.sliders[s.key] = Number(input.value);
        valEl.textContent = formatSigned(photo.settings.sliders[s.key]);
        scheduleRender();
        updateFilmstripEditedDot(state.activeIndex);
      });

      resetBtn.addEventListener('click', () => {
        const photo = getActivePhoto();
        if (!photo) return;
        photo.settings.sliders[s.key] = 0;
        input.value = '0';
        valEl.textContent = '0';
        scheduleRender();
        updateFilmstripEditedDot(state.activeIndex);
      });

      sliderInputs[s.key] = input;
      sliderValueEls[s.key] = valEl;
      body.appendChild(row);
    }

    wrapper.appendChild(headerBtn);
    wrapper.appendChild(body);
    els.slidersContainer.appendChild(wrapper);
  }
}

// ============================================================================
// Event Bindings
// ============================================================================

function bindEvents() {
  // File picker triggers
  const triggerFilePick = () => els.fileInput.click();
  els.btnAddHeader.addEventListener('click', triggerFilePick);
  els.btnPickPhotos.addEventListener('click', triggerFilePick);
  els.btnAddMore.addEventListener('click', triggerFilePick);

  els.fileInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) {
      await addPhotoFiles(files);
    }
  });

  // Drag & Drop support
  ['dragenter', 'dragover'].forEach((evt) => {
    els.dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      els.dropZone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    els.dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      els.dropZone.classList.remove('drag-over');
    });
  });

  els.dropZone.addEventListener('drop', async (e) => {
    const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
      f.type.startsWith('image/') || /\.(jpe?g|png|webp|avif)$/i.test(f.name)
    );
    if (files.length > 0) {
      await addPhotoFiles(files);
    }
  });

  // Clipboard paste support (desktop)
  window.addEventListener('paste', async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files = items
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (files.length > 0) {
      await addPhotoFiles(files);
    }
  });

  // Demo sample photo
  els.btnLoadDemo.addEventListener('click', loadDemoConcertPhoto);

  // Stage toolbar controls
  els.btnToggleSplit.addEventListener('click', () => {
    state.splitEnabled = !state.splitEnabled;
    els.btnToggleSplit.classList.toggle('active', state.splitEnabled);
    els.btnToggleSplit.setAttribute('aria-pressed', String(state.splitEnabled));
    updateCompareUI();
  });

  // Hold-to-compare button (mouse + touch)
  const startHold = (e) => {
    if (e.cancelable) e.preventDefault();
    if (!getActivePhoto()) return;
    state.holdingOriginal = true;
    els.btnHoldOriginal.classList.add('active');
    updateCompareUI();
  };
  const endHold = () => {
    if (!state.holdingOriginal) return;
    state.holdingOriginal = false;
    els.btnHoldOriginal.classList.remove('active');
    updateCompareUI();
  };

  els.btnHoldOriginal.addEventListener('pointerdown', startHold);
  window.addEventListener('pointerup', endHold);
  window.addEventListener('pointercancel', endHold);
  els.btnHoldOriginal.addEventListener('pointerleave', endHold);

  // Stage background cycle (Dark -> Neutral Gray -> Light)
  const bgClasses = ['dark-bg', 'neutral-bg', 'light-bg'];
  els.btnStageBg.addEventListener('click', () => {
    els.photoViewport.classList.remove(bgClasses[state.stageBgMode]);
    state.stageBgMode = (state.stageBgMode + 1) % bgClasses.length;
    els.photoViewport.classList.add(bgClasses[state.stageBgMode]);
  });

  // Split slider & direct canvas-frame interaction (drag split or long-press original)
  bindCanvasCompareInteractions();

  // Filmstrip actions
  els.btnApplyAll.addEventListener('click', applyCurrentSettingsToAll);
  els.btnClearAll.addEventListener('click', clearAllPhotos);

  // Mode tab switching (Stage Light vs Portrait Filters vs Vintage Film)
  const setActiveTab = (tab) => {
    state.activeTab = tab;
    const isStage = tab === 'stage';
    const isPortrait = tab === 'portrait';
    const isVintage = tab === 'vintage';

    els.tabStage.classList.toggle('active', isStage);
    els.tabStage.setAttribute('aria-selected', String(isStage));
    els.panelStage.classList.toggle('hidden', !isStage);

    els.tabPortrait.classList.toggle('active', isPortrait);
    els.tabPortrait.setAttribute('aria-selected', String(isPortrait));
    els.panelPortrait.classList.toggle('hidden', !isPortrait);

    els.tabVintage.classList.toggle('active', isVintage);
    els.tabVintage.setAttribute('aria-selected', String(isVintage));
    els.panelVintage.classList.toggle('hidden', !isVintage);
  };
  els.tabStage.addEventListener('click', () => setActiveTab('stage'));
  els.tabPortrait.addEventListener('click', () => setActiveTab('portrait'));
  els.tabVintage.addEventListener('click', () => setActiveTab('vintage'));

  // Master stage preset strength slider
  els.sliderStrength.addEventListener('input', () => {
    const photo = getActivePhoto();
    if (!photo) return;
    photo.settings.presetStrength = Number(els.sliderStrength.value);
    els.valStrength.textContent = `${photo.settings.presetStrength}%`;
    scheduleRender();
    updateFilmstripEditedDot(state.activeIndex);
  });

  els.btnResetStrength.addEventListener('click', () => {
    const photo = getActivePhoto();
    if (!photo) return;
    photo.settings.presetStrength = 100;
    els.sliderStrength.value = '100';
    els.valStrength.textContent = '100%';
    scheduleRender();
  });

  // Portrait filter strength slider & quick strength presets (20% / 40% / 65%)
  els.sliderPortraitStrength.addEventListener('input', () => {
    const photo = getActivePhoto();
    if (!photo) return;
    if (!photo.settings.portraitFilterId) {
      photo.settings.portraitFilterId = 'flash-g7x2';
    }
    photo.settings.portraitStrength = Number(els.sliderPortraitStrength.value);
    syncControlsFromActivePhoto();
    scheduleRender();
    updateFilmstripEditedDot(state.activeIndex);
  });

  els.btnResetPortraitStrength.addEventListener('click', () => {
    const photo = getActivePhoto();
    if (!photo) return;
    const def = PORTRAIT_FILTER_MAP[photo.settings.portraitFilterId]?.defaultStrength ?? 20;
    photo.settings.portraitStrength = def;
    syncControlsFromActivePhoto();
    scheduleRender();
  });

  els.quickStrengthBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const photo = getActivePhoto();
      if (!photo) {
        showToast('請先匯入照片（或點「載入測試範例圖試玩」）');
        return;
      }
      const pct = Number(btn.dataset.portraitPct);
      if (!photo.settings.portraitFilterId) {
        photo.settings.portraitFilterId = 'flash-g7x2';
      }
      photo.settings.portraitStrength = pct;
      syncControlsFromActivePhoto();
      scheduleRender();
      updateFilmstripEditedDot(state.activeIndex);
    });
  });

  els.btnClearPortrait.addEventListener('click', () => {
    const photo = getActivePhoto();
    if (!photo) return;
    photo.settings.portraitFilterId = null;
    syncControlsFromActivePhoto();
    scheduleRender();
    updateFilmstripEditedDot(state.activeIndex);
  });

  // Vintage film strength slider & quick presets (50% / 85% / 100%)
  els.sliderVintageStrength.addEventListener('input', () => {
    const photo = getActivePhoto();
    if (!photo) return;
    if (!photo.settings.vintageFilterId) {
      photo.settings.vintageFilterId = 'vintage-warm-fade';
    }
    photo.settings.vintageStrength = Number(els.sliderVintageStrength.value);
    syncControlsFromActivePhoto();
    scheduleRender();
    updateFilmstripEditedDot(state.activeIndex);
  });

  els.btnResetVintageStrength.addEventListener('click', () => {
    const photo = getActivePhoto();
    if (!photo) return;
    const def = VINTAGE_FILTER_MAP[photo.settings.vintageFilterId]?.defaultStrength ?? 85;
    photo.settings.vintageStrength = def;
    syncControlsFromActivePhoto();
    scheduleRender();
  });

  els.vintageQuickBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const photo = getActivePhoto();
      if (!photo) {
        showToast('請先匯入照片（或點「載入測試範例圖試玩」）');
        return;
      }
      const pct = Number(btn.dataset.vintagePct);
      if (!photo.settings.vintageFilterId) {
        photo.settings.vintageFilterId = 'vintage-warm-fade';
      }
      photo.settings.vintageStrength = pct;
      syncControlsFromActivePhoto();
      scheduleRender();
      updateFilmstripEditedDot(state.activeIndex);
    });
  });

  els.btnClearVintage.addEventListener('click', () => {
    const photo = getActivePhoto();
    if (!photo) return;
    photo.settings.vintageFilterId = null;
    syncControlsFromActivePhoto();
    scheduleRender();
    updateFilmstripEditedDot(state.activeIndex);
  });

  // Reset all for active photo
  els.btnReset.addEventListener('click', () => {
    const photo = getActivePhoto();
    if (!photo) {
      showToast('請先匯入照片');
      return;
    }
    photo.settings = createInitialPhotoSettings();
    syncControlsFromActivePhoto();
    scheduleRender();
    updateFilmstripEditedDot(state.activeIndex);
    showToast('已重置回原圖');
  });

  // Export format toggle
  els.segBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.exportFormat = btn.dataset.format;
      els.segBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-checked', String(active));
      });
      els.exportFormatNote.textContent =
        state.exportFormat === 'png'
          ? '無損 PNG 輸出：100% 原始像素無任何壓縮失真（檔案會較大，適合二次修圖或最高畫質存檔）。'
          : '維持 100% 原始像素解析度不縮圖，JPG 98% 會自動保留原圖 EXIF 拍攝資訊與色彩設定檔。';
    });
  });

  // Export actions
  els.btnSaveCurrentAlbum.addEventListener('click', handleSaveCurrentToAlbum);
  els.btnSaveAllAlbum.addEventListener('click', handleSaveAllToAlbum);
  els.btnDownloadCurrent.addEventListener('click', handleDownloadCurrent);
  els.btnDownloadZip.addEventListener('click', handleDownloadAllZip);

  // PWA install banner
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    els.btnInstallPwa.classList.remove('hidden');
  });

  els.btnInstallPwa.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const { outcome } = await state.deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      els.btnInstallPwa.classList.add('hidden');
    }
    state.deferredInstallPrompt = null;
  });

  // Keyboard shortcut: hold backslash to compare original
  window.addEventListener('keydown', (e) => {
    if (e.key === '\\' && !e.repeat && getActivePhoto()) {
      state.holdingOriginal = true;
      els.btnHoldOriginal.classList.add('active');
      updateCompareUI();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === '\\') {
      state.holdingOriginal = false;
      els.btnHoldOriginal.classList.remove('active');
      updateCompareUI();
    }
  });
}

function bindCanvasCompareInteractions() {
  let draggingSplit = false;
  let holdTimer = null;
  let pointerStartX = 0;
  let pointerStartY = 0;

  const setSplitFromClientX = (clientX) => {
    const rect = els.canvasFrame.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    state.splitPercent = Math.max(0, Math.min(100, pct));
    updateCompareUI();
  };

  // Dragging directly on the split divider handle
  els.splitDivider.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    draggingSplit = true;
    els.splitDivider.setPointerCapture(e.pointerId);
    setSplitFromClientX(e.clientX);
  });

  els.splitDivider.addEventListener('pointermove', (e) => {
    if (!draggingSplit) return;
    setSplitFromClientX(e.clientX);
  });

  els.splitDivider.addEventListener('pointerup', () => {
    draggingSplit = false;
  });

  els.splitDivider.addEventListener('pointercancel', () => {
    draggingSplit = false;
  });

  // Keyboard accessible split slider
  els.splitDivider.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      state.splitPercent = Math.max(0, state.splitPercent - 4);
      updateCompareUI();
    } else if (e.key === 'ArrowRight') {
      state.splitPercent = Math.min(100, state.splitPercent + 4);
      updateCompareUI();
    }
  });

  // Interacting on the photo frame itself:
  // - If split mode OFF: press & hold anywhere to see original immediately
  // - If split mode ON: drag horizontally to move split line, OR hold stationary >220ms to view full original
  els.canvasFrame.addEventListener('pointerdown', (e) => {
    if (e.target === els.splitDivider || els.splitDivider.contains(e.target)) return;
    if (!getActivePhoto()) return;

    pointerStartX = e.clientX;
    pointerStartY = e.clientY;

    if (!state.splitEnabled) {
      state.holdingOriginal = true;
      els.btnHoldOriginal.classList.add('active');
      updateCompareUI();
      return;
    }

    holdTimer = window.setTimeout(() => {
      holdTimer = null;
      if (!draggingSplit) {
        state.holdingOriginal = true;
        els.btnHoldOriginal.classList.add('active');
        updateCompareUI();
      }
    }, 220);
  });

  els.canvasFrame.addEventListener('pointermove', (e) => {
    if (!state.splitEnabled) return;
    if (e.buttons === 0 && e.pointerType === 'mouse') return;

    const dx = Math.abs(e.clientX - pointerStartX);
    const dy = Math.abs(e.clientY - pointerStartY);

    if (!draggingSplit && !state.holdingOriginal && dx > 8 && dx > dy) {
      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      draggingSplit = true;
      els.canvasFrame.setPointerCapture?.(e.pointerId);
    }

    if (draggingSplit) {
      setSplitFromClientX(e.clientX);
    }
  });

  const clearFramePointer = () => {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    draggingSplit = false;
    if (state.holdingOriginal) {
      state.holdingOriginal = false;
      els.btnHoldOriginal.classList.remove('active');
      updateCompareUI();
    }
  };

  els.canvasFrame.addEventListener('pointerup', clearFramePointer);
  els.canvasFrame.addEventListener('pointercancel', clearFramePointer);
}

// ============================================================================
// Photo Loading & Multi-Photo Management
// ============================================================================

async function addPhotoFiles(files) {
  if (!files || files.length === 0) return;

  showProgress(`正在載入 ${files.length} 張照片...`, '讀取原始解析度與 EXIF 資訊', 10);
  let loadedCount = 0;
  let firstNewIndex = -1;

  try {
    const maxPreviewEdge = window.innerWidth <= 960 ? 1400 : 1920;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        // Read header chunk for JPEG EXIF + ICC preservation (fast & low memory)
        let exifSegments = null;
        if (file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name)) {
          const headBuf = await file.slice(0, 524288).arrayBuffer();
          exifSegments = extractJpegMetadata(headBuf);
        }

        const decoded = await decodeFullImage(file);
        const { source, width, height } = decoded;
        const previewCanvas = buildPreviewCanvas(source, width, height, maxPreviewEdge);
        const thumbCanvas = buildPreviewCanvas(source, width, height, 160);
        const thumbUrl = thumbCanvas.toDataURL('image/jpeg', 0.82);
        decoded.close();

        const item = {
          id: nextPhotoId++,
          file,
          name: file.name || `photo-${nextPhotoId}.jpg`,
          width,
          height,
          sizeBytes: file.size,
          exifSegments,
          previewCanvas,
          thumbUrl,
          settings: createInitialPhotoSettings(),
        };

        const idx = state.photos.push(item) - 1;
        if (firstNewIndex === -1) firstNewIndex = idx;
        loadedCount++;
      } catch (err) {
        console.error('Failed to load photo:', file.name, err);
      }

      updateProgress(Math.round(((i + 1) / files.length) * 100));
    }
  } finally {
    hideProgress();
  }

  if (loadedCount === 0) {
    showToast('無法讀取所選圖片，請確認為 JPG / PNG / WebP 格式', 'error');
    return;
  }

  els.emptyStage.classList.add('hidden');
  els.previewShell.classList.remove('hidden');

  renderFilmstrip();
  selectPhoto(firstNewIndex);
  updateActionButtons();
  showToast(`已載入 ${loadedCount} 張原畫質照片`, 'success');
}

function getActivePhoto() {
  if (state.activeIndex < 0 || state.activeIndex >= state.photos.length) return null;
  return state.photos[state.activeIndex];
}

function selectPhoto(index) {
  if (index < 0 || index >= state.photos.length) return;
  state.activeIndex = index;
  const photo = state.photos[index];

  // Draw untouched original proxy onto base canvas
  const orig = els.originalCanvas;
  orig.width = photo.previewCanvas.width;
  orig.height = photo.previewCanvas.height;
  const oCtx = orig.getContext('2d');
  oCtx.clearRect(0, 0, orig.width, orig.height);
  oCtx.drawImage(photo.previewCanvas, 0, 0);

  // Upload source into WebGL (or resize CPU preview canvas)
  if (glRenderer && glRenderer.ready) {
    glRenderer.uploadSource(photo.previewCanvas, photo.previewCanvas.width, photo.previewCanvas.height);
  } else if (cpuPreviewCtx) {
    els.previewCanvas.width = photo.previewCanvas.width;
    els.previewCanvas.height = photo.previewCanvas.height;
  }

  // Update metadata badge (always shows 100% original resolution!)
  const mp = ((photo.width * photo.height) / 1_000_000).toFixed(1);
  els.metaResolution.textContent = `${photo.width} × ${photo.height} (${mp}MP)`;
  els.metaQualityTag.textContent = photo.exifSegments ? '原畫質 · 含 EXIF' : '100% 原解析度';

  syncControlsFromActivePhoto();
  renderFilmstripActiveState();
  scheduleRender();
}

function removePhotoAt(index) {
  if (index < 0 || index >= state.photos.length) return;
  state.photos.splice(index, 1);

  if (state.photos.length === 0) {
    state.activeIndex = -1;
    els.previewShell.classList.add('hidden');
    els.emptyStage.classList.remove('hidden');
    els.autoBanner.classList.add('hidden');
    syncControlsFromActivePhoto();
    updateActionButtons();
    return;
  }

  const nextIdx = Math.min(index, state.photos.length - 1);
  renderFilmstrip();
  selectPhoto(nextIdx);
  updateActionButtons();
}

function clearAllPhotos() {
  state.photos = [];
  state.activeIndex = -1;
  els.previewShell.classList.add('hidden');
  els.emptyStage.classList.remove('hidden');
  els.autoBanner.classList.add('hidden');
  els.filmstripList.innerHTML = '';
  syncControlsFromActivePhoto();
  updateActionButtons();
  showToast('已清空所有照片');
}

function applyCurrentSettingsToAll() {
  const current = getActivePhoto();
  if (!current || state.photos.length < 2) return;

  for (let i = 0; i < state.photos.length; i++) {
    if (i === state.activeIndex) continue;
    const target = state.photos[i];
    if (current.settings.presetId === 'auto') {
      // Run per-photo auto analysis so each concert shot gets its own accurate cast removal!
      const auto = analyzeColorCast(
        target.previewCanvas,
        target.previewCanvas.width,
        target.previewCanvas.height
      );
      target.settings = {
        presetId: 'auto',
        coolWhite: current.settings.coolWhite,
        presetStrength: current.settings.presetStrength,
        portraitFilterId: current.settings.portraitFilterId,
        portraitStrength: current.settings.portraitStrength,
        vintageFilterId: current.settings.vintageFilterId,
        vintageStrength: current.settings.vintageStrength,
        autoValues: auto.values,
        autoSummary: auto.summary,
        sliders: { ...current.settings.sliders },
      };
    } else {
      target.settings = {
        presetId: current.settings.presetId,
        coolWhite: current.settings.coolWhite,
        presetStrength: current.settings.presetStrength,
        portraitFilterId: current.settings.portraitFilterId,
        portraitStrength: current.settings.portraitStrength,
        vintageFilterId: current.settings.vintageFilterId,
        vintageStrength: current.settings.vintageStrength,
        autoValues: null,
        autoSummary: '',
        sliders: { ...current.settings.sliders },
      };
    }
  }

  renderFilmstrip();
  showToast(`已將目前調色設定套用到全部 ${state.photos.length} 張照片`, 'success');
}

function renderFilmstrip() {
  els.filmstripCount.textContent = `已載入 ${state.photos.length} 張照片`;
  els.btnApplyAll.classList.toggle('hidden', state.photos.length < 2);
  els.filmstripList.innerHTML = '';

  state.photos.forEach((photo, idx) => {
    const btn = document.createElement('div');
    btn.className = `thumb-item${idx === state.activeIndex ? ' active' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(idx === state.activeIndex));
    btn.title = `${photo.name} (${photo.width}×${photo.height})`;

    const img = document.createElement('img');
    img.src = photo.thumbUrl;
    img.alt = photo.name;
    btn.appendChild(img);

    const editedDot = document.createElement('span');
    editedDot.className = 'thumb-edited-dot';
    editedDot.style.display = isIdentityParams(computeEffectiveParams(photo.settings)) ? 'none' : 'block';
    btn.appendChild(editedDot);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'thumb-remove-btn';
    removeBtn.setAttribute('aria-label', `移除 ${photo.name}`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removePhotoAt(idx);
    });
    btn.appendChild(removeBtn);

    btn.addEventListener('click', () => selectPhoto(idx));
    els.filmstripList.appendChild(btn);
  });
}

function renderFilmstripActiveState() {
  const items = els.filmstripList.children;
  for (let i = 0; i < items.length; i++) {
    const active = i === state.activeIndex;
    items[i].classList.toggle('active', active);
    items[i].setAttribute('aria-selected', String(active));
    if (active) {
      items[i].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }
}

function updateFilmstripEditedDot(index) {
  const el = els.filmstripList.children[index];
  const photo = state.photos[index];
  if (!el || !photo) return;
  const dot = el.querySelector('.thumb-edited-dot');
  if (dot) {
    dot.style.display = isIdentityParams(computeEffectiveParams(photo.settings)) ? 'none' : 'block';
  }
}

// ============================================================================
// Preset & Control Synchronization
// ============================================================================

function handlePresetClick(presetId) {
  const photo = getActivePhoto();
  if (!photo) {
    showToast('請先匯入照片（或點「載入測試範例圖試玩」）');
    return;
  }

  const preset = PRESET_MAP[presetId];
  if (!preset) return;

  if (preset.kind === 'finish') {
    // Cool-white face light can be stacked on top of any cast preset or used standalone!
    photo.settings.coolWhite = !photo.settings.coolWhite;
  } else if (preset.kind === 'auto') {
    if (photo.settings.presetId === 'auto') {
      photo.settings.presetId = null;
      photo.settings.autoValues = null;
      photo.settings.autoSummary = '';
    } else {
      const analysis = analyzeColorCast(
        photo.previewCanvas,
        photo.previewCanvas.width,
        photo.previewCanvas.height
      );
      photo.settings.presetId = 'auto';
      photo.settings.autoValues = analysis.values;
      photo.settings.autoSummary = analysis.summary;
    }
  } else {
    // Toggle cast preset
    photo.settings.presetId = photo.settings.presetId === presetId ? null : presetId;
    if (photo.settings.presetId !== 'auto') {
      photo.settings.autoValues = null;
      photo.settings.autoSummary = '';
    }
  }

  syncControlsFromActivePhoto();
  scheduleRender();
  updateFilmstripEditedDot(state.activeIndex);
}

function handlePortraitFilterClick(filterId) {
  const photo = getActivePhoto();
  if (!photo) {
    showToast('請先匯入照片（或點「載入測試範例圖試玩」）');
    return;
  }

  const filter = PORTRAIT_FILTER_MAP[filterId];
  if (!filter) return;

  if (photo.settings.portraitFilterId === filterId) {
    photo.settings.portraitFilterId = null;
  } else {
    photo.settings.portraitFilterId = filterId;
    photo.settings.portraitStrength = filter.defaultStrength;
  }

  syncControlsFromActivePhoto();
  scheduleRender();
  updateFilmstripEditedDot(state.activeIndex);
}

function handleVintageFilterClick(filterId) {
  const photo = getActivePhoto();
  if (!photo) {
    showToast('請先匯入照片（或點「載入測試範例圖試玩」）');
    return;
  }

  const filter = VINTAGE_FILTER_MAP[filterId];
  if (!filter) return;

  if (photo.settings.vintageFilterId === filterId) {
    photo.settings.vintageFilterId = null;
  } else {
    photo.settings.vintageFilterId = filterId;
    photo.settings.vintageStrength = filter.defaultStrength;
  }

  syncControlsFromActivePhoto();
  scheduleRender();
  updateFilmstripEditedDot(state.activeIndex);
}

function syncControlsFromActivePhoto() {
  const photo = getActivePhoto();
  const s = photo ? photo.settings : createInitialPhotoSettings();

  // Stage preset card active highlights
  for (const preset of PRESETS) {
    const btn = presetButtons[preset.id];
    if (!btn) continue;
    const isActive =
      preset.kind === 'finish' ? Boolean(s.coolWhite) : s.presetId === preset.id;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  }

  // Portrait filter card active highlights
  for (const filter of PORTRAIT_FILTERS) {
    const btn = portraitButtons[filter.id];
    if (!btn) continue;
    const isActive = s.portraitFilterId === filter.id;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  }

  // Vintage filter card active highlights
  for (const filter of VINTAGE_FILTERS) {
    const btn = vintageButtons[filter.id];
    if (!btn) continue;
    const isActive = s.vintageFilterId === filter.id;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  }

  // Tab indicator dots so users always see active effects across all 3 tabs
  const hasStage = Boolean(s.presetId || s.coolWhite);
  const hasPortrait = Boolean(s.portraitFilterId);
  const hasVintage = Boolean(s.vintageFilterId);
  els.tabDotStage.classList.toggle('hidden', !hasStage);
  els.tabDotPortrait.classList.toggle('hidden', !hasPortrait);
  els.tabDotVintage.classList.toggle('hidden', !hasVintage);
  els.btnClearPortrait.classList.toggle('hidden', !hasPortrait);
  els.btnClearVintage.classList.toggle('hidden', !hasVintage);

  // Combined active preset summary pill
  const activeLabels = [];
  if (s.presetId && PRESET_MAP[s.presetId]) {
    activeLabels.push(PRESET_MAP[s.presetId].name);
  }
  if (s.coolWhite) {
    activeLabels.push('冷白面光');
  }
  if (s.portraitFilterId && PORTRAIT_FILTER_MAP[s.portraitFilterId]) {
    activeLabels.push(`${PORTRAIT_FILTER_MAP[s.portraitFilterId].name} ${s.portraitStrength}%`);
  }
  if (s.vintageFilterId && VINTAGE_FILTER_MAP[s.vintageFilterId]) {
    activeLabels.push(`${VINTAGE_FILTER_MAP[s.vintageFilterId].name} ${s.vintageStrength}%`);
  }
  if (activeLabels.length > 0) {
    els.activePresetPill.textContent = activeLabels.join(' + ');
    els.activeSummaryBar.classList.remove('hidden');
  } else {
    els.activeSummaryBar.classList.add('hidden');
  }

  // Auto-correct diagnosis banner
  if (photo && s.presetId === 'auto' && s.autoSummary) {
    els.autoBannerText.textContent = s.autoSummary;
    els.autoBanner.classList.remove('hidden');
  } else {
    els.autoBanner.classList.add('hidden');
  }

  // Stage master strength slider
  els.sliderStrength.value = String(s.presetStrength);
  els.valStrength.textContent = `${s.presetStrength}%`;

  // Portrait filter strength slider & quick preset pill highlights
  const pStrength = s.portraitStrength ?? 20;
  els.sliderPortraitStrength.value = String(pStrength);
  els.valPortraitStrength.textContent = `${pStrength}%`;
  els.quickStrengthBtns.forEach((btn) => {
    const pct = Number(btn.dataset.portraitPct);
    btn.classList.toggle('active', hasPortrait && pStrength === pct);
  });

  // Vintage filter strength slider & quick preset pill highlights
  const vStrength = s.vintageStrength ?? 85;
  els.sliderVintageStrength.value = String(vStrength);
  els.valVintageStrength.textContent = `${vStrength}%`;
  els.vintageQuickBtns.forEach((btn) => {
    const pct = Number(btn.dataset.vintagePct);
    btn.classList.toggle('active', hasVintage && vStrength === pct);
  });

  // Individual fine-tune sliders
  for (const key of SLIDER_KEYS) {
    const val = s.sliders[key] || 0;
    if (sliderInputs[key]) sliderInputs[key].value = String(val);
    if (sliderValueEls[key]) sliderValueEls[key].textContent = formatSigned(val);
  }
}

function updateCompareUI() {
  const showOriginalFull = state.holdingOriginal;
  const showSplit = state.splitEnabled && !showOriginalFull;

  els.canvasFrame.classList.toggle('no-split', !state.splitEnabled);
  els.splitDivider.classList.toggle('hidden', !showSplit);
  els.badgeHold.classList.toggle('hidden', !showOriginalFull);

  if (showOriginalFull) {
    els.afterLayer.style.clipPath = 'inset(0 0 0 100%)';
    els.afterLayer.style.webkitClipPath = 'inset(0 0 0 100%)';
    els.badgeBefore.classList.add('hidden');
    els.badgeAfter.classList.add('hidden');
  } else if (showSplit) {
    const pct = state.splitPercent;
    els.afterLayer.style.clipPath = `inset(0 0 0 ${pct}%)`;
    els.afterLayer.style.webkitClipPath = `inset(0 0 0 ${pct}%)`;
    els.splitDivider.style.left = `${pct}%`;
    els.splitDivider.setAttribute('aria-valuenow', String(Math.round(pct)));
    els.badgeBefore.classList.toggle('hidden', pct < 12);
    els.badgeAfter.classList.toggle('hidden', pct > 88);
  } else {
    els.afterLayer.style.clipPath = 'inset(0 0 0 0)';
    els.afterLayer.style.webkitClipPath = 'inset(0 0 0 0)';
    els.badgeBefore.classList.add('hidden');
    els.badgeAfter.classList.add('hidden');
  }
}

function updateActionButtons() {
  const count = state.photos.length;
  const hasAny = count > 0 && !state.busy;
  els.btnSaveCurrentAlbum.disabled = !hasAny;
  els.btnSaveAllAlbum.disabled = !hasAny;
  els.btnDownloadCurrent.disabled = !hasAny;
  els.btnDownloadZip.disabled = !hasAny;

  const allLabel = count > 1 ? `保存全部到相冊 (${count})` : '保存全部到相冊';
  const zipLabel = count > 1 ? `全部 ZIP 下載 (${count})` : '全部 ZIP 下載到文件';
  els.btnSaveAllAlbum.querySelector('.btn-label').textContent = allLabel;
  els.btnDownloadZip.querySelector('.btn-label').textContent = zipLabel;
}

// ============================================================================
// Preview Rendering Loop
// ============================================================================

function scheduleRender() {
  if (renderRafId !== null) return;
  renderRafId = requestAnimationFrame(() => {
    renderRafId = null;
    renderActivePreview();
  });
}

function renderActivePreview() {
  const photo = getActivePhoto();
  if (!photo) return;
  const params = computeEffectiveParams(photo.settings);
  const w = photo.previewCanvas.width;
  const h = photo.previewCanvas.height;
  const minDim = Math.min(w, h);

  if (glRenderer && glRenderer.ready) {
    glRenderer.render(params, [0, 0, 1, 1], minDim, [w, h]);
  } else if (cpuPreviewCtx) {
    cpuPreviewCtx.drawImage(photo.previewCanvas, 0, 0);
    if (!isIdentityParams(params)) {
      const imgData = cpuPreviewCtx.getImageData(0, 0, w, h);
      processImageDataCPU(imgData, params, [0, 0, 1, 1], minDim, [w, h]);
      cpuPreviewCtx.putImageData(imgData, 0, 0);
    }
  }
}

// ============================================================================
// Lossless Full-Resolution Export & Save Handlers
// ============================================================================

function buildOutputFilename(photo, format) {
  const stem = photo.name.replace(/\.[^.]+$/, '');
  const ext = format === 'png' ? 'png' : 'jpg';
  const tags = [];
  if (photo.settings.presetId) tags.push(photo.settings.presetId);
  if (photo.settings.portraitFilterId) tags.push(photo.settings.portraitFilterId);
  if (photo.settings.vintageFilterId) tags.push(photo.settings.vintageFilterId);
  const suffix = tags.length > 0 ? `_${tags.join('_')}` : '_fixed';
  return `${stem}${suffix}.${ext}`;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function canShareFiles(files) {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files })
  );
}

async function handleSaveCurrentToAlbum() {
  const photo = getActivePhoto();
  if (!photo || state.busy) return;

  state.busy = true;
  updateActionButtons();
  showProgress(
    '正在以 100% 原解析度匯出...',
    `${photo.width} × ${photo.height} · ${state.exportFormat === 'png' ? '無損 PNG' : 'JPG 98%（保留 EXIF）'}`,
    15
  );

  try {
    const params = computeEffectiveParams(photo.settings);
    const result = await exportFullResolution(photo, params, state.exportFormat, (p) => {
      updateProgress(Math.round(15 + p * 85));
    });
    const filename = buildOutputFilename(photo, state.exportFormat);
    const outFile = new File([result.blob], filename, { type: result.mimeType });

    hideProgress();

    if (canShareFiles([outFile])) {
      try {
        await navigator.share({
          files: [outFile],
          title: '舞台光線救星',
        });
        showToast(`已開啟系統分享，可直接點「儲存影像」存入相冊（${result.width}×${result.height}）`, 'success');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    // Desktop or browsers without native share sheet: direct full-res download
    triggerBlobDownload(result.blob, filename);
    const exifNote = result.preservedExif ? ' · 已保留 EXIF' : '';
    showToast(`已下載原畫質照片（${result.width}×${result.height}${exifNote}）`, 'success');
  } catch (err) {
    hideProgress();
    console.error(err);
    showToast(err.message || '匯出失敗，請重試', 'error');
  } finally {
    state.busy = false;
    updateActionButtons();
  }
}

async function handleSaveAllToAlbum() {
  if (state.photos.length === 0 || state.busy) return;
  if (state.photos.length === 1) {
    return handleSaveCurrentToAlbum();
  }

  state.busy = true;
  updateActionButtons();
  const total = state.photos.length;
  showProgress(`正在批次原畫質匯出（0 / ${total}）...`, '全程 100% 原解析度不縮圖', 5);

  const exportedFiles = [];
  try {
    for (let i = 0; i < total; i++) {
      const photo = state.photos[i];
      els.progressTitle.textContent = `正在批次原畫質匯出（${i + 1} / ${total}）...`;
      els.progressSub.textContent = `${photo.name}（${photo.width} × ${photo.height}）`;

      const params = computeEffectiveParams(photo.settings);
      const result = await exportFullResolution(photo, params, state.exportFormat, (p) => {
        const overall = ((i + p) / total) * 100;
        updateProgress(Math.round(overall));
      });

      const filename = buildOutputFilename(photo, state.exportFormat);
      exportedFiles.push({
        file: new File([result.blob], filename, { type: result.mimeType }),
        blob: result.blob,
        filename,
      });
    }

    hideProgress();

    const fileList = exportedFiles.map((e) => e.file);
    if (canShareFiles(fileList)) {
      try {
        await navigator.share({
          files: fileList,
          title: `舞台光線救星（共 ${total} 張）`,
        });
        showToast(`已開啟系統分享，可一次將 ${total} 張原畫質照片存到相冊`, 'success');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    // Desktop fallback: download each file cleanly (or ZIP if many)
    for (let i = 0; i < exportedFiles.length; i++) {
      triggerBlobDownload(exportedFiles[i].blob, exportedFiles[i].filename);
      await new Promise((r) => setTimeout(r, 180));
    }
    showToast(`已完成下載全部 ${total} 張原畫質照片`, 'success');
  } catch (err) {
    hideProgress();
    console.error(err);
    showToast(err.message || '批次匯出失敗', 'error');
  } finally {
    state.busy = false;
    updateActionButtons();
  }
}

async function handleDownloadCurrent() {
  const photo = getActivePhoto();
  if (!photo || state.busy) return;

  state.busy = true;
  updateActionButtons();
  showProgress(
    '正在產生原畫質檔案...',
    `${photo.width} × ${photo.height} · ${state.exportFormat === 'png' ? '無損 PNG' : 'JPG 98%（保留 EXIF）'}`,
    15
  );

  try {
    const params = computeEffectiveParams(photo.settings);
    const result = await exportFullResolution(photo, params, state.exportFormat, (p) => {
      updateProgress(Math.round(15 + p * 85));
    });
    const filename = buildOutputFilename(photo, state.exportFormat);
    triggerBlobDownload(result.blob, filename);
    hideProgress();

    const sizeMB = (result.blob.size / (1024 * 1024)).toFixed(2);
    const exifNote = result.preservedExif ? ' · 含 EXIF' : '';
    showToast(`下載完成：${result.width}×${result.height}（${sizeMB} MB${exifNote}）`, 'success');
  } catch (err) {
    hideProgress();
    console.error(err);
    showToast(err.message || '下載失敗', 'error');
  } finally {
    state.busy = false;
    updateActionButtons();
  }
}

async function handleDownloadAllZip() {
  if (state.photos.length === 0 || state.busy) return;

  state.busy = true;
  updateActionButtons();
  const total = state.photos.length;
  showProgress(`正在準備打包 ZIP（0 / ${total}）...`, '每張照片皆以 100% 原解析度無損輸出', 4);

  try {
    const entries = [];
    for (let i = 0; i < total; i++) {
      const photo = state.photos[i];
      els.progressTitle.textContent = `正在原畫質渲染（${i + 1} / ${total}）...`;
      els.progressSub.textContent = `${photo.name}（${photo.width} × ${photo.height}）`;

      const params = computeEffectiveParams(photo.settings);
      const result = await exportFullResolution(photo, params, state.exportFormat, (p) => {
        updateProgress(Math.round(((i + p) / (total + 0.5)) * 100));
      });
      entries.push({
        name: buildOutputFilename(photo, state.exportFormat),
        blob: result.blob,
      });
    }

    els.progressTitle.textContent = '正在封裝無壓縮 ZIP 檔案...';
    els.progressSub.textContent = `共 ${total} 張原畫質照片`;
    updateProgress(95);

    const zipBlob = await buildZipBlob(entries);
    const stamp = formatTimestamp();
    triggerBlobDownload(zipBlob, `concert-fixed-${stamp}.zip`);
    hideProgress();

    const sizeMB = (zipBlob.size / (1024 * 1024)).toFixed(2);
    showToast(`ZIP 下載完成（共 ${total} 張原畫質照片 · ${sizeMB} MB）`, 'success');
  } catch (err) {
    hideProgress();
    console.error(err);
    showToast(err.message || 'ZIP 打包失敗', 'error');
  } finally {
    state.busy = false;
    updateActionButtons();
  }
}

// ============================================================================
// Built-in Synthetic Concert Demo Photo (for instant testing without uploading)
// ============================================================================

async function loadDemoConcertPhoto() {
  const w = 1600;
  const h = 1100;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Deep concert arena backdrop with dramatic blue-purple spotlight beams
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#091438');
  bg.addColorStop(0.5, '#191246');
  bg.addColorStop(1, '#080C22');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Diagonal spotlight beams
  const drawBeam = (x0, y0, x1, y1, color) => {
    ctx.save();
    const grad = ctx.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(30, 60, 220, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x0 - 40, y0);
    ctx.lineTo(x0 + 40, y0);
    ctx.lineTo(x1 + 320, y1);
    ctx.lineTo(x1 - 320, y1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawBeam(280, 0, 780, h, 'rgba(59, 130, 246, 0.45)');
  drawBeam(1320, 0, 820, h, 'rgba(147, 51, 234, 0.42)');
  drawBeam(800, 0, 800, h, 'rgba(96, 165, 250, 0.30)');

  // Stage bokeh lights
  const lights = [
    [180, 240, 26, 'rgba(96,165,250,0.7)'],
    [320, 170, 18, 'rgba(192,132,252,0.75)'],
    [1260, 210, 28, 'rgba(168,85,247,0.7)'],
    [1420, 310, 20, 'rgba(59,130,246,0.65)'],
    [220, 820, 34, 'rgba(56,189,248,0.45)'],
    [1380, 860, 38, 'rgba(232,121,249,0.45)'],
  ];
  for (const [lx, ly, lr, col] of lights) {
    const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, lr * 2.2);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(lx, ly, lr * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stylized performer portrait silhouette + skin bathed in heavy blue/purple stage cast
  // Shoulders / Jacket
  ctx.fillStyle = '#1D2958';
  ctx.beginPath();
  ctx.ellipse(800, 1080, 320, 260, 0, Math.PI, 0);
  ctx.fill();

  // White shirt collar (tinted strongly blue by stage LED)
  ctx.fillStyle = '#9BB8F8';
  ctx.beginPath();
  ctx.moveTo(710, 830);
  ctx.lineTo(800, 960);
  ctx.lineTo(890, 830);
  ctx.closePath();
  ctx.fill();

  // Neck
  ctx.fillStyle = '#7E8EC9';
  ctx.fillRect(748, 705, 104, 140);

  // Hair back
  ctx.fillStyle = '#141B3E';
  ctx.beginPath();
  ctx.ellipse(800, 495, 195, 225, 0, 0, Math.PI * 2);
  ctx.fill();

  // Face (skin tone heavily hit by blue-violet stage spotlight)
  const faceGrad = ctx.createRadialGradient(775, 515, 20, 800, 540, 195);
  faceGrad.addColorStop(0, '#A2B3F4');
  faceGrad.addColorStop(0.65, '#7E91DB');
  faceGrad.addColorStop(1, '#5362AD');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.ellipse(800, 545, 146, 184, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle blush & warm skin undertones underneath the blue light
  const cheekGrad = ctx.createRadialGradient(735, 585, 4, 735, 585, 44);
  cheekGrad.addColorStop(0, 'rgba(170, 130, 210, 0.45)');
  cheekGrad.addColorStop(1, 'rgba(170, 130, 210, 0)');
  ctx.fillStyle = cheekGrad;
  ctx.beginPath();
  ctx.arc(735, 585, 44, 0, Math.PI * 2);
  ctx.fill();

  const cheekGrad2 = ctx.createRadialGradient(865, 585, 4, 865, 585, 44);
  cheekGrad2.addColorStop(0, 'rgba(170, 130, 210, 0.45)');
  cheekGrad2.addColorStop(1, 'rgba(170, 130, 210, 0)');
  ctx.fillStyle = cheekGrad2;
  ctx.beginPath();
  ctx.arc(865, 585, 44, 0, Math.PI * 2);
  ctx.fill();

  // Hair bangs
  ctx.fillStyle = '#151C42';
  ctx.beginPath();
  ctx.arc(800, 468, 158, Math.PI * 1.05, Math.PI * 1.95);
  ctx.quadraticCurveTo(850, 445, 800, 460);
  ctx.quadraticCurveTo(745, 440, 646, 475);
  ctx.closePath();
  ctx.fill();

  // Eyes
  ctx.fillStyle = '#1B2246';
  ctx.beginPath();
  ctx.ellipse(744, 535, 15, 10, 0, 0, Math.PI * 2);
  ctx.ellipse(856, 535, 15, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eye catchlights
  ctx.fillStyle = '#DCEAFF';
  ctx.beginPath();
  ctx.arc(739, 531, 4, 0, Math.PI * 2);
  ctx.arc(851, 531, 4, 0, Math.PI * 2);
  ctx.fill();

  // Nose & Smile
  ctx.strokeStyle = '#5362AD';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(800, 545);
  ctx.lineTo(796, 594);
  ctx.lineTo(808, 598);
  ctx.stroke();

  ctx.strokeStyle = '#6D549B';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(800, 622, 34, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  // Handheld microphone
  ctx.save();
  ctx.translate(905, 695);
  ctx.rotate(-0.42);
  ctx.fillStyle = '#26335A';
  ctx.fillRect(-12, 18, 24, 150);
  ctx.fillStyle = '#7A96D6';
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Overall concert blue-violet stage haze wash
  const haze = ctx.createRadialGradient(800, 520, 60, 800, 540, 860);
  haze.addColorStop(0, 'rgba(65, 105, 245, 0.22)');
  haze.addColorStop(0.7, 'rgba(90, 55, 210, 0.28)');
  haze.addColorStop(1, 'rgba(20, 25, 85, 0.35)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, w, h);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.96));
  const demoFile = new File([blob], 'concert-blue-stage-demo.jpg', { type: 'image/jpeg' });
  await addPhotoFiles([demoFile]);
  showToast('已載入藍光舞台測試圖，點「去藍光」或「自動校正」試試看！');
}

// ============================================================================
// Utilities & PWA Service Worker
// ============================================================================

function formatSigned(val) {
  return val > 0 ? `+${val}` : String(val);
}

function formatTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function showProgress(title, sub, pct = 0) {
  els.progressTitle.textContent = title;
  els.progressSub.textContent = sub;
  els.progressFill.style.width = `${pct}%`;
  els.progressOverlay.classList.remove('hidden');
}

function updateProgress(pct) {
  els.progressFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
}

function hideProgress() {
  els.progressOverlay.classList.add('hidden');
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, 2800);
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('SW registration skipped:', err);
    });
  }
}

init();
