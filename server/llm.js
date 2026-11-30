/**
 * Single place to switch LLM providers.
 * Set LLM_PROVIDER=gemini (default). Other providers can be added here.
 */

import { GoogleGenerativeAI } from '@google/generative-ai';

const RETRY_STATUSES = new Set([429, 503]);
const BACKOFF_MS = [800, 1600];

export function scrubKey(message, key = process.env.GEMINI_API_KEY) {
  let text = String(message || 'LLM request failed.');
  if (key) {
    text = text.split(key).join('***');
  }
  return text.replace(/AIza[0-9A-Za-z_-]{20,}/g, '***');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyGeminiError(error, apiKey) {
  const raw = scrubKey(error?.message || 'Gemini request failed.', apiKey);
  const statusMatch = raw.match(/\[(\d{3})\s/);
  const status = Number(statusMatch?.[1]) || error?.status || 502;
  let message = 'Gemini request failed. Please try again.';
  if (status === 429 || /high demand|rate|quota/i.test(raw)) {
    message = 'The LLM is busy or rate-limited. Please retry shortly.';
  } else if (status === 404 || /no longer available|not found/i.test(raw)) {
    message = 'The configured Gemini model is unavailable. Update GEMINI_MODEL in server/.env.';
  } else if (status === 401 || status === 403 || /api key|permission|unauthorized/i.test(raw)) {
    message = 'Gemini rejected the API key. Check GEMINI_API_KEY in server/.env.';
  } else if (status >= 500) {
    message = 'Gemini is temporarily unavailable. Please try again.';
  }
  const err = new Error(message);
  err.status = status >= 400 ? status : 502;
  err.retryable = true;
  err.detail = raw;
  return err;
}

async function callGeminiOnce({ system, user, apiKey, modelName }) {
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: modelName,
    systemInstruction: system,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 4096,
      responseMimeType: 'application/json',
    },
  });

  const result = await model.generateContent(user);
  const text = result?.response?.text?.() ?? '';
  if (!text.trim()) {
    const err = new Error('The LLM returned an empty response.');
    err.status = 502;
    err.retryable = true;
    throw err;
  }
  return text;
}

async function generateWithGemini({ system, user }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    const err = new Error('GEMINI_API_KEY is missing. Set it in server/.env');
    err.status = 500;
    err.code = 'missing_key';
    throw err;
  }

  const modelName = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  let lastError = null;

  for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt += 1) {
    try {
      return await callGeminiOnce({ system, user, apiKey, modelName });
    } catch (error) {
      if (error.code === 'missing_key') throw error;
      const classified = error.retryable && error.status
        ? error
        : classifyGeminiError(error, apiKey);
      lastError = classified;

      const shouldBackoff =
        RETRY_STATUSES.has(classified.status) && attempt < BACKOFF_MS.length;
      if (!shouldBackoff) throw classified;

      await sleep(BACKOFF_MS[attempt]);
    }
  }

  throw lastError;
}

/**
 * Generate text from the configured provider.
 * @param {{ system: string, user: string }} params
 * @returns {Promise<string>}
 */
export async function generateText({ system, user }) {
  const provider = (process.env.LLM_PROVIDER || 'gemini').toLowerCase();

  if (provider === 'gemini') {
    return generateWithGemini({ system, user });
  }

  const err = new Error(`Unsupported LLM_PROVIDER: ${provider}. Use "gemini".`);
  err.status = 500;
  throw err;
}
