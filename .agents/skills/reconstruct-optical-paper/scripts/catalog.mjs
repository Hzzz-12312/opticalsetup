#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Luca Genchi and contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Print the workbench's live element registry so a scene is built from real
// component types instead of remembered ones.
//
//   node .agents/skills/reconstruct-optical-paper/scripts/catalog.mjs [--repo <root>] \
//     [--role source|specimen|detector|fiber] [--category <name>] [--json]
//
// The catalogue is read from the same modules the app boots: elements.js plus
// the detector, etalon and VIPA registries added by main.js.

import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const options = { repo: null, role: null, category: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--repo') { options.repo = argv[++i]; continue; }
    if (arg === '--role') { options.role = argv[++i]; continue; }
    if (arg === '--category') { options.category = argv[++i]; continue; }
    if (arg === '--json') { options.json = true; continue; }
    throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

// A workspace often holds the workbench one level down, so each directory's
// immediate children are checked before walking to the parent.
function childDirs(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .map(entry => join(directory, entry.name))
      .slice(0, 50);
  } catch (_) {
    return [];
  }
}

function findRepo(start) {
  let directory = resolve(start);
  for (let i = 0; i < 10; i += 1) {
    for (const candidate of [directory, ...childDirs(directory)]) {
      if (existsSync(join(candidate, 'sketch/js/state.js'))) return candidate;
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

const options = parseArgs(process.argv.slice(2));
const here = dirname(fileURLToPath(import.meta.url));
const repo = options.repo ? resolve(options.repo) : (findRepo(process.cwd()) || findRepo(here));
if (!repo) {
  console.error('Cannot find the workbench: pass --repo <directory containing sketch/js/state.js>.');
  process.exit(2);
}

const load = path => import(pathToFileURL(join(repo, path)).href);
const { registry } = await load('sketch/js/elements.js');
await load('sketch/js/detector-instruments.js');
await load('sketch/js/etalon.js');
await load('sketch/js/vipa.js');

const entries = Object.entries(registry).map(([type, definition]) => ({
  type,
  label: definition.label || type,
  category: definition.category || '',
  role: definition.source ? 'source'
    : definition.category === 'Specimens' ? 'specimen'
      : (definition.category === 'Detectors' || definition.readoutKind) ? 'detector'
        : '',
  params: (definition.params || [])
    .filter(spec => spec.type !== 'section' && spec.appearance !== true && visible(spec))
    .map(spec => spec.key),
}));

// A parameter's `show` predicate may assume a filled element; listing it is
// only a hint, so a predicate that throws keeps the parameter listed.
function visible(spec) {
  if (typeof spec.show !== 'function') return true;
  try { return spec.show({}) !== false; } catch (_) { return true; }
}

const filtered = entries.filter(entry => (
  (!options.role || entry.role === options.role)
  && (!options.category || entry.category.toLowerCase() === options.category.toLowerCase())
));

if (options.json) {
  console.log(JSON.stringify(filtered, null, 2));
  process.exit(0);
}

if (options.role === 'fiber') {
  console.log('FIBERS ARE BEAMS, NOT ELEMENTS');
  console.log('  beams[].kind = "fiber" with pts, out0/out1 and propagate:true when it carries light.');
  console.log('  beams[].kind = "beam" is a manual line: short arrows or dash:true annotations only.');
  process.exit(0);
}

const ROLE_TITLES = {
  source: 'SOURCES — emit rays; a scene needs one unless a fiber carries the light',
  specimen: 'SPECIMENS — sample, stage and phase object; the only elements that generate a signal',
  detector: 'DETECTORS — report a reading; a measurement scene should end at one',
};

function printGroup(title, list) {
  if (!list.length) return;
  console.log(`\n${title}`);
  const width = Math.max(...list.map(entry => entry.type.length));
  for (const entry of list) {
    const params = entry.params.length ? `  ${entry.params.slice(0, 8).join(', ')}${entry.params.length > 8 ? ', …' : ''}` : '';
    console.log(`  ${entry.type.padEnd(width)}  ${entry.label}${params}`);
  }
}

if (options.role) {
  printGroup(ROLE_TITLES[options.role] || options.role.toUpperCase(), filtered);
} else if (options.category) {
  printGroup(filtered[0]?.category || options.category, filtered);
} else {
  for (const role of Object.keys(ROLE_TITLES)) {
    printGroup(ROLE_TITLES[role], filtered.filter(entry => entry.role === role));
  }
  const others = filtered.filter(entry => !entry.role);
  const categories = [...new Set(others.map(entry => entry.category))].sort();
  console.log('\nOTHER ELEMENTS BY CATEGORY');
  for (const category of categories) {
    const list = others.filter(entry => entry.category === category);
    console.log(`  ${category}: ` + list.map(entry => `${entry.type} (${entry.label})`).join(', '));
  }
  console.log('\nFIBERS ARE BEAMS, NOT ELEMENTS:')
  console.log('  beams[].kind = "fiber" with pts, out0/out1 and propagate:true when it carries light.');
  console.log('  beams[].kind = "beam" is a manual line: dash:true annotations only, never the light path.');
  console.log(`\nTotal: ${entries.length} element types.`);
}
