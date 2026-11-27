# Salas em tempo real (Cloudflare Worker)

Backend mínimo que permite a duas ou mais instâncias da extensão, na mesma reunião do Meet, se reconhecerem e trocarem mensagens. Um Worker recebe as requisições e cada código de reunião (`abc-defg-hij`) corresponde a um Durable Object com SQLite, que guarda a sala e mantém os WebSockets com a Hibernation API.

```
extensão (content script)                          Cloudflare
  room.js       ── POST /rooms/:code[/enter|/join|/invite] ─▶ Worker ─▶ Durable Object "Room" (um por código)
  room-transport.js ── WSS /rooms/:code/ws ─────────▶           SQLite: meta (convite), participants (tokens)
```

## Autorização

O código da reunião **só nomeia a sala**. Entrar exige um token de participante emitido pelo servidor.

### Chave de acesso (como funciona hoje)

A extensão é usada por um grupo fechado (alunos e professores de uma escola) e é distribuída de forma privada. Por isso, a forma padrão de entrar é uma **chave de acesso do grupo**, que vem dentro do build:

- A chave fica em `key` no [room-config.js](../extension/room-config.js). O Worker guarda a mesma chave no segredo `ACCESS_KEYS`.
- Ao abrir uma reunião, a extensão chama `POST /rooms/:code/enter` com `{ key }`. Com a chave certa, o servidor cria a sala se ela ainda não existir e devolve um token `member` na hora. **Não há dono, pedido de entrada, aprovação, código de 4 dígitos nem convite.** Todos na sala são iguais.
- Quem chega antes ou depois de qualquer outra pessoa entra do mesmo jeito. A ordem de chegada não importa, e a sala não depende de ninguém continuar conectado. Antes, quem chegava com a sala vazia mas ainda existente (até 30 min depois de todos saírem) pedia para entrar e ficava esperando uma aprovação que ninguém podia dar.
- Se o token deixa de valer (a sala foi apagada depois de 30 min vazia), a extensão apaga a credencial e entra de novo com a chave, sem mostrar nada.
- Chave errada: `403 invalid_key`. Servidor sem chaves configuradas: `404 keys_disabled`. Nesses casos, e com um servidor antigo que não tem `/enter`, a extensão usa o fluxo antigo (criar, pedir para entrar, convite) descrito abaixo. Versões antigas da extensão também continuam funcionando, porque esse fluxo segue no servidor.
- `ACCESS_KEYS` aceita várias chaves separadas por vírgula. Para trocar a chave sem derrubar ninguém: adicione a nova ao segredo, publique a extensão com a nova chave e, quando todos tiverem atualizado, remova a antiga.

**O que a chave protege, e o que não protege:** ela vai dentro do pacote da extensão, então qualquer pessoa com o pacote consegue lê-la. Ela impede que alguém sem o build da escola entre nas salas. Não impede que alguém que tenha o pacote e saiba o código de uma reunião entre na sala dela. Para um grupo fechado com distribuição privada, isso basta. O repositório também precisa continuar privado, porque a chave está no código.

**Antes de lançar para o público:** uma chave embutida no build não serve para uso público. A chave passará a ser **configurável**: cada grupo (escola, turma) recebe a própria chave e a digita nas configurações da extensão. O `room.js` já lê `chrome.storage.local.meetRoomKey` antes do valor do build, então falta só o campo na tela de configurações e tirar a chave do `room-config.js`. Para outro nível de segurança, a alternativa é exigir login com a conta Google do domínio da escola, verificado no servidor.

### Fluxo sem chave (versões antigas ou servidor sem `ACCESS_KEYS`)

