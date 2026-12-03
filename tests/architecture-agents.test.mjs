import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as tacticalLogic from '../public/js/tactical-logic.js';
import * as gameConfig from '../public/js/data/game-config.js';
import * as weaponsCatalog from '../public/js/data/weapons-catalog.js';
import { SoundEngine } from '../public/js/systems/sound-engine.js';

const ROOT = process.cwd();

test('Architecture: public/index.html stays modular (< 2000 lines) and links external CSS & ES module runtime', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  const lines = html.split('\n').length;
  assert.ok(lines < 2000, `Expected public/index.html < 2000 lines, got ${lines}`);
  assert.match(html, /href="\/css\/knox-hud\.css"/, 'index.html must link /css/knox-hud.css');
  assert.match(html, /src="\/js\/game-main\.js"/, 'index.html must load /js/game-main.js as ES module');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/css/knox-hud.css')));
  assert.ok(fs.existsSync(path.join(ROOT, 'public/js/game-main.js')));
});

test('Architecture: tactical-logic.js is a pure barrel re-exporting all 6 domain logic modules', () => {
  const barrel = fs.readFileSync(path.join(ROOT, 'public/js/tactical-logic.js'), 'utf8');
  assert.ok(barrel.split('\n').length < 60, 'tactical-logic.js must remain a thin barrel facade');
  const expectedDomains = [
    'vehicles-audio.js',
    'world-chunks.js',
    'zombie-ai.js',
    'combat-ballistics.js',
    'multiplayer-authority.js',
    'arena-mode.js',
  ];
  for (const mod of expectedDomains) {
    assert.ok(fs.existsSync(path.join(ROOT, 'public/js/logic', mod)), `Missing domain module ${mod}`);
    assert.ok(barrel.includes(`./logic/${mod}`), `Barrel missing re-export for ${mod}`);
  }
  // Spot-check exports from every domain through the barrel
  for (const sym of [
    'getVehiclePhysicsSpec',
    'computePitchedRoofStepColliders',
    'computeZombieUpdatePolicy',
    'computeArmorDamage',
    'createLootRespawnManager',
    'applyAuthoritativePvpDamage',
    'generateArenaLayout',
  ]) {
    assert.equal(typeof tacticalLogic[sym], 'function', `Expected function export ${sym} on tactical-logic barrel`);
  }
});

test('Architecture: extracted data catalogs and SoundEngine work standalone without DOM globals', () => {
  assert.ok(gameConfig.CONFIG && gameConfig.BALANCE && gameConfig.GRAPHICS_PRESETS);
  assert.ok(Object.keys(weaponsCatalog.WEAPON_DEFS).length >= 15);
  assert.ok(weaponsCatalog.ATTACHMENTS_DB.scope8x && weaponsCatalog.AMMO_TYPES['556']);
  const engine = new SoundEngine(() => gameConfig.DEFAULT_SETTINGS);
  assert.equal(engine.stepVolMult, gameConfig.DEFAULT_SETTINGS.audio.steps);
});

test('Agents Graph: AGENTS.md, rulebook, memory, CODE_INDEX.json, and all connected subagent specs exist and are valid', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'AGENTS.md')));
  assert.ok(fs.existsSync(path.join(ROOT, '.agents/rules/modularization-and-token-economy.md')));
  assert.ok(fs.existsSync(path.join(ROOT, '.agents/memory.md')));
  assert.ok(fs.existsSync(path.join(ROOT, '.agents/CODE_INDEX.json')));

  const graph = JSON.parse(fs.readFileSync(path.join(ROOT, '.agents/agents-graph.json'), 'utf8'));
  const allAgents = [graph.lead, ...graph.subagents];
  const ids = new Set(allAgents.map((a) => a.id));
  assert.ok(ids.has('lead-orchestrator'));
  assert.ok(ids.has('qa-verifier'));
  assert.ok(graph.subagents.length >= 6);
  assert.equal(graph.qualityLoop.maxRounds, 2);

  for (const agent of allAgents) {
    const promptAbs = path.join(ROOT, agent.promptFile);
    assert.ok(fs.existsSync(promptAbs), `Missing prompt for ${agent.id}`);
    const content = fs.readFileSync(promptAbs, 'utf8');
    for (const heading of ['## JOB', '## OWNED FILES', '## INPUT', '## OUTPUT', '## DONE WELL', '## NEVER', '## HANDS WORK TO', '## ASK ME FIRST']) {
      assert.ok(content.includes(heading), `Subagent ${agent.id} missing section ${heading}`);
    }
  }

  for (const edge of graph.edges) {
    if (edge.from !== 'operator') assert.ok(ids.has(edge.from), `Edge from unknown agent: ${edge.from}`);
    if (edge.to !== 'operator') assert.ok(ids.has(edge.to), `Edge to unknown agent: ${edge.to}`);
  }

  const indexDoc = JSON.parse(fs.readFileSync(path.join(ROOT, '.agents/CODE_INDEX.json'), 'utf8'));
  assert.ok(indexDoc.summary.modularLogicFiles >= 6);
  assert.ok(indexDoc.summary.dataCatalogFiles >= 2);
  assert.ok(indexDoc.summary.systemFiles >= 1);
  assert.ok(indexDoc.files.some((f) => f.path === 'public/js/game-main.js' && Array.isArray(f.sections) && f.sections.length > 0));
});
