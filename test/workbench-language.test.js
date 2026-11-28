// SPDX-FileCopyrightText: 2026 Luca Genchi and contributors
// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLocale } from '../sketch/js/i18n.js';
import { localize } from '../sketch/js/i18n/workbench.js';
import { prepareSearchDocument, rankSearch } from '../sketch/js/search.js';
import { registry, categories } from '../sketch/js/elements.js';
import '../sketch/js/detector-instruments.js';
import '../sketch/js/etalon.js';
import '../sketch/js/vipa.js';

test('the bench defaults to Chinese and honours a saved English choice', () => {
  assert.equal(resolveLocale(null), 'zh');
  assert.equal(resolveLocale('en-US'), 'en');
  assert.equal(resolveLocale('invalid'), 'zh');
});

test('component categories and names have Chinese labels without changing the registry', () => {
  const labels = [...categories, ...Object.values(registry).filter(def => !def.hidden).map(def => def.label)];
  for (const label of labels) {
    assert.match(localize(label, 'zh'), /\p{Script=Han}/u, label);
    assert.equal(localize(label, 'en'), label);
  }
  assert.equal(localize('47 components', 'zh'), '47 个元件');
  assert.equal(localize('Wavelength (nm) exact value', 'zh'), '波长 (nm)精确值');
});

test('a short Chinese query matches a term inside a compound component name', () => {
  const entry = prepareSearchDocument({ label: '连续波激光器', id: 'cwlaser' });
  assert.equal(rankSearch([entry], '激光').length, 1);
  assert.equal(rankSearch([entry], 'cwlaser').length, 1);
});