1. **Criar** (`POST /rooms/:code`): a primeira instância cria a sala e vira `owner`. Recebe um token próprio e um **convite** (segredo de 256 bits). Se a sala já existe, responde `409 room_exists`.
2. **Pedir para entrar (padrão):** quem chega a uma sala que já existe abre um WebSocket com o subprotocolo `knock`, sem credencial. O servidor sorteia um código de 4 dígitos, mostrado a quem pede e a todos os participantes conectados, inclusive os que se conectarem depois. Na extensão, aparece um aviso no canto inferior esquerdo com **Permitir** e **Recusar**. Qualquer participante decide, e vale a primeira decisão. Ao permitir, o servidor cria um token `guest` e o entrega por esse mesmo socket, então só quem pediu o recebe. O socket fecha com `4002`. Ao recusar, fecha com `4003`. Se quem pediu sair antes, o pedido desaparece para todos. O código serve para conferir na chamada quem está pedindo ("seu código é 4821?"): quem só sabe o código da reunião também consegue pedir, mas aparece com outro número. Ficam no máximo 10 pedidos pendentes por sala; o 11º fecha com `4429`.
3. **Convite (dispensa a aprovação):** qualquer participante pode compartilhar o convite (`<código>.<segredo>`) ou o link `https://meet.google.com/<código>#mex-invite=…`. Com `POST /rooms/:code/join` e `{ invite }`, quem tem o convite recebe um token `guest` direto. Para desligar o pedido automático e exigir convite, use `autoKnock: false` em `room-config.js` ou `chrome.storage.local.set({ meetRoomAutoKnock: false })`.
4. **Conectar** (`GET /rooms/:code/ws`): o token vai no subprotocolo `auth.<token>`, nunca na URL. Um token inválido ou expirado fecha a conexão com o código `4401`, e o cliente apaga a credencial.

O servidor guarda apenas hashes SHA-256 de tokens e convites. O `participantId`, o papel e o remetente (`from`) de cada mensagem saem do socket autenticado: campos enviados pelo cliente são descartados. Tokens valem 12 h, renovadas a cada conexão. Qualquer participante pode gerar um convite novo (`POST /rooms/:code/invite`), o que invalida o anterior sem desconectar ninguém. Todos na sala têm os mesmos direitos: quem criou a sala é registrado como `owner`, mas isso não dá nenhum poder a mais. Uma sala vazia por 30 min é apagada, com convite e tokens.

**Isolamento:** cada código tem um Durable Object próprio. Tokens são procurados só no SQLite daquela sala e as mensagens só circulam entre os sockets dela. Um token da sala A é recusado na sala B (`4401`), e destinatários de outra sala são tratados como inexistentes (`peer_not_found`).

**Limites:** frames de até 64 KiB, somente texto JSON. Corpos HTTP de até 1 KiB. 60 mensagens por segundo por conexão. O Canvas divide atualizações maiores (imagens, por exemplo) em pedaços e envia no máximo 40 por segundo. Tipos aceitos: `msg` e `ack`. `id` com `[A-Za-z0-9_-]{1,64}` e `to` no formato UUID. Origens de navegador fora de `ALLOWED_ORIGINS` recebem `403`. Esse filtro é higiene contra outros sites, não autorização, porque clientes fora do navegador forjam `Origin`.

**Limitações conhecidas:** qualquer pessoa que conheça o código pode criar a sala antes dos participantes legítimos e ocupá-la até ela esvaziar por 30 min. Isso nega o serviço, mas não dá acesso às mensagens de ninguém. Não há limite de taxa nos endpoints HTTP: para produção, adicione uma regra de Rate Limiting da Cloudflare em `/rooms/*`. Quem tem o convite pode repassá-lo. O conteúdo das mensagens é criptografado de ponta a ponta pela extensão ([room-transport.js](../extension/room-transport.js), chaves em [meet-e2ee-keys.js](../extension/meet-e2ee-keys.js)): o Worker só vê envelopes, além do código da reunião, dos ids dos participantes, do tamanho e do horário de cada mensagem. Quem entra na sala (com a chave de acesso, um convite ou uma aprovação) recebe as chaves dos outros; o código de segurança na janela **Criptografia** serve para conferir que ninguém trocou uma chave no caminho.

## Protocolo

Cliente → servidor (texto JSON; `"ping"` puro é respondido com `"pong"` pelo runtime, sem acordar o objeto):

```json
{ "type": "msg", "id": "a1b2", "data": { "type": "test", "message": "hello" } }
{ "type": "msg", "id": "a1b3", "to": "<participantId>", "ack": true, "data": { "type": "ping" } }
{ "type": "ack", "id": "a1b3", "to": "<remetente>" }
```

Participantes também enviam `{ "type": "approve" | "deny", "id": "<requestId>" }`.

