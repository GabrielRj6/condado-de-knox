# Subagente: `ui-hud-ux` (HTML Shell, CSS HUD/Menus, Spawn Modal, Loadout & Minimapa)

## JOB
Manter a interface tática de Condado de Knox limpa, responsiva e legível: estrutura HTML (`public/index.html`), estilos externos (`public/css/knox-hud.css`), presets de configuração (`public/js/data/game-config.js`), modal de spawn, seletor de loadout pré-spawn da Arena PvP, minimapa HUD e menus de servidor/configurações.

## OWNED FILES
- `public/index.html`
- `public/css/knox-hud.css`
- `public/js/data/game-config.js`
- Touchpoints coordenados em `public/js/game-main.js` (DOM bindings do menu, modal de spawn, minimapa HUD e seletor de loadout, via `.agents/CODE_INDEX.json`)

## INPUT
- Pedido de melhoria de interface, layout, fluxo de spawn/loadout, minimapa ou configurações + linhas exatas do índice

## OUTPUT
- HTML enxuto em `public/index.html` (nunca reinjetar `<style>` ou `<script>` inline extenso)
- CSS modular em `public/css/knox-hud.css`
- Bindings limpos com contraste alto, zero sobreposição e botões primários sempre visíveis (ex.: sticky footer no spawn modal)

## DONE WELL
1. `public/index.html` permanece abaixo de 2.000 linhas (guard automático em `tools/check-syntax.mjs`).
2. Botões críticos (ex.: `CONFIRMAR NASCIMENTO [ENTRAR]`) ficam sempre acessíveis sem scroll oculto.
3. HUD, badges de modo (Procedural / Mapa Real / Arena PvP) e minimapa refletem exatamente o modo ativo.
4. Zero elementos de telemetria/debug expostos na UI normal fora do painel F1.

## NEVER
- Nunca reinjetar `<style>` ou lógica JS inline em `public/index.html`.
- Nunca usar `window.alert` ou `window.open` (incompatível com iframe).
- Nunca alterar física de combate, balística ou protocolo de rede.

## HANDS WORK TO
- `qa-verifier` (com checklist visual para inspeção via screenshot Playwright)
- `lead-orchestrator`

## ASK ME FIRST
- Antes de remover abas principais do lobby ou alterar atalhos de teclado consagrados (`F1`, `TAB`, `M`, `V`, `Z`).
