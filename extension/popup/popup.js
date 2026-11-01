/**
 * Georgian Auto-Translator - Popup Script
 */

(function () {
  'use strict';

  // Language name dictionary (Strictly Georgian)
  const LANG_NAMES = {
    en: 'ინგლისური',
    ru: 'რუსული',
    tr: 'თურქული',
    de: 'გერმანული',
    fr: 'ფრანგული',
    es: 'ესპანური',
    it: 'იტალიური',
    zh: 'ჩინური',
    ja: 'იაპონური',
    ko: 'კორეული',
    ar: 'არაბული'
  };

  function getLanguageName(code) {
    if (!code) return 'უცხოური';
    const primary = code.split('-')[0].toLowerCase();
    return LANG_NAMES[primary] || 'უცხოური';
  }

  function formatThousands(num) {
    return String(num || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  function formatRateGEL(rate) {
    if (typeof rate !== 'number' || isNaN(rate)) {
      return '2,71';
    }
    const fixed = (Math.round(rate * 100) / 100).toFixed(2);
    let [intPart, decPart] = fixed.split('.');
    intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    if (decPart === '00') return intPart;
    if (decPart.endsWith('0')) decPart = decPart[0];
    return `${intPart},${decPart}`;
  }

  // DOM Elements
  const demoBadgeEl = document.getElementById('demo-badge');
  const siteStatusEl = document.getElementById('site-status');
  const mainToggleBtn = document.getElementById('main-toggle');
  const langDisplayEl = document.getElementById('lang-display');
  const priceToggleBtn = document.getElementById('price-toggle');
  const priceRateSubEl = document.getElementById('price-rate-sub');
  const alwaysChipsContainer = document.getElementById('always-chips');
  const sessionStatsTextEl = document.getElementById('session-stats-text');
  const optionsLink = document.getElementById('options-link');

  let currentHost = 'youtube.com';
  let isGeorgian = false;
  let activeTabId = null;

  function renderChips(list) {
    alwaysChipsContainer.innerHTML = '';
    if (!list || list.length === 0) {
      return;
    }
    for (const host of list) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip-item';
      chip.textContent = host;
      alwaysChipsContainer.appendChild(chip);
    }
  }

  function setToggle(btn, checked) {
    btn.setAttribute('aria-checked', checked ? 'true' : 'false');
  }

  function isToggleChecked(btn) {
    return btn.getAttribute('aria-checked') === 'true';
  }

  /**
   * DEMO FALLBACK MODE
   */
  function runDemoMode() {
    if (demoBadgeEl) {
      demoBadgeEl.textContent = 'დემო რეჟიმი';
      demoBadgeEl.style.display = 'inline-block';
    }
    if (siteStatusEl) siteStatusEl.textContent = 'youtube.com · ითარგმნა ქართულად';
    if (langDisplayEl) langDisplayEl.textContent = 'ინგლისური → ქართული';
    if (priceRateSubEl) priceRateSubEl.textContent = '1 USD = 2,71 ₾ · 24 სათის კურსი';
    if (sessionStatsTextEl) sessionStatsTextEl.textContent = 'ამ სესიაში ითარგმნა 1 240 სიტყვა';

    setToggle(mainToggleBtn, true);
    setToggle(priceToggleBtn, true);
    renderChips(['amazon.com', 'ebay.com', 'reddit.com']);

    mainToggleBtn.addEventListener('click', () => {
      const next = !isToggleChecked(mainToggleBtn);
      setToggle(mainToggleBtn, next);
      siteStatusEl.textContent = next
        ? 'youtube.com · ითარგმნა ქართულად'
        : 'youtube.com · თარგმნა გამორთულია';
    });

    priceToggleBtn.addEventListener('click', () => {
      const next = !isToggleChecked(priceToggleBtn);
      setToggle(priceToggleBtn, next);
    });
  }

  /**
   * REAL EXTENSION MODE
   */
  async function runExtensionMode() {
    // 1. Get active tab
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs[0]) {
        activeTabId = tabs[0].id;
        try {
          if (tabs[0].url) {
            currentHost = new URL(tabs[0].url).hostname.toLowerCase();
          }
        } catch (e) {
          currentHost = '';
        }
      }
    } catch (err) {
      console.warn('[GAT Popup] Active tab query error:', err);
    }

    // 2. Fetch settings, rates, stats, page:status
    let settings = { autoTranslate: true, priceConversion: true, alwaysList: [], neverList: [] };
    let rates = null;
    let stats = { session: 0, total: 0 };
    let pageStatus = null;

    try {
      const resSettings = await chrome.runtime.sendMessage({ action: 'settings:get' });
      if (resSettings) settings = resSettings;
    } catch (e) {}

    try {
      const resRates = await chrome.runtime.sendMessage({ action: 'rates:get' });
      if (resRates && resRates.rates) rates = resRates.rates;
    } catch (e) {}

    try {
      const resStats = await chrome.runtime.sendMessage({ action: 'stats:get' });
      if (resStats) stats = resStats;
    } catch (e) {}

    if (activeTabId) {
      try {
        pageStatus = await chrome.tabs.sendMessage(activeTabId, { action: 'page:status' });
      } catch (e) {
        // Content script might not be injected
      }
    }

    // 3. Update Header & Language
    isGeorgian = Boolean(pageStatus?.georgian);

    let isSiteTranslated = false;
    if (isGeorgian) {
      siteStatusEl.textContent = 'ქართული გვერდია — თარგმნა არ სჭირდება';
      langDisplayEl.textContent = 'ქართული';
      setToggle(mainToggleBtn, false);
      mainToggleBtn.setAttribute('disabled', 'true');
      mainToggleBtn.style.opacity = '0.5';
      mainToggleBtn.style.cursor = 'not-allowed';
    } else {
      const isAlways = Array.isArray(settings.alwaysList) && settings.alwaysList.includes(currentHost);
      const isNever = Array.isArray(settings.neverList) && settings.neverList.includes(currentHost);

      if (isAlways) {
        isSiteTranslated = true;
      } else if (isNever) {
        isSiteTranslated = false;
      } else if (pageStatus) {
        isSiteTranslated = Boolean(pageStatus.translated);
      } else {
        isSiteTranslated = Boolean(settings.autoTranslate);
      }

      const hostDisplay = currentHost || 'გვერდი';
      if (isSiteTranslated) {
        siteStatusEl.textContent = `${hostDisplay} · ითარგმნა ქართულად`;
      } else {
        siteStatusEl.textContent = `${hostDisplay} · თარგმნა გამორთულია`;
      }
      setToggle(mainToggleBtn, isSiteTranslated);

      const detected = pageStatus?.lang || 'en';
      const langName = getLanguageName(detected);
      langDisplayEl.textContent = `${langName} → ქართული`;
    }

    // 4. Update Price row
    const priceActive = settings.priceConversion !== false;
    setToggle(priceToggleBtn, priceActive);

    const gelRate = rates?.GEL ? formatRateGEL(rates.GEL) : '2,71';
    priceRateSubEl.textContent = `1 USD = ${gelRate} ₾ · 24 სათის კურსი`;

    // 5. Update Chips
    renderChips(settings.alwaysList || []);

    // 6. Update Stats row
    const sessionWords = stats.session || 0;
    sessionStatsTextEl.textContent = `ამ სესიაში ითარგმნა ${formatThousands(sessionWords)} სიტყვა`;

    // 7. Wire Events
    // Main Toggle (Per-site switch)
    mainToggleBtn.addEventListener('click', async () => {
      if (isGeorgian || !currentHost) return;
      const willBeOn = !isToggleChecked(mainToggleBtn);
      setToggle(mainToggleBtn, willBeOn);

      if (willBeOn) {
        siteStatusEl.textContent = `${currentHost} · ითარგმნა ქართულად`;
        await chrome.runtime.sendMessage({
          action: 'site:rule',
          data: { host: currentHost, list: 'always' }
        });
        if (activeTabId) {
          chrome.tabs.sendMessage(activeTabId, {
            action: 'page:toggle',
            data: { on: true }
          }).catch(() => {});
        }
        if (!settings.alwaysList.includes(currentHost)) {
          settings.alwaysList.push(currentHost);
          renderChips(settings.alwaysList);
        }
      } else {
        siteStatusEl.textContent = `${currentHost} · თარგმნა გამორთულია`;
        await chrome.runtime.sendMessage({
          action: 'site:rule',
          data: { host: currentHost, list: 'never' }
        });
        if (activeTabId) {
          chrome.tabs.sendMessage(activeTabId, {
            action: 'page:toggle',
            data: { on: false }
          }).catch(() => {});
        }
        settings.alwaysList = (settings.alwaysList || []).filter(h => h !== currentHost);
        renderChips(settings.alwaysList);
      }
    });

    // Price Toggle
    priceToggleBtn.addEventListener('click', async () => {
      const willBeOn = !isToggleChecked(priceToggleBtn);
      setToggle(priceToggleBtn, willBeOn);
      settings.priceConversion = willBeOn;
      await chrome.runtime.sendMessage({
        action: 'settings:save',
        data: { priceConversion: willBeOn }
      });
    });

    // Options Link
    if (optionsLink) {
      optionsLink.addEventListener('click', (e) => {
        e.preventDefault();
        if (chrome.runtime?.openOptionsPage) {
          chrome.runtime.openOptionsPage();
        } else {
          window.open(optionsLink.href);
        }
      });
    }
  }

  // Detect environment
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
    runDemoMode();
  } else {
    runExtensionMode().catch((err) => {
      console.warn('[GAT Popup] Init failed, falling back to demo mode:', err);
      runDemoMode();
    });
  }
})();
