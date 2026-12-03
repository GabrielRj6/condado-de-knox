#!/usr/bin/env node
// Condado de Knox — Validador Automático de Sintaxe, Modularidade & Grafo de Agentes
// Executado em `npm run build` e `npm run lint`.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();

const JS_TARGETS = [
  'server.mjs',
  'api/servers.js',
  'public/knox-persistence.js',
  'public/js/tactical-logic.js',
  'public/js/asset-library.js',
  'public/js/game-main.js',
];

const JS_DIRS = [
  'public/js/logic',
  'public/js/data',
  'public/js/systems',
  'tools',
];

const filesToCheck = [];
for (const rel of JS_TARGETS) {
  if (fs.existsSync(path.join(ROOT, rel))) filesToCheck.push(rel);
}
for (const dir of JS_DIRS) {
  const absDir = path.join(ROOT, dir);
  if (!fs.existsSync(absDir)) continue;
  for (const name of fs.readdirSync(absDir).sort()) {
    if (/\.(js|mjs)$/.test(name)) filesToCheck.push(path.posix.join(dir, name));
  }
}

for (const rel of filesToCheck) {
  execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'inherit' });
}

// Guardrails de Modularidade & Economia de Tokens (Regra Permanente)
const indexHtmlLines = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8').split('\n').length;
if (indexHtmlLines > 2000) {
  throw new Error(`[modularity-guard] public/index.html exceeded 2000 lines (${indexHtmlLines}). Keep JS/CSS externalized.`);
}

const barrelLines = fs.readFileSync(path.join(ROOT, 'public/js/tactical-logic.js'), 'utf8').split('\n').length;
if (barrelLines > 60) {
  throw new Error(`[modularity-guard] public/js/tactical-logic.js must stay a clean barrel (<60 lines, found ${barrelLines}). Put logic in public/js/logic/*.js.`);
}

const graphPath = path.join(ROOT, '.agents/agents-graph.json');
if (fs.existsSync(graphPath)) {
  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  if (!graph.lead || !Array.isArray(graph.subagents) || graph.subagents.length < 4) {
    throw new Error('[agents-guard] .agents/agents-graph.json missing lead or subagents.');
  }
  for (const node of [graph.lead, ...graph.subagents]) {
    const promptAbs = path.join(ROOT, node.promptFile);
    if (!fs.existsSync(promptAbs)) {
      throw new Error(`[agents-guard] Missing prompt file for agent "${node.id}": ${node.promptFile}`);
    }
  }
}

console.log(`[knox-check] Syntax & modularity verified across ${filesToCheck.length} JS/MJS modules + index.html (${indexHtmlLines} lines) + barrel (${barrelLines} lines).`);
