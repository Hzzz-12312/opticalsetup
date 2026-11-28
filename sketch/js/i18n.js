// SPDX-FileCopyrightText: 2026 Luca Genchi and contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Interface language for the workbench.
//
// English is the canonical key-space and the fallback: every string this app
// shows is written in English where it is produced, and Chinese is an overlay
// resolved at paint time. Nothing here mutates the component registry, the
// scene format, or an exported figure -- a saved setup stores component types,
// never their displayed names, so switching language cannot change what a
// sketch means or what it opens as.
//
// The module is Node-safe on purpose: test/module-load-order.test.js imports
// the physics modules in a bare Node process, and several suites import this
// one too. With no `document` or `localStorage`, it answers in English and
// every translation falls back to the English literal the caller passed.

import { zh } from './i18n/zh.js';

export const LOCALE_STORAGE_KEY = 'opticalsetup-locale';
export const SUPPORTED_LOCALES = Object.freeze(['en', 'zh']);

const DICTIONARIES = Object.freeze({ zh });

let currentLocale = 'en';
const listeners = new Set();
// English originals, kept per element and property so switching back to
// English restores exactly what the markup shipped with.
const originals = new WeakMap();

// Attributes mirrored by mountStatic(): [marker attribute, DOM property to set].
const STATIC_MARKERS = Object.freeze([
  ['data-i18n', 'textContent'],
  ['data-i18n-html', 'innerHTML'],
  ['data-i18n-title', 'title'],
  ['data-i18n-aria-label', 'aria-label'],
  ['data-i18n-placeholder', 'placeholder'],
  ['data-i18n-aria-pressed-label', 'aria-label'],
]);

/** Map a BCP 47 tag ("zh-CN", "en_US", "de") to a supported locale, or null. */
export function normalizeLocale(value) {
  const tag = String(value ?? '').trim().toLowerCase().replace(/_/g, '-');
  if (!tag) return null;
  if (tag === 'zh' || tag.startsWith('zh-')) return 'zh';
  if (tag === 'en' || tag.startsWith('en-')) return 'en';
  return null;
}

// A saved choice takes precedence over the workbench's Chinese default.
export function resolveLocale(stored) {
  return normalizeLocale(stored) ?? 'zh';
}

export function getLocale() {
  return currentLocale;
}

/** The translation for `key` in `locale`, or undefined so callers can fall back. */
export function t(key, locale = currentLocale) {
  if (!key) return undefined;
  const dictionary = DICTIONARIES[locale];
  const value = dictionary && dictionary[key];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Translate `key`, falling back to the English literal the caller already has.
 * Placeholders like {count} are filled from `params`.
 */
export function tf(key, english, params) {
  const template = t(key) ?? english;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => (
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  ));
}

export function htmlLang(locale = currentLocale) {
  return locale === 'zh' ? 'zh-CN' : 'en';
}

export function readStoredLocale(storage) {
  try {
    return normalizeLocale(storage?.getItem(LOCALE_STORAGE_KEY));
  } catch (_) {
    return null;
  }
}