Servidor → cliente: `welcome { self, peers, requests, meeting }`, `knock { request }`, `knock-resolved { requestId, approved, cancelled? }`, `peer-joined { peer }`, `peer-left { peer }`, `msg { id, from, data, ack, ts }`, `ack { id, from }`, `error { code, id? }`. Fechamentos: `4401` (não autorizado: com a chave, a extensão entra de novo; sem ela, pede para entrar) e `4001` (substituída por outra aba com a mesma credencial). Quem pede para entrar recebe `knock-pending { request }` e depois `approved { participantId, token, role, expiresAt }` ou `denied`.

## Configurar a Cloudflare

Requisitos: Node 22+ (os testes usam o WebSocket nativo) e uma conta Cloudflare. O plano gratuito inclui Durable Objects com SQLite.

```sh
cd server
npm install            # npm 12 pede aprovação dos scripts de esbuild/workerd, já listados em allowScripts
npx wrangler login     # ou: export CLOUDFLARE_API_TOKEN=... (permissão "Workers Scripts: Edit") e CLOUDFLARE_ACCOUNT_ID=...
```

O único segredo é a chave de acesso do grupo (veja **Chave de acesso**). Ele é configurado uma vez e vale para os próximos deploys:

```sh
npx wrangler secret put ACCESS_KEYS   # cole o valor de `key` do extension/room-config.js
```

Para o servidor local (`npm run dev`), a chave fica em `server/.dev.vars` (ignorado no git), na linha `ACCESS_KEYS=<chave>`. O endereço do Worker na extensão é público. Se quiser aceitar outras origens, edite `ALLOWED_ORIGINS` em [wrangler.jsonc](wrangler.jsonc).

## Executar localmente

**Não precisa de conta na Cloudflare:** o `wrangler dev` executa o Worker e o Durable Object na sua máquina.

**Aviso de rede local:** a página do Meet é `https://` e o servidor local é `127.0.0.1`, então o Chrome mostra um pedido de **acesso à rede local** na primeira conexão. Clique em **Permitir**. Enquanto ninguém responde, a requisição fica parada: a extensão desiste depois de 15 s e tenta de novo. Os testes automáticos iniciam o Chromium com `--disable-features=LocalNetworkAccessChecks`. Com o Worker publicado em `https://…workers.dev`, o pedido não aparece.

```sh
cd server
npm run dev            # http://127.0.0.1:8787, estado em server/.wrangler/ (ignorado no git)
npm test               # sobe um wrangler dev temporário e roda os testes de protocolo
```

O endereço do servidor não aparece na interface (nem no popup, nem no Meet). No build de desenvolvimento, [room-config.js](../extension/room-config.js) aponta para o **servidor local** (`http://127.0.0.1:8787`): com `npm run dev` rodando, a extensão descompactada conecta sozinha, com a chave de `server/.dev.vars`, sem mexer no Worker publicado que outras pessoas usam. Só este computador alcança o servidor local, então teste com vários perfis do Chrome. O build da loja ([scripts/build-store.py](../scripts/build-store.py)) troca o endereço local pelo Worker publicado; `--server <url>` escolhe outro e `--server off` gera sem tempo real. Para apontar a extensão para o servidor local durante o desenvolvimento:

1. Abra `chrome://extensions`, ative o **Modo do desenvolvedor** e clique em **service worker** na Meet Enhancer.
2. No console que abrir, rode `chrome.storage.local.set({ meetRoomServer: 'http://127.0.0.1:8787' })`.

As abas do Meet reconectam na hora. O botão **Test connection** do popup testa o caminho real, a partir da aba do Meet, e avisa se o Chrome bloqueou o acesso à rede local.

`chrome.storage.local.remove('meetRoomServer')` volta ao valor de [room-config.js](../extension/room-config.js) (o Worker publicado). Um valor vazio desativa o tempo real: nenhuma requisição sai da extensão.

## Deploy

```sh
cd server
npx wrangler deploy    # imprime https://meet-enhancer-rooms.<subdomínio>.workers.dev
ROOMS_URL=https://meet-enhancer-rooms.<subdomínio>.workers.dev ROOMS_KEY=<chave> npm test   # mesmos testes contra a produção
```

