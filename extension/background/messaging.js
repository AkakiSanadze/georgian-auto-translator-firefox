/**
 * Georgian Auto-Translator - Background Messaging Router
 */

globalThis.GAT = globalThis.GAT || {};

(function () {
  'use strict';

  const GAT = globalThis.GAT;

  const DEFAULT_SETTINGS = {
    autoTranslate: true,
    priceConversion: true,
    engine: 'free',
    geminiKey: '',
    geminiModel: 'gemini-2.0-flash',
    alwaysList: [],
    neverList: []
  };

  function formatBadgeCount(num) {
    if (!num || num <= 0) return '';
    if (num > 999) {
      const k = (num / 1000).toFixed(1);
      return `${k}k`;
    }
    return String(num);
  }

  async function updateBadge(sessionWords) {
    try {
      if (chrome.action && chrome.action.setBadgeText) {
        const text = formatBadgeCount(sessionWords);
        await chrome.action.setBadgeText({ text });
        await chrome.action.setBadgeBackgroundColor({ color: '#7b1e3a' });
      }
    } catch (err) {
      // Ignore action API errors
    }
  }

  async function getSessionWords() {
    try {
      if (chrome.storage && chrome.storage.session) {
        const res = await chrome.storage.session.get('gatStatsSession');
        return res.gatStatsSession?.words || 0;
      }
    } catch (err) {
      // Session storage fallback
    }
    try {
      const res = await chrome.storage.local.get('gatStatsSession');
      return res.gatStatsSession?.words || 0;
    } catch (err) {
      return 0;
    }
  }

  async function setSessionWords(words) {
    try {
      if (chrome.storage && chrome.storage.session) {
        await chrome.storage.session.set({ gatStatsSession: { words } });
        return;
      }
    } catch (err) {
      // Fallback to local
    }
    try {
      await chrome.storage.local.set({ gatStatsSession: { words } });
    } catch (err) {
      // Storage error
    }
  }

  async function getTotalWords() {
    try {
      const res = await chrome.storage.local.get('gatStatsTotal');
      return res.gatStatsTotal?.words || 0;
    } catch (err) {
      return 0;
    }
  }

  async function setTotalWords(words) {
    try {
      await chrome.storage.local.set({ gatStatsTotal: { words } });
    } catch (err) {
      // Storage error
    }
  }

  async function handleAction(action, data) {
    switch (action) {
      case 'translate:batch': {
        const texts = data?.texts || [];
        const res = await GAT.translateBatch(texts);
        return res;
      }

      case 'rates:get': {
        const res = await GAT.getRates();
        return res;
      }

      case 'stats:add': {
        const addWords = Number(data?.words) || 0;
        const currentSession = await getSessionWords();
        const newSession = currentSession + addWords;
        await setSessionWords(newSession);

        const currentTotal = await getTotalWords();
        const newTotal = currentTotal + addWords;
        await setTotalWords(newTotal);

        await updateBadge(newSession);
        return { success: true, session: newSession, total: newTotal };
      }

      case 'stats:get': {
        const session = await getSessionWords();
        const total = await getTotalWords();
        return { session, total };
      }

      case 'stats:clear':
      case 'stats:reset': {
        await setSessionWords(0);
        await setTotalWords(0);
        await updateBadge(0);
        return { success: true, session: 0, total: 0 };
      }

      case 'settings:get': {
        const res = await chrome.storage.local.get('gatSettings');
        const settings = Object.assign({}, DEFAULT_SETTINGS, res.gatSettings || {});
        return settings;
      }

      case 'settings:save': {
        const res = await chrome.storage.local.get('gatSettings');
        const existing = Object.assign({}, DEFAULT_SETTINGS, res.gatSettings || {});
        const updated = Object.assign({}, existing, data || {});
        await chrome.storage.local.set({ gatSettings: updated });
        return { success: true, settings: updated };
      }

      case 'site:rule': {
        const { host, list } = data || {};
        if (!host) {
          return { error: 'missing host' };
        }
        const normHost = host.toLowerCase().trim();
        const res = await chrome.storage.local.get('gatSettings');
        const settings = Object.assign({}, DEFAULT_SETTINGS, res.gatSettings || {});

        settings.alwaysList = (settings.alwaysList || []).filter(h => h.toLowerCase() !== normHost);
        settings.neverList = (settings.neverList || []).filter(h => h.toLowerCase() !== normHost);

        if (list === 'always') {
          settings.alwaysList.push(normHost);
        } else if (list === 'never') {
          settings.neverList.push(normHost);
        }

        await chrome.storage.local.set({ gatSettings: settings });
        return { success: true, settings };
      }

      case 'engine:status': {
        return { engineStatus: GAT.getEngineStatus() };
      }

      default:
        return { error: 'unknown action' };
    }
  }

  function initMessaging() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      try {
        const action = message?.action;
        const data = message?.data;

        handleAction(action, data)
          .then(result => {
            sendResponse(result);
          })
          .catch(err => {
            console.error('[GAT Messaging] Action error:', err);
            sendResponse({ error: err.message || 'action error' });
          });
      } catch (err) {
        console.error('[GAT Messaging] Sync listener error:', err);
        sendResponse({ error: err.message || 'listener error' });
      }
      return true; // Keep message channel open for async response
    });
  }

  GAT.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  GAT.formatBadgeCount = formatBadgeCount;
  GAT.updateBadge = updateBadge;
  GAT.initMessaging = initMessaging;
})();
