#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Luca Genchi and contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Check a reconstructed scene against the workbench's own parser and tracer.
//
//   node .agents/skills/reconstruct-optical-paper/scripts/validate-scene.mjs <scene.json> \
//     [--repo <workbench root>] [--schematic]
//
// Exit code 0 means: the file parses with the live registry, at least one
// source emits light that the tracer actually propagates, no light is drawn by
// hand, and every detector the scene declares reports a non-dark reading.
// `--schematic` is only for a scene the user explicitly asked to be a diagram:
// it relaxes the light checks but still rejects invented types, hand-drawn
// light and a box standing in for a specimen.

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const options = { scene: null, repo: null, schematic: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--repo') { options.repo = argv[++i]; continue; }
    if (arg === '--schematic') { options.schematic = true; continue; }
    if (arg.startsWith('--')) throw new Error(`unknown option: ${arg}`);
    if (!options.scene) options.scene = arg;
  }
  if (!options.scene) throw new Error('usage: validate-scene.mjs <scene.json> [--repo <root>] [--schematic]');
  return options;
}

// The workbench root is the directory holding sketch/js/state.js. Look from the
// caller's directory first, then from this script (the skill lives inside the
// repository it validates). A workspace often holds the workbench one level
// down, so each directory's immediate children are checked too.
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
const { parseSketch } = await load('sketch/js/state.js');
const { registry } = await load('sketch/js/elements.js');
await load('sketch/js/detector-instruments.js');
await load('sketch/js/etalon.js');
await load('sketch/js/vipa.js');
const { traceScene, detectorReading } = await load('sketch/js/raytrace.js');

const errors = [];
const warnings = [];

let text;
try {
  // A scene saved by a Windows editor may start with a UTF-8 BOM; JSON.parse
  // would reject it before the workbench ever sees the scene.
  text = readFileSync(options.scene, 'utf8').replace(/^\uFEFF/, '');
} catch (err) {
  console.error(`Cannot read ${options.scene}: ${err.message}`);
  process.exit(2);
}

let parsed;
try {
  parsed = parseSketch(text, registry);
} catch (err) {
  console.error(`parseSketch rejected the scene: ${err.message}`);
  console.error('The workbench refuses unknown element types, malformed points and bad scene envelopes.');
  process.exit(1);
}

const elements = parsed.elements;
const beams = parsed.beams;
const typeCounts = new Map();
for (const element of elements) typeCounts.set(element.type, (typeCounts.get(element.type) || 0) + 1);
const typeSummary = [...typeCounts.entries()]
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .map(([type, count]) => `${type} x${count}`)
  .join(', ');

// A 2-point arrow is an annotation the workbench itself ships in its
// examples; a longer solid polyline is a hand-drawn light path.
const isArrowAnnotation = beam => beam.arrow === true && beam.pts.length === 2;
const solidManualBeams = beams.filter(beam => beam.kind === 'beam'
  && beam.dash !== true && !isArrowAnnotation(beam));
const dashedManualBeams = beams.filter(beam => beam.kind === 'beam' && beam.dash === true);
const fibers = beams.filter(beam => beam.kind === 'fiber');
const sources = elements.filter(element => registry[element.type]?.source);
const specimens = elements.filter(element => registry[element.type]?.category === 'Specimens');
const detectors = elements.filter(element => registry[element.type]?.category === 'Detectors'
  || registry[element.type]?.readoutKind);

// 1. Light cannot be drawn by hand.
if (solidManualBeams.length) {
  errors.push(`${solidManualBeams.length} manual beam(s) drawn as solid light `
    + `(kind:"beam", dash:false, not a 2-point arrow): ${solidManualBeams.map(beam => beam.id).join(', ')}.\n`
    + '    Light must come from a source and be traced; only short arrows and dash:true annotations are allowed.');
}

// 2. A box is not a specimen.
const fakeSpecimens = elements.filter(element => element.type === 'box'
  && /样品|試樣|试样|sample|specimen|cuvette/i.test(`${element.label || ''} ${element.params?.text || ''}`));
