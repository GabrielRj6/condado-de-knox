#!/usr/bin/env node
// Condado de Knox — Indexador Automático de Módulos & Economia de Tokens
// Gera .agents/CODE_INDEX.json com linhas exatas, exports, funções-chave e dono por subagente.
// Uso: npm run index:code

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_FILE = path.join(ROOT, '.agents', 'CODE_INDEX.json');

const SCAN_TARGETS = [
  'server.mjs',
  'api/servers.js',
  'public/index.html',
  'public/css/knox-hud.css',
  'public/knox-persistence.js',
  'public/js/tactical-logic.js',
  'public/js/asset-library.js',
  'public/js/game-main.js',
];

const SCAN_DIRS = [
  'public/js/logic',
  'public/js/data',
  'public/js/systems',
  'tests',
];

function resolveOwnerSubagent(relPath) {
  if (relPath.startsWith('tests/')) return 'qa-verifier';
  if (relPath === 'public/index.html' || relPath.startsWith('public/css/') || relPath === 'public/js/data/game-config.js') return 'ui-hud-ux';
  if (relPath.includes('world-chunks') || relPath.includes('arena-mode')) return 'world-architect';
  if (relPath.includes('combat-ballistics') || relPath.includes('weapons-catalog')) return 'combat-ballistics';
  if (relPath.includes('multiplayer-authority') || relPath === 'server.mjs' || relPath.startsWith('api/') || relPath === 'public/knox-persistence.js') return 'multiplayer-sync';
  if (relPath.includes('zombie-ai') || relPath.includes('vehicles-audio') || relPath.includes('sound-engine') || relPath.includes('asset-library')) return 'renderer-perf';
  if (relPath === 'public/js/game-main.js') return 'lead-orchestrator (shared runtime — extract before adding >80 lines)';
  if (relPath === 'public/js/tactical-logic.js') return 'lead-orchestrator (barrel only)';
  return 'lead-orchestrator';
}

function collectFiles() {
  const list = [];
  for (const rel of SCAN_TARGETS) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs)) list.push(rel);
  }
  for (const dir of SCAN_DIRS) {
    const absDir = path.join(ROOT, dir);
    if (!fs.existsSync(absDir)) continue;
    for (const entry of fs.readdirSync(absDir).sort()) {
      if (!/\.(js|mjs|css)$/.test(entry)) continue;
      list.push(path.posix.join(dir, entry));
    }
  }
  return list;
}

function analyzeFile(relPath) {
  const abs = path.join(ROOT, relPath);
  const raw = fs.readFileSync(abs, 'utf8');
  const lines = raw.split('\n');
  const sizeKb = +(Buffer.byteLength(raw, 'utf8') / 1024).toFixed(1);

  const exportsList = [];
  const symbols = [];
  const sections = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const line = lines[i];
    const trimmed = line.trim();

    const expMatch = line.match(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/);
    if (expMatch) {
      exportsList.push({ name: expMatch[1], line: lineNum });
    }
    const reExpMatch = line.match(/^export\s+\*\s+from\s+['"]([^'"]+)['"]/);
    if (reExpMatch) {
      exportsList.push({ reexport: reExpMatch[1], line: lineNum });
    }

    if (relPath === 'public/js/game-main.js') {
      if (/^\/\*\s*={6,}|^\/\/\s*={3,}\s*\S/.test(trimmed)) {
        const nextTitle = /^\/\*\s*={6,}/.test(trimmed) && lines[i + 1] ? lines[i + 1].trim() : trimmed.replace(/^\/\/\s*=*\s*/, '');
        if (nextTitle && nextTitle.length >= 4 && !/^=+$/.test(nextTitle)) {
          sections.push({ title: nextTitle.slice(0, 96), line: lineNum });
        }
      }
      const fnMatch = line.match(/^(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(/);
      if (fnMatch) {
        symbols.push({ name: fnMatch[1], line: lineNum });
      }
    }
  }

  let budgetStatus = 'OK';
  if (relPath === 'public/index.html' && lines.length > 2000) budgetStatus = 'OVER_BUDGET';
  else if (relPath === 'public/js/tactical-logic.js' && lines.length > 60) budgetStatus = 'OVER_BUDGET';
  else if (relPath.startsWith('public/js/logic/') && lines.length > 1300) budgetStatus = 'EXTRACT_CANDIDATE';
  else if (relPath === 'public/js/game-main.js' && lines.length > 1500) budgetStatus = 'PROGRESSIVE_EXTRACTION_TARGET';

  const entry = {
    path: relPath,
    lines: lines.length,
    sizeKb,
    owner: resolveOwnerSubagent(relPath),
    budgetStatus,
  };
  if (exportsList.length > 0) entry.exports = exportsList;
  if (sections.length > 0) entry.sections = sections;
  if (symbols.length > 0) entry.topLevelFunctions = symbols;
  return entry;
}

const files = collectFiles().map(analyzeFile);
const totalLines = files.reduce((acc, f) => acc + f.lines, 0);
const totalKb = +(files.reduce((acc, f) => acc + f.sizeKb, 0)).toFixed(1);

const indexDoc = {
  schemaVersion: '1.0.0',
  generatedBy: 'tools/index-modules.mjs',
  purpose: 'Zero-waste symbol and section lookup map for Lead and Subagents (read this BEFORE opening large files)',
  summary: {
    fileCount: files.length,
    totalLines,
    totalKb,
    modularLogicFiles: files.filter((f) => f.path.startsWith('public/js/logic/')).length,
    dataCatalogFiles: files.filter((f) => f.path.startsWith('public/js/data/')).length,
    systemFiles: files.filter((f) => f.path.startsWith('public/js/systems/')).length,
  },
  files,
};

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(indexDoc, null, 2) + '\n', 'utf8');
console.log(`[knox-index] Generated .agents/CODE_INDEX.json (${files.length} files, ${totalLines} lines, ${totalKb} KB)`);
