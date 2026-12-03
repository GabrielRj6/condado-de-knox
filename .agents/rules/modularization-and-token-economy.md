# Regra Permanente — Modularização, Decomposição & Economia de Tokens

> **STATUS:** PERMANENTE · SEMPRE ATUALIZADA · EXPANSÍVEL · OBRIGATÓRIA EM TODA SESSÃO  
> **Escopo:** Todo código, script, teste e agente do projeto **Condado de Knox**.

---

## 1. Lei de Ferro de Economia de Tokens por Sessão

1. **Índice Primeiro (Zero Leitura Cega):** Antes de abrir qualquer arquivo com mais de 400 linhas, consulte `.agents/CODE_INDEX.json` ou use um único `grep -nE` direcionado para descobrir o arquivo e o intervalo exato de linhas. **Nunca** despeje `public/js/game-main.js` inteiro no contexto.
2. **Leitura Cirúrgica por Janela:** Ao tocar em `public/js/game-main.js`, leia apenas a janela exata (120–250 linhas ao redor do símbolo-alvo) indicada pelo índice.
3. **Um Domínio = Um Arquivo Pequeno:** Todo subagente lê e edita prioritariamente apenas os seus `ownedPaths` listados em `.agents/agents-graph.json`.
4. **Edições Cirúrgicas:** Em arquivos existentes, use sempre substituições localizadas (`replace_file_content` / `multi_replace_file_content`). Nunca reescreva um arquivo inteiro para alterar poucas linhas.
5. **Testes & Verificação em Lote:** Agrupe checagens relacionadas (build + lint + testes) em uma única passada final após concluir as edições.

---

## 2. Regras de Modularização & Decomposição (Nunca Regredir)

| Camada | Diretório / Arquivo | Regra Rígida | Limite Alvo |
|---|---|---|---|
| **Shell HTML** | `public/index.html` | Apenas estrutura HTML + links CSS/JS. Proibido reinjetar `<style>` ou `<script type="module">` monolítico. | `< 2.000 linhas` (guard em `tools/check-syntax.mjs`) |
| **Estilos HUD/Menus** | `public/css/knox-hud.css` | Todo CSS vive em `public/css/`. Se passar de 1.200 linhas, dividir em `hud.css`, `menus.css`, `spawn-modal.css`. | `< 1.200 linhas/arquivo` |
| **Catálogos Puros (Dados)** | `public/js/data/*.js` | Armas, munições, presets gráficos, clima, balanceamento e skins — zero estado mutável de cena. | `< 600 linhas/arquivo` |
| **Lógica Pura Testável** | `public/js/logic/*.js` | Toda matemática, física, IA, colisão, autoridade PvP, loot respawn, layout de Arena e geração determinística. 100% testável via `node:test` sem DOM/Three.js. | `< 1.200 linhas/arquivo` |
| **Barrel Facade** | `public/js/tactical-logic.js` | Apenas `export * from './logic/...'`. Zero implementações novas aqui. | `< 60 linhas` (guard em `tools/check-syntax.mjs`) |
| **Subsistemas Runtime** | `public/js/systems/*.js` | Sistemas independentes de engine (ex.: `sound-engine.js`, futuros `minimap-renderer.js`, `network-peer.js`, `world-builders.js`, `hud-controller.js`). Recebem dependências via construtor/injeção, sem globais implícitas. | `< 1.300 linhas/arquivo` |
| **Orquestrador Runtime** | `public/js/game-main.js` | **Proibido crescer indefinidamente.** Regra do Escoteiro: qualquer nova feature com >80 linhas de lógica deve nascer em `public/js/logic/`, `public/js/data/` ou `public/js/systems/`, deixando em `game-main.js` apenas a cola fina. | Redução progressiva contínua |

---

## 3. Regra de Decomposição Progressiva de `public/js/game-main.js`

Sempre que uma tarefa exigir mexer profundamente em uma área de `public/js/game-main.js`, avalie extrair aquele subsistema coeso para `public/js/systems/` com injeção explícita de contexto (`ctx`):
1. `public/js/systems/minimap-and-spawn-ui.js` (Minimap HUD + Spawn Modal + Loadout Picker)
2. `public/js/systems/network-peer.js` (PeerJS Host/Client + Relay F1 + Heartbeat Alt-Tab)
3. `public/js/systems/arena-builder.js` (Construção 3D da Arena PvP + Pads de Respawn)
4. `public/js/systems/building-builders.js` (Casas, Prédios, Escadas e Telhados Sólidos)
5. `public/js/systems/weapons-viewmodel.js` (PBR armas 3D, lunetas, recuo visual, viewmodel 1P/3P)

---

## 4. Manutenção Obrigatória (Sempre Atualizada e Expansível)

Ao concluir **qualquer** entrega estrutural ou criação/extração de módulo:
1. Execute `npm run index:code` para manter `.agents/CODE_INDEX.json` sincronizado.
2. Execute `npm run build && npm run lint && npm test` (o `tools/check-syntax.mjs` bloqueia regressões de sintaxe, bloat no `index.html`, quebra do barrel ou subagente sem prompt).
3. Atualize `.agents/memory.md` com novas invariantes, bugs evitados ou métricas de redução de linhas.
4. Ao surgir um novo domínio (ex.: crafting, inventário avançado, clima dinâmico, bots PvP), crie um novo subagente em `.agents/subagents/<nome>.md`, conecte-o em `.agents/agents-graph.json` e atualize `AGENTS.md`.
