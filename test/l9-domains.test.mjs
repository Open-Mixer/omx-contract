// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The domains added for values the console wrote as literals, one sheet each, owned by omx-contract:
// `rme` (RME_TOTALMIX: the TotalMix linear scale, unity 32768 and max 65536) and `graph` (GRAPH_PROFILE: the profile
// window, 1000 ms) and `oracle` (ORACLE_TONE: the tone a hosted-plugin oracle proof plays, 1000 Hz) and `engine` (the
// native engine's limits and cadences: ENGINE_ALSA_CTL, ENGINE_HOSTING, ENGINE_MAIN_METER, ENGINE_WAV_READ) and `console`
// (the console server's watch cadences, request limits and measurement constants, and the web UI's meter spans: CONSOLE_*). For each: (a) the domain holds the golden values, each documented; (b) the data read takes it beside
// data/ (TREE_DOMAINS) and the committed TS module, JSON render and C header carry it; (c) `make install` and
// `install-cli` install it. The tempo domain has its own test (tempo-domain.test.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TREE_DOMAINS } from '../lib/data.mjs';
import { ROOT } from './helpers.mjs';

const GOLDEN = {
  rme: { RME_TOTALMIX: { unity: 32768, max: 65536 } },
  graph: { GRAPH_PROFILE: { windowMs: 1000 } },
  oracle: { ORACLE_TONE: { hz: 1000 } },
  engine: {
    ENGINE_ALSA_CTL: { cardMax: 255 },
    ENGINE_HOSTING: { featuresMax: 32, rackedNamedMax: 32, clapMetersMax: 16 },
    ENGINE_MAIN_METER: { publishHz: 10 },
    ENGINE_WAV_READ: { channelsMin: 1, channelsMax: 64, rateMin: 1, rateMax: 768000 },
  },
  console: {
    CONSOLE_WATCH: { alignHz: 2, roomHz: 2, speakerAlignHz: 2, feedbackHz: 10, hrpHz: 10, telemetryHz: 4, qualificationSpoolHz: 0.5, streamRateMaxHz: 240 },
    CONSOLE_REQUEST: { channelListMax: 1024, spectrumBandsMax: 1024, presetTextMax: 1024, riderPlansMax: 8, patchLegsMax: 1, screensMin: 1, portMin: 1, portMax: 65535 },
    CONSOLE_CLOCK_DRIFT: { nominalHz: 48000, spanMinS: 1 },
    CONSOLE_DRIVER_RING: { periodNumDefault: 8, headroomDefault: 0 },
    CONSOLE_MEASURE: { roomSweepF0Hz: 80, roomSweepF1Hz: 12000, spectrumTierBlendRatio: 2.25, hrpRenderDutyMin: 0.1, printSilentDbfs: -200, xrunQuantumCeiling: 2048 },
    CONSOLE_AES67: { reacFrameSamples: 12 },
    CONSOLE_METER_SCALE: { lufsToleranceLu: 1, lufsBarMinLufs: -40, lufsBarMaxLufs: 0, compGrFullScaleDb: 24, gateGrFullScaleDb: 60, roomMagFloorDb: -30, roomMagCeilDb: 12 },
    CONSOLE_DISPLAY_CADENCE: { signalRenderHz: 30, operatorRenderHz: 0, safetySweepHz: 10, stripReadoutHz: 8, analyzerPanelLoopHz: 20, feedbackTraceSameEventHz: 3 },
    CONSOLE_SPECTRUM: { barsMin: 128, barsMax: 640, silenceFloorDb: -140, traceDropDb: 3 },
    CONSOLE_RENDER: { msaaSamples: 4, miterLimit: 10 },
    CONSOLE_WARN: { notchWarnBelowQ: 4, signalPresentLevel: 0.02 },
    CONSOLE_LEVEL: { unityDb: 0 },
    CONSOLE_INSTRUMENT_LEVEL: { peakCeilingDbfs: -3 },
    CONSOLE_AUTOSOUNDCHECK: { paTrimStepDb: 3 },
    CONSOLE_PIXEL_RATIO: { pixelRatioMax: 2 },
    CONSOLE_STUDIO_TAP: { usualLateMs: 50 },
    CONSOLE_FAULT_PAGE: { gainDownDb: 6 },
    CONSOLE_STUDIO_PICTURE: { holdMs: 15000 },
    CONSOLE_LAYOUT: { bayBanksMinDefault: 2, bayBanksMax: 4, pinnedFloatsMax: 2, dockSplitMinFraction: 0.05, membershipChipsMax: 2, paneSplitterStep: 0.02, encoderStepDefault: 1, nudgeStepDefault: 1, eqSelectedBandDefault: 0 },
    CONSOLE_STRIP_GATE_RESET: { thresholdDb: -40, attackMs: 1, holdMs: 10, releaseMs: 100, hysteresisDb: 3 },
    CONSOLE_STRIP_COMP_RESET: { thresholdDb: -18, ratio: 3, kneeDb: 6, attackMs: 10, releaseMs: 120, makeupDb: 0, mixPct: 100 },
  },
};
// the word lists a domain declares beside its sheets (x-kind words), in their declared order
const WORDS = {
  console: {
    CONSOLE_DISPLAY_MODES: ['channels', 'sends', 'fx', 'aux', 'dca', 'mtx', 'bus', 'user', 'spill'],
    CONSOLE_EQ_FILL_MODES: ['summed', 'bands', 'off'],
    CONSOLE_EQ_FILTER_GESTURE_FIELDS: ['freqHz', 'on'],
    CONSOLE_AUTOMIX_GROUP_MODES: ['share', 'gate'],
  },
};
const macro = (item, key) => `OMX_${item}_${key.replace(/([A-Z])/g, '_$1').toUpperCase()}`;