export function writeStoredLocale(storage, locale) {
  try {
    storage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch (_) { /* keep the in-page choice */ }
}

/** Remember the English original of one property the first time it is touched. */
function rememberOriginal(element, property, text) {
  let snapshot = originals.get(element);
  if (!snapshot) {
    snapshot = new Map();
    originals.set(element, snapshot);
  }
  if (!snapshot.has(property)) snapshot.set(property, text);
  return snapshot;
}

/** Read the property a marker writes to, for the snapshot. */
function originalText(element, property) {
  if (property === 'innerHTML') return element.innerHTML;
  if (property === 'textContent') return element.textContent;
  return element.getAttribute(property) ?? '';
}

/**
 * Apply the static translations marked up in `root`, or restore the English
 * originals when `locale` is English. Returns how many slots were touched.
 */
export function mountStatic(root, locale = currentLocale) {
  if (!root?.querySelectorAll) return 0;
  let touched = 0;
  for (const [marker, property] of STATIC_MARKERS) {
    let elements;
    try {
      elements = [...root.querySelectorAll(`[${marker}]`)];
    } catch (_) {
      continue;
    }
    for (const element of elements) {
      const key = element.getAttribute(marker);
      if (!key) continue;
      const snapshot = rememberOriginal(element, property, originalText(element, property));
      const english = snapshot.get(property);
      const translated = locale === 'en' ? undefined : t(key, locale);
      const text = translated ?? english;
      if (text === undefined) continue;
      if (property === 'innerHTML') element.innerHTML = text;
      else if (property === 'textContent') element.textContent = text;
      else element.setAttribute(property, text);
      touched++;
    }
  }
  return touched;
}

function syncDocument(root, locale) {
  const documentElement = root?.documentElement;
  if (!documentElement) return;
  documentElement.setAttribute('lang', htmlLang(locale));
  documentElement.setAttribute('data-locale', locale);
}

/**
 * Switch language: update module state, the document language, the static
 * markup, and every registered listener. Safe to call with the current value.
 */
export function setLocale(locale, { root, storage } = {}) {
  const next = normalizeLocale(locale) ?? 'en';
  currentLocale = next;
  if (storage !== undefined) writeStoredLocale(storage, next);
  if (root) {
    syncDocument(root, next);
    mountStatic(root, next);
  }
  for (const listener of listeners) {
    try { listener(next); } catch (_) { /* one failing panel must not block the rest */ }
  }
  return next;
}

export function onLocaleChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function toggledLocale(locale) {
  return locale === 'zh' ? 'en' : 'zh';
}

/**
 * Wire the toolbar button. Mirrors initTheme(): the button carries the label of
 * what a click will do, the choice survives a reload, and another tab (or an
 * embedded wiki frame) that changes it is followed.
 */
export function initLocale(button, {
  root = typeof document === 'undefined' ? null : document,
  storage,
} = {}) {
  if (storage === undefined) {
    try { storage = typeof window === 'undefined' ? null : window.localStorage; } catch (_) { storage = null; }
  }
  const initial = resolveLocale(readStoredLocale(storage));
  currentLocale = initial;

  const syncButton = locale => {
    if (!button) return;
    const nextZh = locale === 'zh';
    const label = nextZh ? t('shell.lang.switchToEnglish') ?? 'Switch to English'
      : t('shell.lang.switchToChinese') ?? 'Switch to Chinese';
    button.setAttribute('aria-pressed', String(nextZh));
    button.setAttribute('aria-label', label);
    button.title = label;
    const text = button.querySelector('[data-lang-target]');
    // The button names the language a click selects, so the current one is
    // never in doubt while reading a translated interface.
    if (text) text.textContent = nextZh ? (t('shell.lang.shortEnglish') ?? 'EN') : (t('shell.lang.shortChinese') ?? '中文');
    button.dataset.locale = locale;
  };

  const apply = locale => {
    currentLocale = locale;
    syncButton(locale);
    if (root) {
      syncDocument(root, locale);
      mountStatic(root, locale);
    }
    for (const listener of listeners) {
      try { listener(locale); } catch (_) { /* keep the rest */ }
    }
  };

  apply(initial);

  button?.addEventListener('click', () => {
    const next = toggledLocale(currentLocale);
    writeStoredLocale(storage, next);
    setLocale(next, { root });
    syncButton(next);
  });

  // Another OpticalSetup page switched the language -- a wiki page around this
  // embedded canvas, or another tab -- so follow it. Only the storage holding
  // the choice counts; a null key means the whole storage was cleared, and the
  // workbench returns to the default language.
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
      if (!storage || event.storageArea !== storage) return;
      if (event.key !== LOCALE_STORAGE_KEY && event.key !== null) return;
      const next = resolveLocale(event.key === null ? null : event.newValue);
      apply(next);
    });
  }

  return { getLocale, setLocale: locale => { writeStoredLocale(storage, locale); setLocale(locale, { root }); syncButton(locale); } };
}
