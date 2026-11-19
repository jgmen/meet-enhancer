# Salas em tempo real (Cloudflare Worker)

Backend mínimo que permite a duas ou mais instâncias da extensão, na mesma reunião do Meet, se reconhecerem e trocarem mensagens. Um Worker recebe as requisições e cada código de reunião (`abc-defg-hij`) corresponde a um Durable Object com SQLite, que guarda a sala e mantém os WebSockets com a Hibernation API.

```
extensão (content script)                          Cloudflare
  room.js       ── POST /rooms/:code[/join|/invite] ─▶ Worker ─▶ Durable Object "Room" (um por código)
  room-transport.js ── WSS /rooms/:code/ws ─────────▶           SQLite: meta (convite), participants (tokens)
```

## Autorização

O código da reunião **só nomeia a sala**. Entrar exige um token de participante emitido pelo servidor:

1. **Criar** (`POST /rooms/:code`): a primeira instância cria a sala e vira `owner`. Recebe um token próprio e um **convite** (segredo de 256 bits). Se a sala já existe, responde `409 room_exists`.
2. **Pedir para entrar (padrão):** quem chega a uma sala que já existe abre um WebSocket com o subprotocolo `knock`, sem credencial. O servidor sorteia um código de 4 dígitos, mostrado a quem pede e a todos os participantes conectados, inclusive os que se conectarem depois. Na extensão, aparece um aviso no canto inferior esquerdo com **Permitir** e **Recusar**. Qualquer participante decide, e vale a primeira decisão. Ao permitir, o servidor cria um token `guest` e o entrega por esse mesmo socket, então só quem pediu o recebe. O socket fecha com `4002`. Ao recusar, fecha com `4003`. Se quem pediu sair antes, o pedido desaparece para todos. O código serve para conferir na chamada quem está pedindo ("seu código é 4821?"): quem só sabe o código da reunião também consegue pedir, mas aparece com outro número. Ficam no máximo 10 pedidos pendentes por sala; o 11º fecha com `4429`.
3. **Convite (dispensa a aprovação):** qualquer participante pode compartilhar o convite (`<código>.<segredo>`) ou o link `https://meet.google.com/<código>#mex-invite=…`. Com `POST /rooms/:code/join` e `{ invite }`, quem tem o convite recebe um token `guest` direto. Para desligar o pedido automático e exigir convite, use `autoKnock: false` em `room-config.js` ou `chrome.storage.local.set({ meetRoomAutoKnock: false })`.
4. **Conectar** (`GET /rooms/:code/ws`): o token vai no subprotocolo `auth.<token>`, nunca na URL. Um token inválido ou expirado fecha a conexão com o código `4401`, e o cliente apaga a credencial.

O servidor guarda apenas hashes SHA-256 de tokens e convites. O `participantId`, o papel e o remetente (`from`) de cada mensagem saem do socket autenticado: campos enviados pelo cliente são descartados. Tokens valem 12 h, renovadas a cada conexão. Qualquer participante pode gerar um convite novo (`POST /rooms/:code/invite`), o que invalida o anterior sem desconectar ninguém. Todos na sala têm os mesmos direitos: quem criou a sala é registrado como `owner`, mas isso não dá nenhum poder a mais. Uma sala vazia por 30 min é apagada, com convite e tokens.

**Isolamento:** cada código tem um Durable Object próprio. Tokens são procurados só no SQLite daquela sala e as mensagens só circulam entre os sockets dela. Um token da sala A é recusado na sala B (`4401`), e destinatários de outra sala são tratados como inexistentes (`peer_not_found`).

**Limites:** frames de até 64 KiB, somente texto JSON. Corpos HTTP de até 1 KiB. 60 mensagens por segundo por conexão. O Canvas divide atualizações maiores (imagens, por exemplo) em pedaços e envia no máximo 40 por segundo. Tipos aceitos: `msg` e `ack`. `id` com `[A-Za-z0-9_-]{1,64}` e `to` no formato UUID. Origens de navegador fora de `ALLOWED_ORIGINS` recebem `403`. Esse filtro é higiene contra outros sites, não autorização, porque clientes fora do navegador forjam `Origin`.

