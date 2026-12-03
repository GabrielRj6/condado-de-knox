# Memória Persistente do Time — Condado de Knox

> Lido pelo `lead-orchestrator` antes de iniciar qualquer tarefa e atualizado após cada marco estrutural.

## 1. Snapshot Arquitetural Atual
- **Shell HTML (`public/index.html`):** ~1.303 linhas (reduzido de 30.939 linhas — -95,8%).
- **CSS Dedicado (`public/css/knox-hud.css`):** ~716 linhas.
- **Catálogos Puros (`public/js/data/`):** `game-config.js` (~359 linhas), `weapons-catalog.js` (~229 linhas).
- **Lógica Pura (`public/js/logic/`):** 6 módulos de domínio (`vehicles-audio.js`, `world-chunks.js`, `zombie-ai.js`, `combat-ballistics.js`, `multiplayer-authority.js`, `arena-mode.js`) reexportados por `public/js/tactical-logic.js` (barrel de 11 linhas).
- **Subsistemas Extraídos (`public/js/systems/`):** `sound-engine.js` (~1.247 linhas, com injeção `getSettings`).
- **Orquestrador Runtime (`public/js/game-main.js`):** ~27.120 linhas — alvo de extração progressiva (próximos candidatos prioritários: `minimap-and-spawn-ui.js`, `network-peer.js`, `arena-builder.js`, `building-builders.js`, `weapons-viewmodel.js`).
- **Índice de Símbolos:** `.agents/CODE_INDEX.json` (atualizar via `npm run index:code`).

## 2. Invariantes Críticas do Projeto (Nunca Quebrar)
1. **Nunca tocar em `/tmp/knox_restore_antes_at7`.**
2. **Assinatura de `localOBB`:** `localOBB(lx, ly, lz, lw, lh, ld, ox, oz, rotY, surface = 'wood', baseY = 0)` — `ox, oz, rotY` vêm ANTES de `surface`.
3. **Telhados Sólidos:** Todas as lajes planas usam `col = true` e telhados inclinados usam `computePitchedRoofStepColliders` + `localOBB`.
4. **Multiplayer & F1:** Pacotes em `RELAY_PKTS` (`z_spawn`, `dev_clear_z`, `car_spawn`, `car_repair`, `env_sync`, `rules_sync`) são aplicados no Host e replicados para todos os clientes.
5. **Anti-Invencibilidade Alt-Tab:** Host é autoritativo em `pvp_hit` via `applyAuthoritativePvpDamage` e transmite `pvp_state`; heartbeat em segundo plano (`__knoxBgNetInterval`) roda a cada 350ms quando `document.hidden`.
6. **Reposição de Loot:** `createLootRespawnManager` repõe loot a cada 75s no mapa normal e 20s na Arena PvP.
7. **Playwright em SwiftShader (Headless):** Sempre usar `trap 'playwright-cli close' EXIT`; para capturar cenas 3D em loop WebGL ativo sem timeout, usar CDP `Page.captureScreenshot` via `playwright-cli run-code`.
8. **Barrel Rule:** `public/js/tactical-logic.js` nunca recebe lógica direta — apenas `export * from './logic/...'`.

## 3. Histórico de Evolução da Arquitetura
- **v1.0 (Decomposição Inicial + Rede de Subagentes):**
  - Extraído CSS (`public/css/knox-hud.css`), catálogos puros (`public/js/data/*`), áudio espacial (`public/js/systems/sound-engine.js`) e runtime (`public/js/game-main.js`) de `public/index.html`.
  - Decomposto `public/js/tactical-logic.js` (4.505 linhas) em 6 módulos de domínio em `public/js/logic/` + barrel facade.
  - Criados `tools/index-modules.mjs`, `tools/check-syntax.mjs`, `AGENTS.md`, `.agents/agents-graph.json`, `.agents/rules/modularization-and-token-economy.md` e 7 subagentes conectados.
