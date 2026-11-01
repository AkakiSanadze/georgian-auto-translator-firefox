/**
 * Georgian Auto-Translator - Currency Rates Module
 */

globalThis.GAT = globalThis.GAT || {};

(function () {
  'use strict';

  const GAT = globalThis.GAT;

  const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
  const TARGET_CURRENCIES = ['USD', 'EUR', 'GBP', 'RUB', 'TRY', 'GEL'];

  /**
   * Retrieves exchange rates per 1 USD with 24h caching in chrome.storage.local.
   * @returns {Promise<{rates: Object|null, ts?: number}>}
   */
  async function getRates() {
    let cached = null;
    try {
      const res = await chrome.storage.local.get('gatRates');
      cached = res.gatRates;
      if (cached && cached.rates && cached.ts && (Date.now() - cached.ts < TTL_MS)) {
        return cached;
      }
    } catch (err) {
      console.warn('[GAT Rates] Error reading storage:', err);
    }

    // Miss or expired: fetch fresh data from open.er-api.com
    try {
      const response = await fetch('https://open.er-api.com/v6/latest/USD');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (data && data.rates) {
        const filteredRates = {};
        for (const cur of TARGET_CURRENCIES) {
          if (typeof data.rates[cur] === 'number') {
            filteredRates[cur] = data.rates[cur];
          }
        }
        if (!filteredRates.USD) {
          filteredRates.USD = 1.0;
        }
        const freshRates = {
          rates: filteredRates,
          ts: Date.now()
        };
        await chrome.storage.local.set({ gatRates: freshRates });
        return freshRates;
      }
    } catch (err) {
      console.warn('[GAT Rates] Fetch failed, falling back to cached:', err);
    }

    // Fallback to stale cached data if available
    if (cached && cached.rates) {
      return cached;
    }

    return { rates: null };
  }

  GAT.getRates = getRates;
})();
