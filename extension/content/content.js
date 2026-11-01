/**
 * Georgian Auto-Translator - Content Script
 * HARD RULES: No import statements. No direct fetch().
 * Guard everything so a missing API never throws uncaught.
 */

(function () {
  'use strict';

  // State variables
  let isGeorgianPage = false;
  let detectedPageLang = null;
  let isTranslating = false;
  let pageTranslatedWords = 0;
  let cachedRates = null;
  let origDocumentTitle = null;
  let mutationObserver = null;
  let mutationDebounceTimer = null;

  // Track original text for nodes
  const translatedNodesRegistry = [];

  // Excluded container tags
  const EXCLUDED_TAGS = new Set([
    'SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA', 'INPUT', 'NOSCRIPT', 'SVG'
  ]);

  // Translatable container tags
  const TRANSLATABLE_TAGS = new Set([
    'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'TD', 'TH',
    'SPAN', 'A', 'STRONG', 'EM', 'BLOCKQUOTE', 'FIGCAPTION', 'BUTTON', 'LABEL'
  ]);

  /**
   * 1. Detect page language
   */
  function detectLanguage() {
    try {
      const htmlLang = (document.documentElement.lang || '').split('-')[0].trim().toLowerCase();
      if (htmlLang) {
        return htmlLang;
      }

      // Sample up to 2000 chars of body text
      const sample = (document.body ? (document.body.innerText || document.body.textContent || '') : '').slice(0, 2000);
      let geoCount = 0;
      let latCount = 0;
      let cyrCount = 0;

      for (let i = 0; i < sample.length; i++) {
        const code = sample.charCodeAt(i);
        if ((code >= 0x10A0 && code <= 0x10FF) || (code >= 0x2D00 && code <= 0x2D2F)) {
          geoCount++;
        } else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
          latCount++;
        } else if (code >= 0x0400 && code <= 0x04FF) {
          cyrCount++;
        }
      }

      if (geoCount > latCount && geoCount > cyrCount && geoCount > 5) {
        return 'ka';
      }
      if (cyrCount > latCount && cyrCount > geoCount && cyrCount > 5) {
        return 'ru';
      }
      if (latCount > 5) {
        return 'en';
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Safe sendMessage wrapper
   */
  function sendBackgroundMessage(msg) {
    return new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.sendMessage) {
          return resolve(null);
        }
        chrome.runtime.sendMessage(msg, (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
          } else {
            resolve(response);
          }
        });
      } catch (err) {
        resolve(null);
      }
    });
  }

  /**
   * Fetch exchange rates via background
   */
  async function getExchangeRates() {
    if (cachedRates) {
      return cachedRates;
    }
    const res = await sendBackgroundMessage({ action: 'rates:get' });
    if (res && res.rates) {
      cachedRates = res.rates;
      return cachedRates;
    }
    return null;
  }

  /**
   * Map currency symbol/code to 3-letter currency code
   */
  function normalizeCurrency(symbol) {
    const s = symbol.trim().toUpperCase();
    if (s === '$' || s === 'US$' || s === 'USD') return 'USD';
    if (s === '€' || s === 'EUR') return 'EUR';
    if (s === '£' || s === 'GBP') return 'GBP';
    if (s === '₽' || s === 'RUB') return 'RUB';
    if (s === '₺' || s === 'TL' || s === 'TRY') return 'TRY';
    return null;
  }

  /**
   * Parse amounts like 199.99, 1,299.99, 1.299,99, 1 299
   */
  function parsePriceAmount(numStr) {
    let s = numStr.trim().replace(/\s+/g, '');
    if (s.includes('.') && s.includes(',')) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        // European: 1.299,99
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        // US: 1,299.99
        s = s.replace(/,/g, '');
      }
    } else if (s.includes(',')) {
      if (/,\d{1,2}$/.test(s)) {
        s = s.replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    }
    const val = parseFloat(s);
    return isNaN(val) ? null : val;
  }

  /**
   * Georgian formatting for GEL: space thousands, comma decimal, max 2 decimals
   */
  function formatGEL(val) {
    const rounded = Math.round(val * 100) / 100;
    const fixed = rounded.toFixed(2);
    let [intPart, decPart] = fixed.split('.');
    intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    if (decPart === '00') return intPart;
    if (decPart.endsWith('0')) decPart = decPart[0];
    return `${intPart},${decPart}`;
  }

  /**
   * Check if an element or its ancestor is excluded
   */
  function isExcludedNode(node) {
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el) return true;
    if (EXCLUDED_TAGS.has(el.tagName)) return true;
    if (el.isContentEditable || el.closest('[contenteditable]')) return true;
    if (el.closest('script, style, code, pre, textarea, input, noscript, svg')) return true;
    return false;
  }

  /**
   * 4. PRICE PASS
   */
  async function runPricePass(root = document.body) {
    if (!root) return;
    const rates = await getExchangeRates();
    if (!rates || !rates.GEL) return;

    // Currency regex covering $, US$, €, £, ₽, ₺, TL, TRY, USD, EUR, GBP, RUB
    // Explicitly skips A$, AU$, C$, CA$
    const priceRegex = /(?:(?<![A-Za-z0-9])(?<!AU|CA|A|C)(US\$|\$|€|£|₽|₺|USD|EUR|GBP|RUB|TRY|TL)\s*([0-9]{1,3}(?:[ ,.][0-9]{3})*(?:[.,][0-9]{1,2})?|[0-9]+(?:[.,][0-9]{1,2})?)|(?<![A-Za-z0-9])([0-9]{1,3}(?:[ ,.][0-9]{3})*(?:[.,][0-9]{1,2})?|[0-9]+(?:[.,][0-9]{1,2})?)\s*(US\$|\$|€|£|₽|₺|USD|EUR|GBP|RUB|TRY|TL)(?![A-Za-z0-9]))/gi;

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (isExcludedNode(node)) return NodeFilter.FILTER_REJECT;
          const parent = node.parentElement;
          if (parent && parent.closest('[data-gat-price="1"]')) return NodeFilter.FILTER_REJECT;
          if (!node.textContent || !node.textContent.trim()) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const nodesToProcess = [];
    let current;
    while ((current = walker.nextNode())) {
      nodesToProcess.push(current);
    }

    for (const textNode of nodesToProcess) {
      const text = textNode.textContent;
      if (!text || text.includes('₾')) continue;

      priceRegex.lastIndex = 0;
      let hasMatch = false;

      const newText = text.replace(priceRegex, (match, prefixSym, prefixNum, suffixNum, suffixSym) => {
        const symbol = prefixSym || suffixSym;
        const numStr = prefixNum || suffixNum;
        if (!symbol || !numStr) return match;

        const curCode = normalizeCurrency(symbol);
        if (!curCode) return match;

        const amount = parsePriceAmount(numStr);
        if (amount === null || amount <= 0) return match;

        const curRate = curCode === 'USD' ? 1.0 : rates[curCode];
        if (!curRate) return match;

        const gelValue = (amount * rates.GEL) / curRate;
        const formattedGel = formatGEL(gelValue);
        hasMatch = true;

        return `${match} (≈ ${formattedGel} ₾)`;
      });

      if (hasMatch && textNode.parentElement) {
        textNode.textContent = newText;
        textNode.parentElement.setAttribute('data-gat-price', '1');
      }
    }
  }

  /**
   * Helper: check if element is leaf div
   */
  function isLeafDiv(el) {
    return el.tagName === 'DIV' && el.children.length === 0;
  }

  /**
   * Check if element is in/near viewport (rootMargin 200px)
   */
  function isInViewport(el) {
    try {
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || document.documentElement.clientHeight;
      const vw = window.innerWidth || document.documentElement.clientWidth;
      return (
        rect.bottom >= -200 &&
        rect.top <= vh + 200 &&
        rect.right >= -200 &&
        rect.left <= vw + 200
      );
    } catch (e) {
      return false;
    }
  }

  /**
   * 5. TRANSLATION PASS
   */
  async function runTranslationPass(root = document.body) {
    if (!root) return;

    // Translate document.title once
    if (!origDocumentTitle && document.title && document.title.trim().length >= 3) {
      origDocumentTitle = document.title;
      sendBackgroundMessage({
        action: 'translate:batch',
        data: { texts: [document.title], pageLang: detectedPageLang }
      }).then((res) => {
        if (res && res.translations && res.translations[0]) {
          document.title = res.translations[0];
        }
      });
    }

    // Collect translatable text nodes
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (isExcludedNode(node)) return NodeFilter.FILTER_REJECT;
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest('[data-gat-translated="1"]')) return NodeFilter.FILTER_REJECT;

          const tagName = parent.tagName;
          const isAllowedTag = TRANSLATABLE_TAGS.has(tagName) || isLeafDiv(parent);
          if (!isAllowedTag) return NodeFilter.FILTER_SKIP;

          const text = node.textContent || '';
          const trimmed = text.trim();
          if (trimmed.length < 3) return NodeFilter.FILTER_REJECT;

          // Must have at least 3 letters
          const letters = trimmed.match(/[\p{L}]/gu);
          if (!letters || letters.length < 3) return NodeFilter.FILTER_REJECT;

          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const viewportItems = [];
    const nonViewportItems = [];
    let textNode;

    while ((textNode = walker.nextNode())) {
      const parent = textNode.parentElement;
      const rawText = textNode.textContent;
      const trimmed = rawText.trim();
      const item = {
        node: textNode,
        parent: parent,
        rawText: rawText,
        trimmed: trimmed
      };

      if (isInViewport(parent)) {
        viewportItems.push(item);
      } else {
        nonViewportItems.push(item);
      }
    }

    // Two-phase priority: viewport first, then queue
    const allItems = [...viewportItems, ...nonViewportItems];
    if (allItems.length === 0) return;

    // Send in batches of max 40 in DOM order
    const BATCH_SIZE = 40;
    for (let i = 0; i < allItems.length; i += BATCH_SIZE) {
      if (!isTranslating) break;

      const batch = allItems.slice(i, i + BATCH_SIZE);
      const texts = batch.map((item) => item.trimmed);

      const response = await sendBackgroundMessage({
        action: 'translate:batch',
        data: { texts, pageLang: detectedPageLang }
      });

      if (response && Array.isArray(response.translations)) {
        let batchWords = 0;

        for (let j = 0; j < batch.length; j++) {
          const item = batch[j];
          const translation = response.translations[j];

          if (translation && item.node.isConnected) {
            // Preserve leading/trailing whitespace
            const leadingWs = item.rawText.match(/^\s*/)[0];
            const trailingWs = item.rawText.match(/\s*$/)[0];

            // Store original in data-gat-orig and in registry
            if (!item.parent.hasAttribute('data-gat-orig')) {
              item.parent.setAttribute('data-gat-orig', item.rawText);
            }
            item.parent.setAttribute('data-gat-translated', '1');

            translatedNodesRegistry.push({
              node: item.node,
              parent: item.parent,
              orig: item.rawText
            });

            item.node.textContent = leadingWs + translation + trailingWs;

            // Track words
            const wordsInItem = item.trimmed.split(/\s+/).filter(Boolean).length;
            batchWords += wordsInItem;
          }
        }

        if (batchWords > 0) {
          pageTranslatedWords += batchWords;
          sendBackgroundMessage({
            action: 'stats:add',
            data: { words: batchWords }
          });
        }
      }
    }
  }

  /**
   * Run both passes: Price pass first, then Translation pass
   */
  async function startFullTranslation(root = document.body) {
    if (isGeorgianPage) return;
    try {
      await runPricePass(root);
      await runTranslationPass(root);
    } catch (err) {
      console.warn('[GAT Content] Translation pass error:', err);
    }
  }

  /**
   * Restore all originals
   */
  function restoreAllOriginals() {
    isTranslating = false;

    // Stop mutation observer
    if (mutationObserver) {
      mutationObserver.disconnect();
    }
    if (mutationDebounceTimer) {
      clearTimeout(mutationDebounceTimer);
    }

    // 1. Restore from in-memory registry
    for (const item of translatedNodesRegistry) {
      try {
        if (item.node && item.node.isConnected) {
          item.node.textContent = item.orig;
        }
      } catch (e) {
        // Node might be detached
      }
    }
    translatedNodesRegistry.length = 0;

    // 2. Restore any remaining elements with data-gat-orig and clear marks
    try {
      document.querySelectorAll('[data-gat-orig]').forEach((el) => {
        const orig = el.getAttribute('data-gat-orig');
        if (orig && el.childNodes.length <= 1) {
          el.textContent = orig;
        }
        el.removeAttribute('data-gat-orig');
        el.removeAttribute('data-gat-translated');
      });

      document.querySelectorAll('[data-gat-translated]').forEach((el) => {
        el.removeAttribute('data-gat-translated');
      });

      // 3. Remove appended price strings from data-gat-price nodes
      document.querySelectorAll('[data-gat-price]').forEach((el) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          node.textContent = node.textContent.replace(/\s*\(≈\s*[\d\s]+(?:,\d+)?\s*₾\)/g, '');
        }
        el.removeAttribute('data-gat-price');
      });

      // 4. Restore document.title
      if (origDocumentTitle) {
        document.title = origDocumentTitle;
        origDocumentTitle = null;
      }
    } catch (err) {
      console.warn('[GAT Content] Restore error:', err);
    }
  }

  /**
   * 7. Setup MutationObserver for dynamic content (SPA / infinite scroll)
   */
  function setupMutationObserver() {
    if (mutationObserver) {
      mutationObserver.disconnect();
    }

    mutationObserver = new MutationObserver((mutations) => {
      if (!isTranslating) return;

      if (mutationDebounceTimer) {
        clearTimeout(mutationDebounceTimer);
      }

      mutationDebounceTimer = setTimeout(() => {
        for (const mut of mutations) {
          for (const added of mut.addedNodes) {
            if (added.nodeType === Node.ELEMENT_NODE && !isExcludedNode(added)) {
              startFullTranslation(added);
            }
          }
        }
      }, 300);
    });

    if (document.body) {
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: false
      });
    }
  }

  /**
   * 8. Message Handler
   */
  try {
    if (chrome?.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        try {
          const action = message?.action;
          const data = message?.data;

          if (action === 'page:status') {
            sendResponse({
              georgian: isGeorgianPage,
              lang: detectedPageLang,
              translated: isTranslating,
              words: pageTranslatedWords
            });
            return true;
          }

          if (action === 'page:toggle') {
            const shouldBeOn = Boolean(data?.on);
            if (shouldBeOn) {
              if (!isTranslating && !isGeorgianPage) {
                isTranslating = true;
                setupMutationObserver();
                startFullTranslation().then(() => {
                  sendResponse({ success: true, translated: true });
                });
                return true;
              }
              sendResponse({ success: true, translated: isTranslating });
              return true;
            } else {
              restoreAllOriginals();
              sendResponse({ success: true, translated: false });
              return true;
            }
          }

          sendResponse({ error: 'unknown action' });
        } catch (err) {
          console.error('[GAT Content] Listener error:', err);
          sendResponse({ error: err.message });
        }
        return true;
      });
    }
  } catch (err) {
    console.warn('[GAT Content] Failed to attach message listener:', err);
  }

  /**
   * Initialize on page load
   */
  async function init() {
    try {
      detectedPageLang = detectLanguage();
      if (detectedPageLang === 'ka') {
        isGeorgianPage = true;
        return; // Page is already Georgian
      }

      // Check settings via storage
      let settings = { autoTranslate: true, priceConversion: true, alwaysList: [], neverList: [] };
      try {
        if (chrome?.storage?.local) {
          const res = await chrome.storage.local.get('gatSettings');
          if (res && res.gatSettings) {
            settings = Object.assign(settings, res.gatSettings);
          }
        }
      } catch (e) {
        // Fallback to defaults
      }

      const host = location.hostname.toLowerCase();
      let shouldTranslate = Boolean(settings.autoTranslate);

      if (Array.isArray(settings.neverList) && settings.neverList.includes(host)) {
        shouldTranslate = false;
      } else if (Array.isArray(settings.alwaysList) && settings.alwaysList.includes(host)) {
        shouldTranslate = true;
      }

      if (shouldTranslate) {
        isTranslating = true;
        setupMutationObserver();
        await startFullTranslation();
      }
    } catch (err) {
      console.warn('[GAT Content] Init error:', err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
