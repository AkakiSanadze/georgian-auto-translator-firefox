/**
 * Georgian Auto-Translator - Event Page (Firefox MV3)
 */

globalThis.GAT = globalThis.GAT || {};

(function () {
  'use strict';

  const GAT = globalThis.GAT;

  // Wire message listeners
  if (typeof GAT.initMessaging === 'function') {
    GAT.initMessaging();
  }

  // Initialize extension defaults and badge on install/startup
  chrome.runtime.onInstalled.addListener(async () => {
    try {
      const res = await chrome.storage.local.get('gatSettings');
      if (!res.gatSettings) {
        await chrome.storage.local.set({ gatSettings: GAT.DEFAULT_SETTINGS });
      }
      if (chrome.action?.setBadgeBackgroundColor) {
        await chrome.action.setBadgeBackgroundColor({ color: '#7b1e3a' });
      }
    } catch (err) {
      console.warn('[GAT EventPage] onInstalled init error:', err);
    }
  });

  // Shortcut command listener: toggle-auto-translate (Alt+Shift+G)
  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'toggle-auto-translate') {
      try {
        const res = await chrome.storage.local.get('gatSettings');
        const settings = Object.assign({}, GAT.DEFAULT_SETTINGS, res.gatSettings || {});
        settings.autoTranslate = !settings.autoTranslate;
        await chrome.storage.local.set({ gatSettings: settings });

        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tabs && tabs[0] && tabs[0].id) {
          let host = '';
          try {
            if (tabs[0].url) {
              host = new URL(tabs[0].url).hostname.toLowerCase();
            }
          } catch (e) {
            // Non-standard URL
          }

          let shouldBeOn = settings.autoTranslate;
          if (host && settings.neverList && settings.neverList.includes(host)) {
            shouldBeOn = false;
          } else if (host && settings.alwaysList && settings.alwaysList.includes(host)) {
            shouldBeOn = true;
          }

          chrome.tabs.sendMessage(tabs[0].id, {
            action: 'page:toggle',
            data: { on: shouldBeOn }
          }).catch(() => {
            // Tab may not have content script running
          });
        }
      } catch (err) {
        console.warn('[GAT EventPage] Command handling error:', err);
      }
    }
  });
})();