for (const [domain, items] of Object.entries(GOLDEN)) {
  test(`(a) the ${domain} domain holds its golden values, a sheet owned by omx-contract, each documented`, () => {
    const doc = JSON.parse(readFileSync(join(ROOT, 'contract.d', domain, `${domain}.json`), 'utf8'));
    assert.equal(doc.$id, `https://openmixer.org/contract/${domain}`);
    assert.equal(doc.info['x-owner'], 'omx-contract');
    assert.deepEqual(Object.keys(doc.components.schemas), [...Object.keys(items), ...Object.keys(WORDS[domain] ?? {})]);
    for (const [item, words] of Object.entries(WORDS[domain] ?? {})) {
      const s = doc.components.schemas[item];
      assert.equal(s['x-kind'], 'words');
      assert.deepEqual(s.oneOf.map((w) => w.const), words, `${item}: the words in their order`);
      for (const w of s.oneOf) assert.ok(w.description && w['x-text'], `${item}.${w.const}: documented`);
    }
    for (const [item, value] of Object.entries(items)) {
      const s = doc.components.schemas[item];
      assert.equal(s['x-kind'], 'sheet');
      assert.deepEqual(s['x-value'], value);
      assert.deepEqual(Object.keys(s['x-docs']), Object.keys(value), `${item}: every value has its doc`);
    }
  });

  test(`(b) the ${domain} domain is read beside data/ and every committed render carries it`, async () => {
    assert.ok(TREE_DOMAINS.includes(domain), `the data read takes the ${domain} domain beside data/`);
    const mod = await import(join(ROOT, 'test/golden/ts/omx-contract.js'));
    const json = JSON.parse(readFileSync(join(ROOT, 'share/omx-contract/omx-contract.json'), 'utf8'));
    const h = readFileSync(join(ROOT, 'include/omx-contract/numbers.h'), 'utf8');
    for (const [item, value] of Object.entries(items)) {
      assert.deepEqual({ ...mod[item] }, value, `${item} in the TS module`);
      assert.deepEqual(json.items[item].value, value, `${item} in the JSON render`);
      for (const [k, v] of Object.entries(value)) assert.match(h, new RegExp(`#define ${macro(item, k)} ${v}f?\\n`), `${item}.${k} in the C header`);
    }
    for (const [item, words] of Object.entries(WORDS[domain] ?? {})) {
      assert.deepEqual([...mod[`${item}_WORDS`]], words, `${item} in the TS module`);
      assert.equal(json.items[item].kind, 'words', `${item} in the JSON render`);
      assert.ok(readFileSync(join(ROOT, 'include/omx-contract/vocabulary.h'), 'utf8').includes(`/* ${item} (contract.d/${domain}/`), `${item} in the C vocabulary header`);
    }
  });

  test(`(c) make install puts the ${domain} domain in the contract directory and beside the command`, () => {
    const dest = mkdtempSync(join(tmpdir(), `${domain}-domain-install-`));
    try {
      execFileSync('make', ['-s', 'install', 'install-cli', `DESTDIR=${dest}`, 'PREFIX=/usr'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
      assert.ok(existsSync(join(dest, `usr/share/omx-contract/contract.d/${domain}/${domain}.json`)));
      const cli = execFileSync('find', [dest, '-path', `*/contract.d/${domain}/${domain}.json`, '-not', '-path', '*/share/omx-contract/contract.d/*'], { encoding: 'utf8' }).trim();
      assert.ok(cli, 'install-cli installs the domain beside the command');
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
  });
}

// The `param` domain's standard travels (PARAM_TRAVELS, a range item, param 0.2.0): a toggle written as a number is
// 0..1 and comes up off. Golden values; the TS module and the JSON render carry it as a travels table.
test('the param domain declares the toggle travel 0..1, default 0, and the TS and JSON renders carry it', async () => {
  const doc = JSON.parse(readFileSync(join(ROOT, 'contract.d/param/param.json'), 'utf8'));
  const item = doc.components.schemas.PARAM_TRAVELS;
  assert.ok(item, 'PARAM_TRAVELS is an item of the param domain');
  assert.equal(item['x-since'], '0.2.0', 'the item names the version that first shipped it');
  assert.deepEqual(item.properties.toggle, { minimum: 0, maximum: 1, default: 0, 'x-unit': 'none', 'x-scale': 'linear' });
  const mod = await import(join(ROOT, 'test/golden/ts/omx-contract.js'));
  assert.deepEqual({ ...mod.PARAM_TRAVELS.toggle }, { min: 0, max: 1, unit: 'none', default: 0, scale: 'linear' });
  const json = JSON.parse(readFileSync(join(ROOT, 'share/omx-contract/omx-contract.json'), 'utf8'));
  assert.equal(json.items.PARAM_TRAVELS.kind, 'travels');
  assert.deepEqual(json.items.PARAM_TRAVELS.value.toggle, { min: 0, max: 1, unit: 'none', default: 0, scale: 'linear' });
});

// The automix group modes (CONSOLE_AUTOMIX_GROUP_MODES, console 0.2.0): omx-dsp's automix kernel reads each word's code
// through the item's X-macro render, so the code is the integer the kernel switches on: `share` 0 (a zeroed group shares,
// the console's default), `gate` 1. The list has this one home; the console and the kernel each read it, neither types it.
test('the console domain declares the automix group modes share 0 and gate 1, rendered as the X-macro a kernel expands', () => {
  const doc = JSON.parse(readFileSync(join(ROOT, 'contract.d/console/console.json'), 'utf8'));
  const item = doc.components.schemas.CONSOLE_AUTOMIX_GROUP_MODES;
  assert.ok(item, 'CONSOLE_AUTOMIX_GROUP_MODES is an item of the console domain');
  assert.equal(item['x-since'], '0.2.0', 'the item names the version that first shipped it');
  assert.deepEqual(item.oneOf.map((w) => [w.const, w['x-code']]), [['share', 0], ['gate', 1]]);
  const h = readFileSync(join(ROOT, 'include/omx-contract/vocabulary.h'), 'utf8');
  assert.match(h, /#define OMX_CONSOLE_AUTOMIX_GROUP_MODES_COUNT 2u\n/);
  assert.match(h, /#define OMX_CONSOLE_AUTOMIX_GROUP_MODES_INIT \{ "share", "gate" \}\n/);
  assert.match(h, /#define OMX_CONSOLE_AUTOMIX_GROUP_MODES\(X\) \\\n\s*X\(0u, "share", SHARE\) X\(1u, "gate", GATE\)\n/);
});
