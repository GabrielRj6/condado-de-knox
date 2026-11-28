# CONDADO DE KNOX — Atualização 7
Travamento na entrada, otimização, bugs, balística/hitbox e coletes/capacetes.

## Regras para quem for implementar
1. Crie um ponto de restauração antes (`tools/knox-restore-point.mjs`).
2. Faça uma fase por vez, na ordem abaixo. Rode `npm test` ao fim de cada uma.
3. Itens **[CONFIRMADO]** foram verificados no código. Itens **[VERIFICAR]** são hipóteses: confirme no código antes de mudar e diga o que encontrou.
4. Quem escreveu este documento **não leu** `public/index.html`, `public/js/tactical-logic.js`, `public/js/asset-library.js`, `public/knox-persistence.js` nem `api/servers.js`. Nomes de funções desses arquivos vêm de um índice parcial: confira.
5. Não quebre o que existe: multiplayer, persistência, veículos, anexos, penetração de materiais.
6. PvP estilo DayZ: **sem hitmarker em jogadores**. O único sinal de acerto é sangue no ponto do impacto.

---

## Fase 1 — Travamento ao entrar

### 1.1 Medir primeiro [VERIFICAR]
Registre com `performance.mark/measure` o tempo de cada etapa: HTML/JS, modelos GLB, texturas, scan OSM, geração do mundo, criação de personagens/zumbis, compilação de shaders e primeiro frame. Mostre no console e no painel F1. Teste como host e como convidado.

### 1.2 Arquivos sem compressão nem revalidação [CONFIRMADO] — `server.mjs`, linhas 880–904
HTML e JS são enviados sem gzip/brotli, com `no-cache` e sem `ETag`/`Last-Modified`: tudo é baixado de novo a cada entrada. O `index.html` tem cerca de 28 mil linhas.
**Fazer:** usar `express.static` (mantendo `/vendor/*` e os MIME atuais) com `ETag`, mais compressão para HTML/JS/JSON.

### 1.3 Save grande demais nunca chega [CONFIRMADO no módulo] — `knox-persistence.js`, linhas 185–196 e 814–819
`splitMessage` lança erro acima de 2,4 milhões de caracteres. `_send` só registra o erro e não envia: o cliente fica esperando para sempre. Se o hook `chunksNear` não existir ou falhar, `_worldMsg` manda o mundo **inteiro**.
**Fazer:** confirmar que `chunksNear` está implementado; se a mensagem for grande demais, reduzir o raio ou enviar o mundo em lotes; o cliente precisa de timeout com mensagem de erro e "tentar de novo".

### 1.4 Queda falsa depois de um travamento [VERIFICAR] — `knox-persistence.js`, linhas 500–504 e 1065–1069
O limite do heartbeat é 10 s (30 s no host enquanto `joining`). Se a thread principal congelar na geração do mundo, o timer do cliente pode disparar `onTimeout` antes de processar as respostas já recebidas.
**Fazer:** se o próprio timer atrasou muito, renovar `lastPong` em vez de desconectar; só marcar `online` depois do mundo pronto; gerar o mundo em fatias ou em Web Worker.

### 1.5 Carregamento [VERIFICAR] — `index.html`, `asset-library.js`
- Carregar no início só o necessário (personagem escolhido, arma na mão, zumbis próximos); o resto sob demanda.
- Compilar shaders antes do primeiro frame (`renderer.compileAsync`).
- Gerar chunks com orçamento por frame (ex.: 4–6 ms).
- Tela de carregamento com etapa e porcentagem.
- Convidados em `http://IP` caem em WebGL2 (sem WebGPU). Testar e otimizar esse caminho. Os certificados em `certs/` ativam HTTPS.

### 1.6 Mapa real: espera e buracos [CONFIRMADO] — `server.mjs`
- Linhas 214–261: a API OSM tem timeout de 12 s e o Overpass mais 12 s. A espera pode passar de 20 s. Mostrar progresso e guardar o resultado por coordenada.
- Linhas 232–246: se só 1 dos 4 quadrantes responder, o mapa é aceito incompleto, sem aviso. Repetir os que falharam e avisar.
- Linhas 780–801: se o OSM falhar, a resposta ainda é `ok: true` com listas vazias. O cliente deve tratar `warnings` e não gerar um mapa vazio em silêncio.

---

## Fase 2 — Balística e hitbox (prioridade alta)

**Sintoma:** mirando na cabeça de certos zumbis, o tiro às vezes não acerta.

### 2.1 Visualizar antes de corrigir
No F1, desenhar as hitboxes de zumbis e jogadores, a linha de cada bala, o ponto de impacto e o motivo do erro (parede, distância, queda, sem hitbox).

### 2.2 Causas prováveis [VERIFICAR todas]
- Raycast em `SkinnedMesh` usando pose de repouso ou `boundingSphere`/`boundingBox` desatualizados.
- Hitbox de cabeça em altura fixa, sem seguir o osso (andando, correndo, atacando, agachado, rastejando, caindo).
- Variantes (gigante, saltador, rápido) e modelos novos com escala ou nome de osso diferente.
- LOD (`computeZombieUpdatePolicy`) reduzindo animação ou deixando zumbi distante sem hitbox atualizada.
- `matrixWorld` não atualizada antes do teste.
- Filtro por grade (`collectGridCellsAlongRay`) ignorando zumbi na borda de uma célula.
- Bala rápida atravessando entre dois frames (teste por ponto em vez de segmento).
- Câmera em 3ª pessoa e cano da arma apontando para lugares diferentes.
- Queda da bala e zeragem da luneta desalinhadas com o retículo.
- Convidado vendo o alvo interpolado (no passado) e o host calculando na posição atual.