**Limitações conhecidas:** qualquer pessoa que conheça o código pode criar a sala antes dos participantes legítimos e ocupá-la até ela esvaziar por 30 min. Isso nega o serviço, mas não dá acesso às mensagens de ninguém. Não há limite de taxa nos endpoints HTTP: para produção, adicione uma regra de Rate Limiting da Cloudflare em `/rooms/*`. Quem tem o convite pode repassá-lo. As mensagens passam em claro pelo Worker (TLS no transporte, sem criptografia ponta a ponta).

## Protocolo

Cliente → servidor (texto JSON; `"ping"` puro é respondido com `"pong"` pelo runtime, sem acordar o objeto):

```json
{ "type": "msg", "id": "a1b2", "data": { "type": "test", "message": "hello" } }
{ "type": "msg", "id": "a1b3", "to": "<participantId>", "ack": true, "data": { "type": "ping" } }
{ "type": "ack", "id": "a1b3", "to": "<remetente>" }
```

Participantes também enviam `{ "type": "approve" | "deny", "id": "<requestId>" }`.

Servidor → cliente: `welcome { self, peers, requests, meeting }`, `knock { request }`, `knock-resolved { requestId, approved, cancelled? }`, `peer-joined { peer }`, `peer-left { peer }`, `msg { id, from, data, ack, ts }`, `ack { id, from }`, `error { code, id? }`. Fechamentos: `4401` (não autorizado, não reconectar) e `4001` (substituída por outra aba com a mesma credencial). Quem pede para entrar recebe `knock-pending { request }` e depois `approved { participantId, token, role, expiresAt }` ou `denied`.

## Configurar a Cloudflare

Requisitos: Node 22+ (os testes usam o WebSocket nativo) e uma conta Cloudflare. O plano gratuito inclui Durable Objects com SQLite.

```sh
cd server
npm install            # npm 12 pede aprovação dos scripts de esbuild/workerd, já listados em allowScripts
npx wrangler login     # ou: export CLOUDFLARE_API_TOKEN=... (permissão "Workers Scripts: Edit") e CLOUDFLARE_ACCOUNT_ID=...
```

Não há segredos a configurar: o Worker não usa chaves, e o endereço dele na extensão é público. Se quiser aceitar outras origens, edite `ALLOWED_ORIGINS` em [wrangler.jsonc](wrangler.jsonc).

## Executar localmente

**Não precisa de conta na Cloudflare:** o `wrangler dev` executa o Worker e o Durable Object na sua máquina.

**Aviso de rede local:** a página do Meet é `https://` e o servidor local é `127.0.0.1`, então o Chrome mostra um pedido de **acesso à rede local** na primeira conexão. Clique em **Permitir**. Enquanto ninguém responde, a requisição fica parada: a extensão desiste depois de 15 s e tenta de novo. Os testes automáticos iniciam o Chromium com `--disable-features=LocalNetworkAccessChecks`. Com o Worker publicado em `https://…workers.dev`, o pedido não aparece.

```sh
cd server
npm run dev            # http://127.0.0.1:8787, estado em server/.wrangler/ (ignorado no git)
npm test               # sobe um wrangler dev temporário e roda os testes de protocolo
```

O endereço do servidor não aparece na interface (nem no popup, nem no Meet). O padrão é o Worker publicado, definido em [room-config.js](../extension/room-config.js): a extensão descompactada (testes) já conecta sem configurar nada. O build ([scripts/build-store.py](../scripts/build-store.py)) mantém esse valor; `--server <url>` troca só no pacote e `--server off` gera sem tempo real. Para apontar a extensão para o servidor local durante o desenvolvimento:

1. Abra `chrome://extensions`, ative o **Modo do desenvolvedor** e clique em **service worker** na Meet Enhancer.
2. No console que abrir, rode `chrome.storage.local.set({ meetRoomServer: 'http://127.0.0.1:8787' })`.

