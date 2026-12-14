/**
 * ESM 包装层
 *
 * prompt-builder.js 是 UMD 风格（CommonJS + 全局），
 * Service Worker 需要 ESM，所以用这层转一下。
 */

import './prompt-builder.js';

const api = globalThis.KitPromptBuilder;

if (!api) {
  throw new Error('[kit] prompt-builder.js 未正确加载');
}

export const buildPrompt = api.buildPrompt;
export const buildSystemPrompt = api.buildSystemPrompt;
export const buildUserPrompt = api.buildUserPrompt;
export const analyzeResult = api.analyzeResult;
export const loadKitFromDisk = api.loadKitFromDisk;
export const validateKit = api.validateKit;
export const KIT_VERSION = api.KIT_VERSION;

export default api;