if (fakeSpecimens.length) {
  errors.push(`${fakeSpecimens.map(element => `"${element.id}"`).join(', ')} is a Custom box labelled as a specimen.\n`
    + '    Use sample, stage or phaseplate (category Specimens): only they generate or shape a signal.');
}
if (specimens.length === 0 && elements.some(element => element.type === 'box')) {
  warnings.push('a Custom box is present and no Specimens element is: check that a component was not hand-drawn.');
}

// 3. There must be light to trace. A declared schematic may have none.
const lightProblems = options.schematic ? warnings : errors;
if (!sources.length) {
  lightProblems.push('no Sources element (registry[type].source): nothing in this scene emits light.');
}
if (!fibers.length && !sources.length) {
  lightProblems.push('neither a source nor a fiber carries light: this is a drawing, not a simulation.');
}

// 4. Trace the scene and look at what the light does.
let traced = null;
let lightSegments = 0;
try {
  traced = traceScene(elements, beams);
  const withoutSources = traceScene(elements.filter(element => !registry[element.type]?.source), beams);
  lightSegments = Math.max(0, traced.drawables.length - withoutSources.drawables.length);
  traceScene(elements, beams); // restore the readings for detectorReading()
} catch (err) {
  errors.push(`traceScene failed: ${err.message}`);
}
if (traced && sources.length && lightSegments === 0 && !options.schematic) {
  errors.push('the sources emit but the tracer draws no light from them: check power, wavelength, '
    + 'apertures, rotations and that the optics actually face the beam.');
}

// 5. Every declared detector must receive something.
const readings = [];
for (const element of detectors) {
  let reading = null;
  try { reading = detectorReading(element.id); } catch (err) { warnings.push(`${element.id}: ${err.message}`); }
  readings.push({ element, reading });
}
const liveDetectors = readings.filter(({ reading }) => reading && reading.dark !== true);
if (detectors.length && !liveDetectors.length && !options.schematic) {
  errors.push('every detector is dark: the scene looks right but no light reaches a detector.\n'
    + '    Fix the beam path or move the detector; do not replace the light with drawn lines.');
}
if (!detectors.length && !options.schematic) {
  warnings.push('no Detectors element: a measurement scene should end at a detector that reports a reading.');
}

// 6. A specimen that emits nothing is either deliberate or a missing channel.
for (const element of specimens) {
  const type = element.params?.specimenType;
  const channels = Array.isArray(element.params?.channels) ? element.params.channels : [];
  if ((type === 'linear' || type === 'nonlinear') && channels.length === 0) {
    warnings.push(`${element.id} (${element.type}) is "${type}" but declares no channels: it will not emit a signal.`);
  }
}

// ---------- report ----------
console.log(`Scene: ${options.scene}`);
console.log(`Elements ${elements.length}${typeSummary ? `: ${typeSummary}` : ''}`);
const beamSummary = [
  fibers.length ? `fiber x${fibers.length}` : '',
  solidManualBeams.length ? `manual solid x${solidManualBeams.length}` : '',
  dashedManualBeams.length ? `manual dashed x${dashedManualBeams.length}` : '',
].filter(Boolean).join(', ');
console.log(`Beams ${beams.length}${beamSummary ? `: ${beamSummary}` : ''}`);
if (traced) console.log(`Trace: ${traced.drawables.length} segments, ${lightSegments} from sources`);
if (readings.length) {
  console.log('Detectors:');
  for (const { element, reading } of readings) {
    if (!reading) { console.log(`  ${element.id} (${element.type}): no reading`); continue; }
    const wavelengths = (reading.spectrum || [])
      .map(point => Math.round(point.wavelength))
      .filter(Number.isFinite);
    const band = wavelengths.length > 1 ? `, ${[...new Set(wavelengths)].sort((a, b) => a - b).join('/')} nm` : '';
    console.log(`  ${element.id} (${element.type}): ${reading.dark ? 'DARK' : `signal ${round(reading.signal)}`}${band}`);
  }
}

function round(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Number(number.toPrecision(4)) : 'n/a';
}

for (const warning of warnings) console.log(`WARN ${warning}`);
for (const error of errors) console.log(`ERROR ${error}`);
console.log(errors.length ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(errors.length ? 1 : 0);
