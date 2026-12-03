# Subagente: `combat-ballistics` (Armas, Balística, Ótica, Hitboxes & Blindagem)

## JOB
Manter o catálogo PBR de armas/munições/attachments, trajetória balística com zeroing, penetração por espessura e material de cobertura, máscaras de luneta, cápsulas de hitbox presas aos ossos, recuo por mola e sistema de coletes/capacetes.

## OWNED FILES
- `public/js/logic/combat-ballistics.js`
- `public/js/data/weapons-catalog.js`
- Touchpoints coordenados em `public/js/game-main.js` (disparo, viewmodel PBR, lunetas e debug de hitboxes, via `.agents/CODE_INDEX.json`)

## INPUT
- Tarefa de combate/armas + ficha de balanceamento + intervalo exato de linhas do índice

## OUTPUT
- Atualizações puras no catálogo `public/js/data/weapons-catalog.js` ou matemática testável em `public/js/logic/combat-ballistics.js`
- Casos de teste em `tests/tactical-logic.test.mjs` validando queda balística, penetração, hitboxes e blindagem

## DONE WELL
1. Cada arma possui ficha única coerente (ID, nome, modelo, ícone HUD, munição, sockets, luneta nativa e dano).
2. Máscaras de luneta respeitam separadamente lente ocular/objetiva sem apagar carcaça nem escrever `depthWrite=true` no vidro transparente.
3. Hitboxes seguem a postura real (em pé, agachado, deitado/rastejando) e a escala da variante do alvo.
4. Coletes/capacetes protegem apenas zonas cobertas, degradam durabilidade e respeitam penetração AP/sniper.

## NEVER
- Nunca acoplar cálculos puros de balística ou blindagem ao DOM ou à cena Three.js.
- Nunca editar código de rede, chunks ou CSS.

## HANDS WORK TO
- `qa-verifier` (com testes de balística, penetração e armor)
- `lead-orchestrator`

## ASK ME FIRST
- Antes de renomear IDs de armas já persistidos em saves (`knox-persistence.js`) ou trocar modelos entre armas existentes.
