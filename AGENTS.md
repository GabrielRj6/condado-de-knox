# AGENTS.md — Arquitetura Multi-Agente, Modularização & Economia de Tokens (Condado de Knox)

> **REGRA PERMANENTE (SEMPRE ATUALIZADA, EXPANSÍVEL E CONSTANTE):**  
> Todo agente ou sessão futura trabalhando neste repositório **DEVE** ler este arquivo, `.agents/memory.md` e `.agents/CODE_INDEX.json` antes de editar código.  
> Regra completa e versionada em: `.agents/rules/modularization-and-token-economy.md`.

---

## 1. Princípios Permanentes (Memorizados no Repositório)

1. **Economia Máxima de Tokens por Sessão:** Nunca leia arquivos gigantes por inteiro. Consulte `.agents/CODE_INDEX.json` primeiro para pular direto ao arquivo e à linha exata do símbolo/seção.
2. **Modularização & Decomposição Contínua:**
   - `public/index.html` = apenas shell HTML (`< 2.000` linhas).
   - `public/css/knox-hud.css` = estilos de HUD, menus e modais.
   - `public/js/data/*.js` = catálogos puros (armas, munições, presets gráficos, clima, config).
   - `public/js/logic/*.js` = lógica pura determinística e testável (`vehicles-audio`, `world-chunks`, `zombie-ai`, `combat-ballistics`, `multiplayer-authority`, `arena-mode`).
   - `public/js/tactical-logic.js` = **apenas barrel facade** (`export * from './logic/...'`, `< 60` linhas).
   - `public/js/systems/*.js` = subsistemas desacoplados do runtime (`sound-engine.js` e próximas extrações de `game-main.js`).
   - `public/js/game-main.js` = orquestrador 3D — toda nova feature >80 linhas deve ser extraída para `logic/`, `data/` ou `systems/`.
3. **Validação Automática:** `npm run build` e `npm run lint` executam `tools/check-syntax.mjs`, garantindo sintaxe de todos os módulos JS/MJS, limites de modularidade e integridade de `.agents/agents-graph.json`.
4. **Auto-Atualização:** Sempre que criar, dividir ou mover módulos ou subagentes, rode `npm run index:code` e atualize `.agents/memory.md`.

---

## 2. Time Conectado de Agentes & Subagentes

O **Operador** fala apenas com o **Lead (`lead-orchestrator`)**. O Lead consulta `.agents/memory.md` e `.agents/CODE_INDEX.json`, roteia tarefas por domínio para os subagentes especializados (em paralelo quando os domínios são independentes) e converge tudo no **Checker (`qa-verifier`)**.

| Agente | Foco Exclusivo | Arquivos Donos (`ownedPaths`) | Prompt |
|---|---|---|---|
| **Lead (`lead-orchestrator`)** | Planejamento, roteamento if/then, economia de tokens, memória e merge | `AGENTS.md`, `.agents/`, `tools/`, `package.json`, `public/js/tactical-logic.js`, `public/js/game-main.js` | `.agents/subagents/lead-orchestrator.md` |
| **World Architect (`world-architect`)** | Chunks procedurais, OSM/Google Maps, prédios, escadas, telhados sólidos e Arena PvP | `public/js/logic/world-chunks.js`, `public/js/logic/arena-mode.js` | `.agents/subagents/world-architect.md` |
| **Combat & Ballistics (`combat-ballistics`)** | Catálogo PBR de armas, balística, penetração, lunetas, hitboxes ósseas, recuo e blindagem | `public/js/logic/combat-ballistics.js`, `public/js/data/weapons-catalog.js` | `.agents/subagents/combat-ballistics.md` |
| **Multiplayer & Sync (`multiplayer-sync`)** | WebRTC PeerJS, autoridade PvP no Host, relay F1, anti-Alt-Tab, respawn de loot e servidor | `public/js/logic/multiplayer-authority.js`, `public/knox-persistence.js`, `server.mjs`, `api/servers.js` | `.agents/subagents/multiplayer-sync.md` |
| **Renderer & Perf (`renderer-perf`)** | WebGPU/WebGL2, FPS, sombras, AA, IA/LOD de zumbis, veículos e áudio 3D espacial | `public/js/logic/zombie-ai.js`, `public/js/logic/vehicles-audio.js`, `public/js/systems/sound-engine.js`, `public/js/asset-library.js` | `.agents/subagents/renderer-perf.md` |
| **UI, HUD & UX (`ui-hud-ux`)** | HTML, CSS HUD/menus, modal de spawn, seletor de loadout, minimapa e configurações | `public/index.html`, `public/css/knox-hud.css`, `public/js/data/game-config.js` | `.agents/subagents/ui-hud-ux.md` |
| **QA Verifier (`qa-verifier`)** | Testes `node:test`, guard de sintaxe/modularidade, verificação Playwright e loop de qualidade | `tests/` | `.agents/subagents/qa-verifier.md` |