As abas do Meet reconectam na hora. O botão **Test connection** do popup testa o caminho real, a partir da aba do Meet, e avisa se o Chrome bloqueou o acesso à rede local.

`chrome.storage.local.remove('meetRoomServer')` volta ao valor de [room-config.js](../extension/room-config.js) (o Worker publicado). Um valor vazio desativa o tempo real: nenhuma requisição sai da extensão.

## Deploy

```sh
cd server
npx wrangler deploy    # imprime https://meet-enhancer-rooms.<subdomínio>.workers.dev
ROOMS_URL=https://meet-enhancer-rooms.<subdomínio>.workers.dev npm test   # mesmos testes contra a produção
```

Se o endereço mudar, troque `server` em [extension/room-config.js](../extension/room-config.js) (ou só no pacote, com `--server`) e recarregue a extensão em `chrome://extensions`. A migração `v1` cria a classe `Room` como Durable Object SQLite. Mudanças futuras de classe exigem uma nova migração. Logs: `npx wrangler tail`.

## Testar com dois navegadores

Use dois perfis do Chrome, ou Chrome e Chromium, porque cada perfil é uma instância com credencial própria.

1. Nos dois, carregue [extension/](../extension/) em `chrome://extensions` (modo do desenvolvedor → **Carregar sem compactação**) e configure o servidor pelo ícone da extensão, como acima.
2. **Navegador A:** entre na reunião. A extensão cria a sala e conecta como `owner`.
3. **Navegador B:** entre na mesma reunião. Aparece **"Asking to edit the shared Canvas"**, com um código de 4 dígitos. Em A, aparece **"Someone wants to edit the shared Canvas"** com o mesmo código: confira e clique em **Allow**. B conecta, e o Canvas passa a sincronizar.
   Pelo convite, sem aprovação: no DevTools de A, contexto **Meet Enhancer**, rode `await MeetRoom.current().inviteLink()` e abra o link em B (ou `await MeetRoom.current().join('<link>')` na aba de B).
4. Troque mensagens. Em B (contexto Meet Enhancer):
   ```js
   const c = MeetRoom.current().connection;
   c.on('message', (m) => console.log('B recebeu', m));
   [...c.peers.keys()]                                   // participantes descobertos
   ```
   Em A:
   ```js
   const c = MeetRoom.current().connection;
   c.on('message', (m) => console.log('A recebeu', m));
   c.send({ type: 'test', message: 'hello' });           // para todos
   await c.ping([...c.peers.keys()][0]);                 // ida e volta confirmada, em ms
   ```
5. Desconexão e reconexão: feche a aba B (A recebe `peer-left`) e reabra a reunião em B. Ela reconecta sozinha com a credencial salva, sem convite. Desligar a rede ou parar o `wrangler dev` mostra o backoff (`c.status === 'reconnecting'`) e a volta automática.
6. Isolamento: abra outra reunião em B. Sem convite daquela sala, B fica em `MeetRoom.current().state === 'needs-invite'` e não conecta.
7. Canvas compartilhado: abra o **Canvas** nos dois navegadores. Texto, páginas e quadros do Excalidraw aparecem no outro em menos de meio segundo. Se um dos dois fechar a aba e voltar, ao abrir o Canvas ele recebe o que mudou enquanto esteve fora.

Os mesmos cenários são automatizados com perfis Chromium e o fixture do Meet em [tests/extension/room-smoke.cjs](../tests/extension/room-smoke.cjs) (sala) e [tests/extension/canvas-sync-smoke.cjs](../tests/extension/canvas-sync-smoke.cjs) (Canvas):

```sh
REA_PLAYWRIGHT_MODULE=/caminho/para/playwright-core node tests/extension/room-smoke.cjs
REA_PLAYWRIGHT_MODULE=/caminho/para/playwright-core node tests/extension/canvas-sync-smoke.cjs
```

O resultado mais recente fica em [artifacts/extension/room-test-results.json](../artifacts/extension/room-test-results.json).