### 2.3 Como deve ficar
- Hitboxes em cápsulas/esferas presas aos ossos: cabeça, pescoço, tórax, abdômen, braços, pernas. As mesmas regras para zumbis e jogadores.
- Cada modelo tem um mapa de ossos. Modelo sem mapa gera erro visível, não falha em silêncio.
- Cada bala testa o **segmento** percorrido no frame contra as cápsulas; vale o primeiro contato.
- A pose usada no acerto é a mesma desenhada na tela, inclusive em LOD (atualizar o alvo na hora do teste).
- Host é a autoridade (`createHostPvpAuthority`), com compensação de atraso limitada (histórico curto de posições).
- Cabeça continua valendo como cabeça com capacete: a proteção entra no dano, não na hitbox.

### 2.4 Testes
Em `tests/tactical-logic.test.mjs`: tiro no centro e na borda da cabeça, alvo agachado/deitado, cada escala de zumbi, bala atravessando alvo fino num frame longo, tiro a 10/100/300 m com zeragem.

---

## Fase 3 — Coletes e capacetes

### 3.1 Itens

| Item | Nível | Protege | Redução de dano inicial | Peso |
|---|---|---|---|---|
| Boné / capacete de moto | 1 | cabeça | 20% | baixo |
| Capacete policial | 2 | cabeça | 40% | médio |
| Capacete militar | 3 | cabeça | 55% | alto |
| Colete leve | 1 | tórax | 20% | baixo |
| Colete policial | 2 | tórax, abdômen | 35% | médio |
| Colete militar (plate carrier) | 3 | tórax, abdômen | 50% | alto |

Valores são ponto de partida: ajustar ao dano atual das armas e deixar numa tabela única.

### 3.2 Regras
- Braços, pernas e pescoço não são protegidos.
- Cada acerto gasta durabilidade; a proteção cai junto e o item quebra em 0.
- Munição perfurante, sniper e antimaterial ignoram parte da proteção. Barrett na cabeça ou no tórax continua letal.
- Zumbi também causa menos dano em área protegida.
- Peso afeta stamina e corrida.
- Sem hitmarker novo: manter o sangue no ponto do impacto, com ou sem proteção.

### 3.3 Integração
- Slots `helmet` e `vest` no inventário, com arrastar, equipar, largar e saquear de corpos.
- Loot: militar em delegacias e áreas militares; leve em casas e comércios.
- Modelo 3D visível no personagem, preso aos ossos da cabeça e do tronco, em todos os personagens selecionáveis, na 1ª pessoa sem tapar a câmera, e nos outros jogadores.
- Dano calculado no host. Clientes só recebem o resultado.
- Persistência: `equipment.helmet`, `equipment.vest` e `durability` do item **já passam** por `sanitizeSave` [CONFIRMADO]. Conferir o limite de 16 slots (`LIMITS.maxSlots`), `snapshotPlayer`, `ItemLedger` (sem duplicar) e a restauração ao voltar.

---

## Fase 4 — Bugs e segurança

| # | Problema [CONFIRMADO] | Onde | Correção |
|---|---|---|---|
| 1 | Qualquer pessoa que acesse o servidor lê a chave do Google Maps | `server.mjs` 722–725 | Não devolver a chave a convidados; o mapa já é compartilhado por `/api/worlds` |
| 2 | `.env`, `.env.local` e `certs/` não estão ignorados | `.gitignore` | Adicionar; se já foram enviados ao Git, trocar a chave e o certificado |
| 3 | `/api/servers` aceita corpo sem limite de tamanho | `server.mjs` 853–856 | Usar `readRequestBody` com limite (também preserva acentos entre pedaços) |
| 4 | Sala expira do cache 2 h após o último envio, mesmo em uso | `server.mjs` 41–47, 811–823 | Renovar `updatedAt` na leitura e enquanto a sala existir |
| 5 | Qualquer um pode sobrescrever o mapa de outra sala | `server.mjs` 827–843 | Exigir um token do host |
| 6 | "Itaú" e "Assaí" acentuados não são reconhecidos (`\b` não funciona após letra acentuada) | `server.mjs` 396, 410 | Remover acentos antes das regex |
| 7 | O `.bat` abre o navegador antes de o servidor subir | `INICIAR_LOCAL.bat` 32–33 | Abrir só depois que a porta responder |
| 8 | `npm run lint/build` não verificam o jogo, só 2 arquivos do servidor | `package.json` | Incluir `public/js/*.js` e `knox-persistence.js` |
| 9 | README fala em Git LFS; `.gitattributes` diz que não usa | `README.md` | Atualizar o README |

**[VERIFICAR]** Existem `knox-persistence.js` na raiz e em `public/`. O jogo usa o de `public/`. Compare os dois (os achados deste documento vêm de uma cópia anexada) e deixe uma fonte só.

---

## Fase 5 — Desempenho em jogo [VERIFICAR]
Medir FPS, tempo de frame, draw calls, triângulos e memória antes e depois. Procurar:
- alocações por frame (`new Vector3`, arrays, raycasters);
- objetos repetidos sem instancing;
- sombras e luzes demais;
- animação de zumbis fora da tela;
- `geometry`/`material`/`texture` não liberados ao descarregar chunk ou remover entidade;
- texturas maiores que o necessário.

---

## Pronto quando
- [ ] Host e convidado entram sem congelar, com os tempos medidos antes e depois.
- [ ] Tiro na cabeça acerta em todos os zumbis e poses, conferido com o debug ligado.
- [ ] Coletes e capacetes funcionam em solo e multiplayer e voltam após reconectar.
- [ ] `npm test` passa.
- [ ] Relatório final: o que foi confirmado, o que era hipótese errada e o que ficou pendente.
