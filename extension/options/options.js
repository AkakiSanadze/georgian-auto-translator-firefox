/**
 * Georgian Auto-Translator - Options Script
 */

(function () {
  'use strict';

  function formatThousands(num) {
    return String(num || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  function normalizeHostname(str) {
    if (!str) return '';
    let s = str.trim().toLowerCase();
    s = s.replace(/^https?:\/\//i, '');
    s = s.split('/')[0].split('?')[0].split('#')[0];
    s = s.split(':')[0];
    s = s.replace(/^\.+|\.+$/g, '').trim();
    return s;
  }

  // DOM Elements
  const demoBadgeEl = document.getElementById('demo-badge');
  const saveToastEl = document.getElementById('save-toast');
  const optAutoTranslateBtn = document.getElementById('opt-auto-translate');
  const optPriceConvBtn = document.getElementById('opt-price-conv');

  const alwaysInput = document.getElementById('always-input');
  const alwaysAddBtn = document.getElementById('always-add-btn');
  const alwaysChipsList = document.getElementById('always-chips-list');

  const neverInput = document.getElementById('never-input');
  const neverAddBtn = document.getElementById('never-add-btn');
  const neverChipsList = document.getElementById('never-chips-list');

  const engineFreeRadio = document.getElementById('engine-free');
  const engineGeminiRadio = document.getElementById('engine-gemini');
  const geminiDetailsBox = document.getElementById('gemini-details-box');
  const geminiKeyInput = document.getElementById('gemini-key-input');
  const toggleKeyVisibilityBtn = document.getElementById('toggle-key-visibility');
  const geminiModelInput = document.getElementById('gemini-model-input');

  const totalWordsDisplay = document.getElementById('total-words-display');
  const clearStatsBtn = document.getElementById('clear-stats-btn');

  let toastTimer = null;
  function triggerSaveToast() {
    if (!saveToastEl) return;
    saveToastEl.textContent = 'ცვლილებები შენახულია';
    saveToastEl.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      saveToastEl.classList.remove('visible');
    }, 1500);
  }

  function setToggleState(btn, checked) {
    btn.setAttribute('aria-checked', checked ? 'true' : 'false');
  }

  function getToggleState(btn) {
    return btn.getAttribute('aria-checked') === 'true';
  }

  let state = {
    autoTranslate: true,
    priceConversion: true,
    engine: 'free',
    geminiKey: '',
    geminiModel: 'gemini-2.0-flash',
    alwaysList: [],
    neverList: []
  };

  function renderChipList(container, list, onRemove) {
    container.innerHTML = '';
    for (const host of list) {
      const tag = document.createElement('span');
      tag.className = 'chip-tag';

      const text = document.createElement('span');
      text.textContent = host;

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'chip-remove-btn';
      removeBtn.textContent = '✕';
      removeBtn.setAttribute('aria-label', `წაშლა: ${host}`);
      removeBtn.addEventListener('click', () => {
        onRemove(host);
      });

      tag.appendChild(text);
      tag.appendChild(removeBtn);
      container.appendChild(tag);
    }
  }

  function updateEngineVisibility(engine) {
    if (engine === 'gemini') {
      geminiDetailsBox.style.display = 'flex';
      engineGeminiRadio.checked = true;
    } else {
      geminiDetailsBox.style.display = 'none';
      engineFreeRadio.checked = true;
    }
  }

  /**
   * Save settings to storage and trigger toast
   */
  async function persistSettings() {
    triggerSaveToast();
    if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
      try {
        await chrome.runtime.sendMessage({
          action: 'settings:save',
          data: state
        });
      } catch (err) {
        console.warn('[GAT Options] Error saving settings:', err);
      }
    }
  }

  function attachEventHandlers() {
    // 1. Toggles
    optAutoTranslateBtn.addEventListener('click', () => {
      const next = !getToggleState(optAutoTranslateBtn);
      setToggleState(optAutoTranslateBtn, next);
      state.autoTranslate = next;
      persistSettings();
    });

    optPriceConvBtn.addEventListener('click', () => {
      const next = !getToggleState(optPriceConvBtn);
      setToggleState(optPriceConvBtn, next);
      state.priceConversion = next;
      persistSettings();
    });

    // 2. Always List
    function addAlways() {
      const host = normalizeHostname(alwaysInput.value);
      if (host && !state.alwaysList.includes(host)) {
        state.alwaysList.push(host);
        state.neverList = state.neverList.filter(h => h !== host);
        alwaysInput.value = '';
        renderAllChips();
        persistSettings();
      }
    }

    alwaysAddBtn.addEventListener('click', addAlways);
    alwaysInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addAlways();
      }
    });

    // 3. Never List
    function addNever() {
      const host = normalizeHostname(neverInput.value);
      if (host && !state.neverList.includes(host)) {
        state.neverList.push(host);
        state.alwaysList = state.alwaysList.filter(h => h !== host);
        neverInput.value = '';
        renderAllChips();
        persistSettings();
      }
    }

    neverAddBtn.addEventListener('click', addNever);
    neverInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addNever();
      }
    });

    // 4. Engine radios
    engineFreeRadio.addEventListener('change', () => {
      if (engineFreeRadio.checked) {
        state.engine = 'free';
        updateEngineVisibility('free');
        persistSettings();
      }
    });

    engineGeminiRadio.addEventListener('change', () => {
      if (engineGeminiRadio.checked) {
        state.engine = 'gemini';
        updateEngineVisibility('gemini');
        persistSettings();
      }
    });

    // Gemini API Key & Model inputs
    geminiKeyInput.addEventListener('change', () => {
      state.geminiKey = geminiKeyInput.value.trim();
      persistSettings();
    });

    toggleKeyVisibilityBtn.addEventListener('click', () => {
      if (geminiKeyInput.type === 'password') {
        geminiKeyInput.type = 'text';
      } else {
        geminiKeyInput.type = 'password';
      }
    });

    geminiModelInput.addEventListener('change', () => {
      state.geminiModel = geminiModelInput.value.trim() || 'gemini-2.0-flash';
      persistSettings();
    });

    // 5. Clear stats
    clearStatsBtn.addEventListener('click', async () => {
      totalWordsDisplay.textContent = '0';
      triggerSaveToast();
      if (typeof chrome !== 'undefined' && chrome.runtime?.id) {
        try {
          await chrome.runtime.sendMessage({ action: 'stats:clear' });
        } catch (err) {
          console.warn('[GAT Options] Error clearing stats:', err);
        }
      }
    });
  }

  function renderAllChips() {
    renderChipList(alwaysChipsList, state.alwaysList, (host) => {
      state.alwaysList = state.alwaysList.filter(h => h !== host);
      renderAllChips();
      persistSettings();
    });

    renderChipList(neverChipsList, state.neverList, (host) => {
      state.neverList = state.neverList.filter(h => h !== host);
      renderAllChips();
      persistSettings();
    });
  }

  /**
   * DEMO FALLBACK
   */
  function initDemoMode() {
    if (demoBadgeEl) demoBadgeEl.style.display = 'inline-block';
    state = {
      autoTranslate: true,
      priceConversion: true,
      engine: 'free',
      geminiKey: '',
      geminiModel: 'gemini-2.0-flash',
      alwaysList: ['amazon.com', 'ebay.com'],
      neverList: ['facebook.com']
    };

    setToggleState(optAutoTranslateBtn, state.autoTranslate);
    setToggleState(optPriceConvBtn, state.priceConversion);
    updateEngineVisibility(state.engine);
    geminiModelInput.value = state.geminiModel;
    totalWordsDisplay.textContent = formatThousands(12450);

    renderAllChips();
    attachEventHandlers();
  }

  /**
   * REAL EXTENSION INITIALIZATION
   */
  async function initExtensionMode() {
    try {
      const res = await chrome.runtime.sendMessage({ action: 'settings:get' });
      if (res) {
        state = Object.assign(state, res);
      }
    } catch (e) {
      console.warn('[GAT Options] Could not load settings:', e);
    }

    setToggleState(optAutoTranslateBtn, state.autoTranslate !== false);
    setToggleState(optPriceConvBtn, state.priceConversion !== false);
    updateEngineVisibility(state.engine || 'free');

    geminiKeyInput.value = state.geminiKey || '';
    geminiModelInput.value = state.geminiModel || 'gemini-2.0-flash';

    renderAllChips();

    // Load stats
    try {
      const statsRes = await chrome.runtime.sendMessage({ action: 'stats:get' });
      if (statsRes && typeof statsRes.total === 'number') {
        totalWordsDisplay.textContent = formatThousands(statsRes.total);
      }
    } catch (e) {
      console.warn('[GAT Options] Could not load stats:', e);
    }

    attachEventHandlers();
  }

  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
    initDemoMode();
  } else {
    initExtensionMode().catch((err) => {
      console.warn('[GAT Options] Init failed, falling back to demo mode:', err);
      initDemoMode();
    });
  }
})();
