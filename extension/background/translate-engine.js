/**
 * Georgian Auto-Translator - Translation Engine Module
 */

globalThis.GAT = globalThis.GAT || {};

(function () {
  'use strict';

  const GAT = globalThis.GAT;

  let engineStatus = 'ok';

  function getEngineStatus() {
    return engineStatus;
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Splits text into chunks <= maxLen on sentence boundaries (. , ! , ? , \n),
   * rejoining chunks with spaces later.
   */
  function splitTextOnSentences(text, maxLen = 1400) {
    if (!text || text.length <= maxLen) {
      return [text];
    }

    const chunks = [];
    let remaining = text;

    while (remaining.length > maxLen) {
      const windowText = remaining.slice(0, maxLen);
      let splitIndex = -1;

      // Search for the last sentence boundary (. , ! , ? , \n)
      const matches = [...windowText.matchAll(/([.!?]\s|\n)/g)];
      if (matches.length > 0) {
        const last = matches[matches.length - 1];
        splitIndex = last.index + last[0].length;
      }

      if (splitIndex <= 0) {
        // Fallback: look for space
        splitIndex = windowText.lastIndexOf(' ');
      }

      if (splitIndex <= 0) {
        // Hard boundary fallback
        splitIndex = maxLen;
      }

      const chunk = remaining.slice(0, splitIndex).trim();
      if (chunk) {
        chunks.push(chunk);
      }
      remaining = remaining.slice(splitIndex).trim();
    }

    if (remaining.length > 0) {
      chunks.push(remaining);
    }

    return chunks;
  }

  /**
   * Free Google Translate engine single-chunk request with retries.
   */
  async function fetchFreeSingleChunk(chunk) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=ka&dt=t&q=${encodeURIComponent(chunk)}`;
    const retryDelays = [400, 1200];

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const response = await fetch(url);
        if (response.ok) {
          const data = await response.json();
          const translated = (data[0] || []).map(segment => segment[0] || '').join('');
          const detectedLang = data[2] || null;
          engineStatus = 'ok';
          return { translated, detectedLang };
        }

        if (response.status === 429) {
          if (attempt < retryDelays.length) {
            await sleep(retryDelays[attempt]);
            continue;
          }
          engineStatus = 'limited';
          throw new Error('429 Too Many Requests');
        }

        if (response.status >= 500) {
          if (attempt < retryDelays.length) {
            await sleep(retryDelays[attempt]);
            continue;
          }
          engineStatus = 'error';
          throw new Error(`Server error HTTP ${response.status}`);
        }

        // Other 4xx client errors
        throw new Error(`HTTP ${response.status}`);
      } catch (err) {
        if (attempt < retryDelays.length && (err.name === 'TypeError' || err.message?.includes('fetch'))) {
          await sleep(retryDelays[attempt]);
          continue;
        }
        if (attempt >= retryDelays.length) {
          if (engineStatus !== 'limited') {
            engineStatus = 'error';
          }
        }
        throw err;
      }
    }
  }

  /**
   * Fallback free engine — clients5 dict-chrome-ex endpoint (resilient to gtx 429 rate limits).
   * Response shape: [[ "translation", "sl" ]].
   */
  async function fetchDictExSingleChunk(chunk) {
    const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=ka&q=${encodeURIComponent(chunk)}`;
    const retryDelays = [500, 1500];

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const response = await fetch(url);
        if (response.ok) {
          const data = await response.json();
          if (!Array.isArray(data) || data.length === 0) {
            throw new Error('Unexpected dict-chrome-ex response');
          }
          const translated = data.map(seg => (Array.isArray(seg) ? seg[0] : seg) || '').join('');
          const detectedLang = (Array.isArray(data[0]) && data[0][1]) || null;
          return { translated, detectedLang };
        }
        if (attempt < retryDelays.length) {
          await sleep(retryDelays[attempt]);
          continue;
        }
        throw new Error(`dict-chrome-ex HTTP ${response.status}`);
      } catch (err) {
        if (attempt < retryDelays.length && (err.name === 'TypeError' || String(err.message || '').includes('HTTP'))) {
          await sleep(retryDelays[attempt]);
          continue;
        }
        throw err;
      }
    }
  }

  /**
   * Free engine translation of arbitrary length text.
   */
  async function translateFree(text) {
    if (!text || !text.trim()) {
      return { translated: text, detectedLang: null };
    }

    const chunks = splitTextOnSentences(text, 1400);
    const translatedChunks = [];
    let detected = null;

    for (const chunk of chunks) {
      let result;
      try {
        result = await fetchFreeSingleChunk(chunk);
      } catch (gtxErr) {
        // Primary gtx endpoint failed (429 / blocked) — fall back to dict-chrome-ex
        result = await fetchDictExSingleChunk(chunk);
        engineStatus = 'ok';
      }
      translatedChunks.push(result.translated);
      if (!detected && result.detectedLang) {
        detected = result.detectedLang;
      }
    }

    return {
      translated: translatedChunks.join(' '),
      detectedLang: detected
    };
  }

  /**
   * Gemini API translation.
   */
  async function translateGemini(text, apiKey, model) {
    if (!apiKey) {
      throw new Error('Missing Gemini API key');
    }

    const selectedModel = model || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(selectedModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body = {
      contents: [
        {
          parts: [
            {
              text: 'თარგმე ქართულად. დააბრუნე მხოლოდ თარგმანი:\n\n' + text
            }
          ]
        }
      ]
    };

    const retryDelays = [400, 1200];
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });

        if (response.ok) {
          const data = await response.json();
          const candText = data.candidates?.[0]?.content?.parts?.[0]?.text;
          if (typeof candText === 'string') {
            engineStatus = 'ok';
            return { translated: candText.trim(), detectedLang: null };
          }
          throw new Error('Invalid candidate payload');
        }

        if (response.status === 429) {
          if (attempt < retryDelays.length) {
            await sleep(retryDelays[attempt]);
            continue;
          }
          engineStatus = 'limited';
          throw new Error('429 Too Many Requests');
        }

        if (response.status >= 500) {
          if (attempt < retryDelays.length) {
            await sleep(retryDelays[attempt]);
            continue;
          }
          engineStatus = 'error';
          throw new Error(`Server error HTTP ${response.status}`);
        }

        throw new Error(`HTTP ${response.status}`);
      } catch (err) {
        if (attempt < retryDelays.length && (err.name === 'TypeError' || err.message?.includes('fetch'))) {
          await sleep(retryDelays[attempt]);
          continue;
        }
        throw err;
      }
    }
  }

  /**
   * Translate a single text item using the configured engine, with Gemini fallback to Free.
   */
  async function translateSingleItem(text, settings) {
    if (!text || !text.trim()) {
      return { translated: text, detectedLang: null };
    }

    if (settings.engine === 'gemini' && settings.geminiKey) {
      try {
        return await translateGemini(text, settings.geminiKey, settings.geminiModel);
      } catch (err) {
        // Silently fall back to the free engine
        try {
          return await translateFree(text);
        } catch (freeErr) {
          return { translated: null, detectedLang: null };
        }
      }
    }

    try {
      return await translateFree(text);
    } catch (err) {
      // Both endpoints exhausted — report failure (content script keeps the original)
      return { translated: null, detectedLang: null };
    }
  }

  /**
   * Translates a batch of texts with concurrency pool of 6.
   * @param {string[]} texts
   * @returns {Promise<{translations: string[], sl: string|null, engineStatus: string}>}
   */
  async function translateBatch(texts) {
    if (!Array.isArray(texts) || texts.length === 0) {
      return { translations: [], sl: null, engineStatus };
    }

    // Load current settings
    let settings = { engine: 'free' };
    try {
      const res = await chrome.storage.local.get('gatSettings');
      if (res && res.gatSettings) {
        settings = res.gatSettings;
      }
    } catch (err) {
      console.warn('[GAT Translate] Could not read settings:', err);
    }

    const results = new Array(texts.length);
    let detectedSl = null;
    let nextIndex = 0;
    const poolLimit = 6;

    async function worker() {
      while (nextIndex < texts.length) {
        const idx = nextIndex++;
        const item = texts[idx];
        const res = await translateSingleItem(item, settings);
        results[idx] = res.translated;
        if (!detectedSl && res.detectedLang) {
          detectedSl = res.detectedLang;
        }
      }
    }

    const workers = [];
    const workerCount = Math.min(poolLimit, texts.length);
    for (let i = 0; i < workerCount; i++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    return {
      translations: results,
      sl: detectedSl,
      engineStatus
    };
  }

  GAT.getEngineStatus = getEngineStatus;
  GAT.translateBatch = translateBatch;
})();