Se o endereço mudar, troque `server` em [extension/room-config.js](../extension/room-config.js) (ou só no pacote, com `--server`) e recarregue a extensão em `chrome://extensions`. A migração `v1` cria a classe `Room` como Durable Object SQLite. Mudanças futuras de classe exigem uma nova migração. Logs: `npx wrangler tail`.

### Atualização pendente: servidor do 0.34 → servidor com chave de acesso

**Situação em 23/11/2026:** o Worker publicado é o do deploy de 09/11/2026 (versão `0641e30f-e0ed-41ea-a878-ab28b50d006c`), da época do pacote 0.34, que é o que está na Chrome Web Store. Ele **não tem** `POST /rooms/:code/enter` e **não tem** o segredo `ACCESS_KEYS` (`npx wrangler secret list` vem vazio). A única mudança de servidor desde então é a chave de acesso (commit `82a28bc`). O pacote 0.40.0 (`dist/meet-enhancer-0.40.0.zip`) já leva a chave e foi enviado para a loja.

**Por que não há pressa:** as duas combinações funcionam.

| Extensão | Servidor antigo (hoje) | Servidor novo |
| --- | --- | --- |
| 0.34 | funciona (fluxo com aprovação) | deve funcionar: o servidor novo mantém criar, pedir para entrar, convite e WebSocket. Ainda **não testado** |
| 0.40 | funciona: `/enter` responde `404 not_found` e a extensão volta ao fluxo com aprovação | entra direto com a chave, sem aprovação |

**Quando atualizar:** depois que a Chrome Web Store liberar o 0.40 e os usuários atualizarem. Para atualizar antes, teste primeiro o 0.34 contra o servidor novo localmente: carregue `dist/meet-enhancer-0.34.0/` descompactado, aponte para o servidor local (`meetRoomServer`, veja **Executar localmente**) e entre na mesma reunião com dois perfis.

**Passos, nesta ordem:**

1. Rode os testes locais (`npm test` aqui e `node tests/extension/room-smoke.cjs`). Os dois precisam passar.
2. Publique o código: `cd server && npx wrangler deploy`. Sem o segredo, `/enter` responde `404 keys_disabled` e todas as versões continuam no fluxo com aprovação, então nada muda para quem está usando.
3. Cadastre a chave: `npx wrangler secret put ACCESS_KEYS`, colando o valor de `key` do [room-config.js](../extension/room-config.js). Sem espaços nem quebra de linha. A partir daqui, o 0.40 entra direto. Quem já estava numa sala continua conectado; a extensão só usa a chave na próxima entrada.
4. Confira:
   - `curl https://meet-enhancer-rooms.joaogmendess19.workers.dev/health` responde `{"ok":true}`;
   - `npx wrangler deployments list` mostra o deploy novo e `npx wrangler secret list` mostra `ACCESS_KEYS`;
   - numa reunião de teste com o 0.40 em dois perfis, os dois entram sem aviso de aprovação (popup: **Test connection**). Acompanhe com `npx wrangler tail`.

**Se der problema:**
- Só a chave: `npx wrangler secret delete ACCESS_KEYS`. Todo mundo volta ao fluxo com aprovação.
- O código: `npx wrangler rollback 0641e30f-e0ed-41ea-a878-ab28b50d006c` volta ao Worker de 09/11. Os dados das salas (Durable Objects) não são apagados. Salas vazias somem sozinhas em 30 min.

Depois de atualizar, apague esta seção e registre a data do deploy.

## Testar com dois navegadores

Use dois perfis do Chrome, ou Chrome e Chromium, porque cada perfil é uma instância com credencial própria.

1. Nos dois, carregue [extension/](../extension/) em `chrome://extensions` (modo do desenvolvedor → **Carregar sem compactação**) e configure o servidor pelo ícone da extensão, como acima.
2. **Navegador A:** entre na reunião. Com a chave de acesso, a extensão cria a sala e conecta como `member`.
3. **Navegador B:** entre na mesma reunião. Com a chave, B conecta direto, sem aviso nem aprovação, e o Canvas passa a sincronizar. Os passos abaixo valem para o fluxo sem chave (apague `key` em `room-config.js`). Aparece **"Asking to edit the shared Canvas"**, com um código de 4 dígitos. Em A, aparece **"Someone wants to edit the shared Canvas"** com o mesmo código: confira e clique em **Allow**. B conecta, e o Canvas passa a sincronizar.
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