---

## 3. Grafo Conectado (Fan-Out Paralelo, Join & Loops)

Paste this code at mermaid.live to see the picture:

```mermaid
flowchart TD
  Operator --> Lead
  Lead --> CodeIndex
  Lead --> Memory
  Lead -->|world map roofs stairs arena| WorldArchitect
  Lead -->|weapons ballistics scopes armor| CombatBallistics
  Lead -->|net host sync f1 loot respawn| MultiplayerSync
  Lead -->|fps webgpu zombies vehicles audio| RendererPerf
  Lead -->|html css hud spawn minimap| UiHudUx
  WorldArchitect -->|patch and tests| QaVerifier
  CombatBallistics -->|patch and tests| QaVerifier
  MultiplayerSync -->|patch and tests| QaVerifier
  RendererPerf -->|patch and tests| QaVerifier
  UiHudUx -->|ui patch and checklist| QaVerifier
  QaVerifier -->|fail round 1 or 2 fixes| WorldArchitect
  QaVerifier -->|fail round 1 or 2 fixes| CombatBallistics
  QaVerifier -->|fail round 1 or 2 fixes| MultiplayerSync
  QaVerifier -->|fail round 1 or 2 fixes| RendererPerf
  QaVerifier -->|fail round 1 or 2 fixes| UiHudUx
  QaVerifier -->|pass report or max 2 rounds escalation| Lead
  Lead -->|final summary and approval gate| Operator
```

### Versão em Setas Simples

- `Operator` --(brief de feature/bug)--> `Lead`
- `Lead` --(lê memória e índice exato)--> `Memory` + `CodeIndex`
- `Lead` --(fan-out paralelo por domínio)--> `WorldArchitect` | `CombatBallistics` | `MultiplayerSync` | `RendererPerf` | `UiHudUx`
- `WorldArchitect` + `CombatBallistics` + `MultiplayerSync` + `RendererPerf` + `UiHudUx` --(join: patches + testes)--> `QaVerifier`
- `QaVerifier` --(se falhar, máx. 2 rodadas com correções exatas)--> subagente responsável
- `QaVerifier` --(passou ou estourou 2 rodadas)--> `Lead` --(entrega validada / aprovação)--> `Operator`

---

## 4. Loops de Qualidade, Memória & Expansão

- **Loop de Qualidade (Máx. 2 Rodadas):** Toda mudança passa pelo `qa-verifier` (`npm run build`, `npm run lint`, `npm test`, `npm run index:code` e, se houver impacto visual/runtime, Playwright headless). Se um check falhar, o `qa-verifier` devolve a lista exata de correções ao subagente responsável (máx. 2 rodadas; persistindo, escala ao Operador com causa exata).
- **Loop de Melhoria Contínua (Semanal / Marco):** O `lead-orchestrator` analisa `.agents/CODE_INDEX.json` e `.agents/memory.md`, identifica o maior gargalo restante (ex.: próximo subsistema a extrair de `public/js/game-main.js` ou ajuste em prompt de subagente) e propõe **UMA** melhoria cirúrgica para aprovação do Operador.
- **Protocolo de Expansão:** Para adicionar um novo subagente ou módulo:
  1. Crie `.agents/subagents/<novo-subagente>.md` no formato padrão (`JOB`, `OWNED FILES`, `INPUT`, `OUTPUT`, `DONE WELL`, `NEVER`, `HANDS WORK TO`, `ASK ME FIRST`).
  2. Registre o nó e as arestas em `.agents/agents-graph.json`.
  3. Atualize a tabela e o grafo neste `AGENTS.md`.
  4. Rode `npm run index:code && npm run build && npm test`.
