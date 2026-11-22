# Meet Enhancer — versão 0.38.0

Carregue esta pasta em chrome://extensions com Modo do desenvolvedor ativo. A versão local já foi instalada no Chromium usado nos testes.

A entrada Painel de apoio abre nosso conteúdo no host nativo de Meeting tools. O próprio Meet calcula posições, tamanhos e animações dos tiles; a lateral padrão não escala a grade por CSS. Funciona sem abrir o chat antes. O ícone Meeting tools permanece ativo como categoria; clique nele para voltar à lista nativa. Chat segue sua entrada normal.

Fechar o painel fecha o host; mudar para chat/ferramentas preserva a lateral nativa. A largura pode ser ajustada pela borda interna. Ao soltar, o host confirma a largura e o Meet recalcula a grade. Reabrir volta à largura padrão do chat.

Outros modos: lateral esquerda (gaveta própria, aberta ao mesmo tempo que o chat ou outra janela à direita), janela flutuante (puxador ⠿, bordas/canto, encaixe por arraste) e Tela cheia da reunião (⛶, palco com tiles na coluna direita ou faixa inferior em áreas estreitas). Escape restaura o modo anterior quando expandido e fecha nos outros modos.

Usa controles públicos da interface; não chama serviços/controladores privados nem incorpora bundles do Google. Sem telemetria ou captura de mídia/mensagens/cookies. O único servidor é o de salas em tempo real (0.19.0), usado só quando configurado. Permissões: sidePanel e scripting restrito ao Meet.

Na sala real, Auto, Tiled, Spotlight e Sidebar foram comparados abrindo a extensão primeiro e o chat somente depois. Geometria dos tiles: diferença zero; animações geométricas: mesmos parâmetros e keyframes. A primeira abertura foi testada em oito documentos sintéticos novos, com uma ativação nativa de ferramentas e zero aberturas de chat. Detalhes e limitações no diretório pai do projeto.

A integração depende da entrada de Meeting tools da interface observada. Se ainda estiver carregando, a abertura aguarda a montagem do controle. Se estiver explicitamente desabilitado, usa o fallback local, cuja geometria/animação não é garantida como idêntica ao chat. Outras versões do DOM, contas, compartilhamento remoto e muitos participantes reais exigem revalidação.

No modo expandido, as transições de geometria são lidas do CSS do Meet em execução. A entrada e a restauração são animadas; movimento reduzido desativa os efeitos. O arranjo do palco continua local, preservando os nós nativos. Validado nos quatro layouts com câmera ativa, sem apresentação externa nesta rodada. Evidências: artifacts/extension/PRESENTATION-MOTION.md no repositório.

Correção 0.10.1: a restauração devolve dimensões e ancoragem ao Meet imediatamente. A saída animada usa somente transform e remove seus efeitos/marcadores ao concluir ou cancelar, restaurando também os estilos de dimensão dos vídeos e seus contêineres internos.

Versão 0.11.0: na troca lateral → palco, aguarda um quadro para o Meet confirmar o fechamento e usa o destino final da grade. A lateral em saída não limita o palco; oscilações abaixo de meio pixel não reiniciam o movimento. A entrada usa translate/scale com a duração/curva do Meet e mantém dimensões físicas estáveis.

Versão 0.12.0: botão de apoio em uma barra própria no canto inferior esquerdo e lateral esquerda espelhada do host do Meet. A grade usa o recálculo nativo e mantém as dimensões dos tiles. Selecionar Lateral esquerda ou clicar no novo ícone abre esse encaixe; a borda direita ajusta a largura. O host é compartilhado: chat/ferramentas fecham o apoio à esquerda e voltam à direita.

Correção 0.12.1: a grade acompanha a borda enquanto o mouse está pressionado, com prévia responsiva nas duas laterais. A soltura confirma o layout no Meet e remove a prévia sem a animação atrasada. Não abre/fecha o host a cada movimento.

Correção 0.12.2: ao soltar o mouse, a prévia e o bloqueio de transições só são removidos depois que o Meet termina de regravar a geometria dos tiles. Antes, o tile voltava à largura antiga e animava ~90 px por 0,5 s.

Versão 0.13.0: o painel de apoio virou uma janela genérica ([meet-window.js](meet-window.js)) no estilo do Meet: menu de disposição no ícone de grade, minimizar, maximizar/restaurar e fechar. O corpo fica vazio para conteúdo futuro.

Versão 0.14.0: o controle da janela foi separado em [ui.js](ui.js). [content.js](content.js) só cuida da integração com a extensão (versão, mensagens com o service worker, `pageshow`).

Versão 0.15.0: todos os textos do código da extensão (rótulos, avisos, menu, painel lateral do Chrome e manifesto) estão em inglês. Os seletores que procuram botões do Meet em português ("Sair da chamada", "Conversar com todos", "Fechar") continuam, para funcionar com o Meet nesse idioma.

Versão 0.16.0: várias janelas ao mesmo tempo, modo controlável pela API e ciclo de vida com eventos.

```js
const notes = MeetUI.create({ label:'Notes', title:'Notes', content:editor, mode:'docked' });
const chat = MeetUI.create({ label:'Assistant', title:'Assistant', content:chatView, mode:'floating', width:420, height:560 });

notes.open(); chat.open();
chat.setMode('stage');              // 'docked' | 'docked-left' | 'floating' | 'stage'
notes.minimize();                   // esconde, mantém modo e posição
notes.open();                       // volta como estava
chat.close();                       // esconde e volta às opções de criação
chat.getState();                    // 'open' | 'minimized' | 'closed'

const off = notes.on('close', ({ reason }) => saveDraft());   // open | minimize | close | mode | destroy
notes.destroy();
```

- **Recursos únicos do Meet:** a lateral nativa e o palco têm um dono por vez. A janela que entra na lateral passa a anterior para flutuante; a que entra no palco devolve a anterior ao modo que tinha. Várias janelas flutuantes convivem, em cascata; a clicada vai para a frente.
- **Minimizar × fechar:** minimizar mantém modo, posição e tamanho. Fechar volta ao `mode`, `width` e `height` da criação. O conteúdo decide o que liberar em cada evento.
- **Eventos:** todo caminho que abre, minimiza ou fecha emite o evento com `reason`: `'api'`, `'user'` (botões, Esc, lançador, barra do Meet), `'meet-panel'` (o Meet abriu um painel dele na lateral), `'call-unavailable'` (fora da chamada) ou `'destroy'`.
- **Opções `launcher` e `toolbar`:** o botão lançador flutuante e as entradas na barra do Meet pertencem a uma janela só; a principal, criada pelo `content.js`, usa as duas. `MeetUI.destroyAll()` remove todas as janelas quando a extensão é descarregada.

Versão 0.17.0: primeira janela com conteúdo útil. A janela principal agora é o **Canvas**: o editor de [canvas-clone](../canvas-clone/) no visual do Meet, aberto na lateral direita pela entrada "Canvas" da barra do Meet ou pelo lançador. Ele roda em `canvas/meet.html` (página da extensão, num iframe), carrega só na primeira abertura e salva as páginas por reunião neste dispositivo. Trocas de modo movem a janela com `moveBefore`, sem recarregar o editor.

Versão 0.18.0: o "+" do Canvas cria uma página de texto ou um quadro do Excalidraw. A extensão pede a permissão `storage` (sem aviso na instalação): as páginas passam de `localStorage` para `chrome.storage.local`, com migração automática na primeira abertura.

Versão 0.19.0: infraestrutura de comunicação em tempo real entre instâncias na mesma reunião, sem mudanças visuais. [room-transport.js](room-transport.js) cuida do WebSocket: heartbeat, reconexão com backoff, participantes e mensagens com confirmação. Não conhece o Meet nem `chrome.*`. [room.js](room.js) identifica a reunião pela URL, guarda a credencial em `chrome.storage.local`, cria a sala ou resgata o convite e conecta sozinho. [room-config.js](room-config.js) tem o endereço do Worker, vazio por padrão, o que deixa o recurso desligado. Backend e instruções em [../server/README.md](../server/README.md).

```js
const room = MeetRoom.current();                 // sala da aba (código da URL)
const link = await room.inviteLink();            // dono: link de convite
await room.join(link);                           // convidado
const connection = await room.connect();
connection.send({ type:'test', message:'hello' });            // todos; { to } para um participante
connection.on('message', ({ from, data }) => console.log(from, data));
await connection.sendWithAck(data, { to });      // { id, from, rtt }
await connection.ping(to);                       // ida e volta em ms
connection.peers; connection.self; connection.status;          // 'open' | 'reconnecting' | ...
```

Versão 0.20.0: o Canvas é compartilhado entre os participantes da sala: texto (com edição simultânea), páginas e quadros do Excalidraw. [room-bridge.js](room-bridge.js) entrega a sala ao iframe do Canvas por `chrome.tabs.connect`, aceitando só páginas da extensão. O documento é Yjs e é salvo por reunião. Detalhes em [../canvas-clone/README.md](../canvas-clone/README.md). Frames da sala passam a ter até 64 KiB e 60 mensagens/s.

Versão 0.21.0: entrar no Canvas compartilhado não precisa mais de link. Quem chega a uma reunião cuja sala já existe pede para entrar sozinho; quem já está conectado vê um aviso com **Allow** e **Deny** e um código de 4 dígitos, que também aparece na tela de quem pediu, para conferir na chamada. Os avisos estão em [room-ui.js](room-ui.js). O convite (link ou `<código>.<segredo>`) continua entrando sem aprovação; `autoKnock: false` em [room-config.js](room-config.js) volta a exigir convite.

Versão 0.22.0: o ícone da extensão abre as configurações ([settings.html](settings.html)): endereço do servidor de salas, pedido automático de entrada, estado da sala na aba do Meet, **Test connection** (feito a partir da aba do Meet) e **Copy invite link** para o dono. A mesma página fica em *Detalhes → Opções da extensão*. O painel lateral do navegador continua abrindo pelo botão na página do Meet.

Versão 0.23.0: cursores ao vivo nos quadros. Cada participante vê o cursor, o nome e a seleção dos outros que estão no mesmo quadro, desenhados pelo próprio Excalidraw (`collaborators`).

Versão 0.24.0: nas páginas de texto do Canvas, o cursor de escrita e a seleção dos outros participantes aparecem em tempo real, com nome e a mesma cor usada nos quadros.

Versão 0.25.0: o nome no cursor vem da conta Google, lido do botão da conta na página do Meet ("Google Account: Nome (e-mail)"). Só o nome é guardado, nunca o e-mail.

Versão 0.26.0: o Excalidraw segue o visual do Canvas: cores do Meet (tema escuro do Material 3) no lugar do roxo, fonte do Canvas, ícones Material Symbols na barra de ferramentas, desfazer/refazer, zoom, menu e biblioteca, e quadro novo com o mesmo fundo do cartão. O menu principal ficou só com exportar imagem, buscar, ajuda, limpar e cor de fundo. Os ajustes estão em [excalidraw-theme.ts](../canvas-clone/src/canvas/excalidraw-theme.ts).

Versão 0.27.0: o quadro usa a mesma barra de ferramentas das páginas de texto (botões, ícones Material Symbols, divisores e quebra de linha no modo estreito), no topo do cartão. A barra flutuante do Excalidraw fica escondida; as ferramentas são escolhidas pela API dele (`setActiveTool`), e desfazer/refazer acionam os botões dele, então histórico e atalhos de teclado continuam os do Excalidraw ([WhiteboardToolbar.tsx](../canvas-clone/src/canvas/WhiteboardToolbar.tsx)).

Na mesma versão, os controles próprios do Excalidraw também seguem o estilo Google do Canvas: botões redondos no painel de estilo com seleção azul, cores em círculos, menu e ajuda como botões redondos com contorno, "Library" e zoom como pílulas.

Versão 0.28.0: uma entrada só para o Canvas, o botão na barra do Meet ao lado do chat, com o ícone Material Symbols *stylus_note*. Saíram o botão flutuante e o atalho do canto inferior esquerdo; a lateral esquerda continua no menu da janela. O Canvas abre em **Meeting full screen**; o botão minimiza quando aberto e reabre no último layout usado. Ele fica aceso enquanto a janela está aberta, em qualquer modo.

Versão 0.29.0: seguir quem abriu o Canvas. Quando um participante abre o Canvas pelo botão, ele abre para os outros conectados (em tela cheia, com um aviso), e eles acompanham a página em que essa pessoa está. Quando ela fecha, o Canvas de quem só estava acompanhando fecha também. Quem muda de página por conta própria para de acompanhar, e um Canvas que a pessoa abriu sozinha nunca é fechado pelos outros. Dá para desligar em *Open the Canvas when another participant opens it* nas configurações. Arquivos: [canvas-follow.js](canvas-follow.js) (abrir/fechar, canal `ui` da sala) e [follow.ts](../canvas-clone/src/sync/follow.ts) (página).

Versão 0.30.0: botão de assistente de IA. Um segundo botão na barra do Meet, com ícone de brilhos (Material Symbols *stars_2*), abre o painel **Assistant**, encaixado à direita por padrão. É privado: nada passa pela sala da reunião.

Versão 0.31.0: **Continue with ChatGPT**. O assistente conversa com o ChatGPT usando o **plano da própria pessoa** (Go/Plus/Pro), sem chave de API, pelo *Sign in with ChatGPT* oficial da OpenAI para apps open source e projetos pessoais ([documentação](https://developers.openai.com/siwc/token-sharing-open-source)).

- **Login ([chatgpt-auth.js](chatgpt-auth.js), no service worker):** OAuth 2.0 + PKCE, cliente público registrado na primeira entrada (`dynamic_agent_client` → `oaiapp_…`). O retorno vai para `http://127.0.0.1:1455/auth/callback`, como a OpenAI exige. Nada escuta nessa porta: a extensão lê o código no endereço da aba (`tabs.onUpdated`, por isso a permissão `http://127.0.0.1/*`), fecha a aba e volta ao Meet.
- **Tokens:** criptografados com AES-GCM, com uma chave não exportável no IndexedDB da extensão. O access token dura 1 h e é renovado sozinho, uma renovação por vez, porque o refresh token troca a cada uso. Sair revoga o token. O login vale até sair, ou até a OpenAI recusar a renovação (30 dias sem uso).
- **Chat ([../canvas-clone/src/assistant/](../canvas-clone/src/assistant/)):** Responses API (`store: false`, `stream: true`), modelos do plano em `/v1/models`, menu com modelo, **Manage usage** e **Sign out**, aviso "You're using your ChatGPT plan" no primeiro uso e mensagens para limite de uso, plano não elegível e login expirado. A conversa fica por reunião, neste dispositivo.
- **Claude:** não há opção no painel; a Anthropic proíbe usar o plano Pro/Max em apps de terceiros desde 2026.
- **Ressalvas:** a documentação da OpenAI pede para não guardar tokens em armazenamento do navegador, e não fala de extensões. Aqui eles ficam criptografados, mas no perfil do Chrome. Também não diz se uma extensão do Chrome se enquadra como "projeto pessoal local"; vale confirmar com a OpenAI antes de distribuir.

Versão 0.32.0: o botão do assistente na barra do Meet, o painel e o botão **Continue with ChatGPT** usam o logo do ChatGPT (arquivo oficial do *Sign in with ChatGPT*, em [../canvas-clone/src/assistant/chatgpt-logo.svg](../canvas-clone/src/assistant/chatgpt-logo.svg)). `MeetUI.create` aceita `iconViewBox` para ícones fora do formato Material Symbols.

Versão 0.33.0: verificação de compatibilidade com o Meet ([meet-health.js](meet-health.js)). Durante a chamada, o popup de configurações mostra se as partes do Meet das quais a extensão depende ainda são encontradas (**Meet compatibility**). [tests/extension/meet-health-live.cjs](../tests/extension/meet-health-live.cjs) faz a mesma verificação numa aba real pelo terminal. Os testes de layout por pixel contra a página de teste foram removidos; ficaram os de lógica (servidor, salas, Canvas, configurações).

Versão 0.34.0: a extensão aparece dentro dos painéis do próprio Meet ([meet-panels.js](meet-panels.js)), no mesmo visual:

- **Pessoas** (`div[data-panel-id="1"]`): seção **Meet Enhancer · N** com quem está conectado ao Canvas compartilhado (nome da conta Google, "You", dono), e os pedidos de entrada com **Allow/Deny**. Cada instância envia o próprio nome às outras pela sala (`{ t:'hello', name }`); o nome é mostrado como texto, limitado a 40 caracteres.
- **Detalhes da reunião** (`div[data-panel-id="5"]`): estado do Canvas compartilhado, servidor, compatibilidade com o Meet e **Test connection** (ida e volta até o servidor pela própria conexão, ou `/health` se ainda não conectou).

As seções ficam abaixo do título do painel, em Shadow DOM, e são recolocadas se o Meet redesenhar o painel. O popup continua com as mesmas opções. A verificação de compatibilidade agora também confere o botão de Detalhes da reunião e o título do painel Pessoas.

Na mesma versão, ícone novo: a câmera colorida com brilhos, recortada do logo em [../store/logo-source.png](../store/logo-source.png) e sem o brilho de fundo, em 16, 32, 48 e 128 px (`assets/`). As imagens da Chrome Web Store estão em [../store/](../store/): `promo-small-440x280.png` e `promo-marquee-1400x560.png`.

Todos iguais na sala: não há mais diferença de "dono". Qualquer participante copia o link de convite (o servidor aceita `POST /rooms/:code/invite` de qualquer participante) e o painel Pessoas não mostra mais "owner". Abrir ou fechar o Canvas vale para todos, venha de quem vier. A opção **Open the Canvas together** nas configurações desliga os dois sentidos para quem a desligar: não abre o Canvas dos outros e não segue o deles.

Versão 0.35.0: a janela encaixada à esquerda usa o **painel lateral esquerdo do próprio Meet** (`aside[data-shell-id="2"]`, que o Meet mantém fechado com um `transform`) e fica aberta junto com os painéis da direita (chat, Pessoas, Detalhes ou outra janela encaixada à direita). Antes ela era a gaveta da direita espelhada com `scaleX(-1)`: o assistente aparecia invertido e não dava para ter chat e janela à esquerda juntos.

- Abrir a esquerda só cancela o `transform` de fechado (largura por `--panel-width`): a entrada e a saída são a transição do próprio Meet.
- O Meet calcula a grade só a partir da gaveta da direita, medindo o contêiner dela (`.Y7BRKe`, que não recebe cliques) quando um painel abre ou troca. Por isso esse contêiner ganha a largura da esquerda como `padding` à esquerda; sem painel visível, Meeting tools fica aberto fora da tela com essa largura. O `main` mantém a largura calculada pelo Meet e só é deslocado (com a transição dele).
- O CSS é aplicado antes do Meet tratar o clique no painel, então ele mede certo sem fechar e reabrir. Quando é preciso medir de novo (abrir/fechar a esquerda, redimensionar), a extensão fecha e reabre o painel na mesma tarefa, respeitando o intervalo de 500 ms em que o Meet ignora uma nova abertura (antes isso fechava o painel e gerava um loop).
- Fechar o chat com a esquerda aberta desliza o painel para fora e passa a gaveta para Meeting tools (uma troca, que o Meet mede). Mudar a janela de lado passa a gaveta adiante aberta, sem fechar e reabrir.
- Corrigido: o Chromium 156 travava e fechava a aba ao mover uma janela com iframe para a gaveta do Meet enquanto ela tinha `min-width`/`max-width` sobrescritos; a largura agora só usa `--panel-width`.
- Corrigido: arrastar a borda de uma janela encaixada por cima do próprio conteúdo (iframe) prendia o arraste; durante o arraste o conteúdo não recebe o ponteiro.

Testado na reunião real (Chromium 156): assistente à esquerda com chat, Detalhes, Canvas à direita, troca de lado, redimensionar nos dois sentidos, sem cliques automáticos parado e sem marcas ao fechar.

Na mesma versão, [meet-map.js](meet-map.js) passou a ser o único lugar com os seletores do Meet (mapa de painéis, menus, diálogos e regiões, com abrir/fechar comuns e detecção de mudanças; veja [../meet-research/map/README.md](../meet-research/map/README.md)). Os outros arquivos usam o mapa.

Na mesma versão, o menu do Canvas perdeu **Open in browser side panel** e ficou igual ao das outras janelas (Right side, Left side, Floating window, Meeting full screen).

Versão 0.36.0: redimensionar ficou mais seguro e o endereço do servidor saiu da interface.

- Limites de largura nos dois lados ([meeting-sidebar.js](meeting-sidebar.js) `limits()`, usados também pela borda de arraste em [ui.js](ui.js)): nunca mais estreito que os painéis do Meet (`--panel-width`, 360 px), e os vídeos sempre ficam com pelo menos 320 px, contando o que o outro lado ocupa. O lado arrastado é o que para; o outro mantém a largura. Quando um painel novo abre sem espaço, o lado já aberto cede.
- A janela da esquerda para 16 px antes do primeiro botão da barra de baixo (microfone, câmera...), para não ficar por cima dela.
- Arraste da esquerda fluido como o da direita: os vídeos acompanham a borda enquanto ela é arrastada.
- Corrigido: depois de alargar a esquerda, sobrava um pedaço do painel do Meet visível na direita ("painel fantasma"). O painel escondido agora sai pela largura do contêiner, sem mudar o tamanho dele.
- Proteção contra o travamento do Chromium 156: uma janela com iframe só é movida para um painel do Meet enquanto ele está no tamanho do próprio Meet; a largura da extensão volta no quadro seguinte.
- O endereço do servidor não aparece mais no popup nem em Detalhes da reunião: ele vem no build (`scripts/build-store.py --server`). Para desenvolvimento, veja [../server/README.md](../server/README.md).
- O assistente mantém sempre o layout de um cartão, mesmo depois de abrir o chat do Meet.
- O mapa do Meet reconhece os botões de áudio, vídeo, reações e legendas com a interface em português.

Testado na reunião real (Chromium 156): os dois lados até o limite, Canvas à direita com a esquerda no máximo, chat e Detalhes, sem painel fantasma, sem sobreposição dos vídeos, sem cliques automáticos parado e sem marcas ao fechar.

Versão 0.37.0: **Editor visual de páginas** (Visual Page Editor & Interactive Annotation). Funciona em qualquer site, não só no Meet: anotar como no VooV Meeting, mover e redimensionar elementos reais como no Figma e editar o CSS como no Webflow, no visual do Meet.

- **Abrir:** botão **Edit this page** no popup do ícone, atalho **Alt+Shift+E** ou clique direito → **Edit this page**. Usa `activeTab`: a extensão só acessa a aba escolhida, nessa hora. Fechar o editor (✕ ou o mesmo atalho) devolve a página ao funcionamento normal, com as alterações mantidas.
- **Barra flutuante** (arraste pelo ⠿; a posição fica salva): Interagir (M), Selecionar (V), Spotlight (F: área, elemento, foco e laser), Caneta (P), Marca-texto (H: texto da página com `<mark>` reais, ou à mão livre), Texto (T: edita o texto da página ou cria texto/nota adesiva), Gráficos (G: retângulo, elipse, linha, seta, nota, número, ícone, emoji, imagem), Inserir (I: título, parágrafo, botão, link, imagem, contêiner, destaque, citação, divisor, HTML), Estilo (Y), Borracha (E), Desfazer/Refazer, Limpar, Restaurar a página original, Colaborar e Salvar/Exportar. Clicar de novo numa ferramenta ativa abre as opções dela.
- **Posições da barra:** embaixo (padrão), em cima, lateral esquerda, lateral direita (vertical, colada na borda) ou solta. Arraste pelo ⠿ até uma borda (aparece onde ela vai encaixar) ou clique no ⠿ para escolher na lista. Menus e dicas abrem ao lado quando ela está vertical. A posição fica salva para todas as páginas; aberta sozinha durante uma chamada, ela usa a posição salva (solta vira embaixo).
- **Estado global e bolha:** fechar a barra (✕) numa aba fecha em todas as abas, e as abas novas não a abrem mais até você abrir de propósito (ícone, Alt+Shift+E, botão direito) ou começar outra chamada. **Minimizar** (novo botão na barra) transforma a barra numa bolha flutuante, com uma animação de *morphing* (a mesma forma escura encolhe e arredonda até virar círculo, e cresce de volta); minimizar ou expandir vale para todas as abas, e abas novas abrem minimizadas. A bolha pode ser arrastada para qualquer lugar e, ao soltar, gruda suavemente na lateral mais próxima, na altura em que foi solta; a posição vale para todas as abas. Clique sem arrastar expande. Minimizada, a ferramenta volta para Interagir; o atalho e o botão direito expandem a bolha.
- **Seleção:** clique seleciona o elemento mais interno, Shift+clique soma, Shift+Enter sobe para o pai. Arrastar move (com guias inteligentes de alinhamento; Ctrl desliga o encaixe, Shift trava o eixo); **Alt+arrastar reordena no layout da página**. Alças redimensionam. Barra contextual: pai, editar texto, trocar imagem, link, estilo, duplicar, subir/descer, agrupar, ocultar, excluir e mais (editar HTML, copiar HTML/seletor, envolver em contêiner, spotlight). Atalhos: Delete, Ctrl+D, Ctrl+G / Ctrl+Shift+G, Ctrl+C/V, setas (Shift = 10 px), Enter, Esc, Ctrl+Z / Ctrl+Shift+Z.
- **Painel de estilo:** tipografia, preenchimento (cor e imagem), tamanho, margem/padding (caixa de modelo), borda, efeitos (opacidade, sombras Material, desfoque, rotação, z-index), layout (display, flex, gap, position) e CSS livre. Os valores entram inline com `!important` em todos os selecionados; campo vazio devolve o valor do site.
- **Arquitetura** ([page-editor/](page-editor/)): [core.js](page-editor/core.js) tem o modelo — cada alteração (estilo, atributo, texto, inserir, remover, mover, marcação, anotação) é um dado que se aplica e devolve o inverso, num histórico único. Elementos são referenciados pelo caminho CSS na primeira vez e marcados com `data-pe-id`; a reaplicação espera o elemento aparecer em páginas dinâmicas. HTML vindo de operações é reconstruído a partir de JSON com lista de permissões (sem scripts, handlers ou `javascript:`), o que também funciona sob Trusted Types. A interface ([ui.js](page-editor/ui.js), [tools.js](page-editor/tools.js), [style-panel.js](page-editor/style-panel.js), [share-menus.js](page-editor/share-menus.js)) fica na *top layer* do navegador (`popover`), em Shadow DOM; as anotações ficam numa camada própria, em coordenadas da página, que nunca recebe o ponteiro.
- **Salvar:** as alterações são salvas neste navegador enquanto você edita e voltam ao abrir o editor de novo na mesma página. **Apply on every visit** (no menu Salvar ou no popup) pede permissão só para aquele site e reaplica as alterações sem abrir o editor. Exporta captura de tela (PNG), página estática (HTML), o CSS das alterações e as alterações em JSON (com importação).
- **Colaborar:** **Share this page live** envia a página para quem está na mesma chamada do Meet com a extensão (pela sala do Canvas compartilhado, canal `page-edit`, retransmitida pelo service worker). Eles recebem um convite no Meet ([page-edit-share.js](page-edit-share.js)), abrem a página com um clique e veem edições, anotações, ponteiros e o laser ao vivo. Exige o servidor de salas configurado; quadros de até 64 KiB (imagens maiores não são enviadas).
- **Pelo compartilhamento de tela:** quem apresenta uma aba pelo Meet (**Apresentar agora**) vê antes do seletor de abas do Chrome um diálogo da extensão, **Present a tab**, com a opção **Let them edit the page too** (a última escolha fica como padrão); **Cancel** desiste da apresentação. O hook [meet-capture-hook.js](meet-capture-hook.js) segura o `getDisplayMedia` até a resposta, e o clique no diálogo é o gesto que abre o seletor. Durante a apresentação dá para mudar a opção em **Colaborar** ou no painel lateral. Quem assiste ganha um botão **Anotar** na própria barra de controles do Meet (antes de Mais opções, no formato dos botões dele); aceso, ele abre as ferramentas numa barra flutuante logo acima da barra do Meet, centralizada no botão (✕ ou o próprio botão fecham), sem abrir outra página: laser, caneta, marca-texto, seta, retângulo, texto e borracha e, com a edição liberada, selecionar e editar a página (texto, negrito, tamanho, cores, mover, duplicar, ocultar, excluir, desfazer). Tudo é aplicado pela extensão de quem apresenta na página real e chega a todos pelo próprio vídeo; quem desenha vê uma cópia local na hora, que some quando o traço chega pelo vídeo. O vídeo certo é o que tem o formato da aba anunciada, o que também confere que a aba compartilhada é a do editor. Coordenadas vão como frações da imagem. Arquivos: [page-editor/stream.js](page-editor/stream.js) (quem apresenta) e [share-annotate.js](share-annotate.js) (quem assiste). Compartilhar a tela ou uma janela inteira não funciona: precisa ser a aba. Testado na reunião real, com um segundo participante simulado na sala: os dois sentidos, a posição exata dos traços e as edições aplicadas e desfeitas na página de quem apresenta.
- **Uma ação só:** apresentar uma aba pelo próprio Meet (**Apresentar agora → Uma guia**) já libera as anotações nela, sem abrir o editor nem clicar em nada. Cada página recebe um *Capture Handle* com um código aleatório ([page-editor/capture-handle.js](page-editor/capture-handle.js), em todos os sites depois da permissão); um gancho na página do Meet ([meet-capture-hook.js](meet-capture-hook.js), mundo MAIN) lê esse código do vídeo compartilhado e a extensão encontra a aba. O editor abre nela e, se a opção do painel lateral estiver ligada, a barra sai da página (não aparece no vídeo) e o **painel lateral com os controles já abre nessa aba**: o Chrome só abre o painel durante um clique, então ele é aberto em todas as abas candidatas no clique em Apresentar (quando o seletor abre) e fechado nas outras assim que a aba escolhida é conhecida; cancelar o seletor fecha em todas. Nenhum aviso aparece no Meet; parar a apresentação (ou **Stop** no painel) desliga. Parar de apresentar desfaz tudo. Liberar a edição da página continua sendo escolha do host, no painel.
- **Controles fora do vídeo (opcional):** por padrão, durante a apresentação a barra continua na página, na posição escolhida. Com **Controls in the side panel while presenting** ligado nas configurações (popup do ícone), a barra, os menus e os avisos do editor saem da página e vão para o **painel lateral do Chrome** ([page-editor/panel.html](page-editor/panel.html)), que não entra no compartilhamento de aba. Ali ficam as ferramentas e suas opções (cores, espessura, modos), desfazer/refazer, limpar, restaurar, salvar e o controle do compartilhamento (quem está editando, liberar edição, parar). O painel é um controle remoto da aba (conexão `pe-panel`); fechar o painel devolve a barra à página. Também dá para abrir por **Colaborar → Hide controls from the video**.
- **Durante uma chamada:** enquanto você está numa chamada do Meet, a barra do editor abre sozinha embaixo de toda página que você visita (fora o Meet), no modo **Interagir**: a página funciona normalmente e as teclas continuam com ela. Ela fecha quando a chamada termina, a menos que você tenha começado a usar uma ferramenta. Se você fechar a barra (✕) numa aba, ela só volta quando a página mudar. Precisa da permissão para todos os sites, pedida uma vez (cartão no Meet ou **Open on every page during a call** no popup, que também desliga). A aba do Meet avisa o service worker quando entra e sai da chamada (botão de sair visível).
- **Laser legível no vídeo:** o laser de quem assiste chega em lotes (todos os pontos do movimento, ~20 mensagens/s) e é desenhado como uma linha contínua que some pela cauda, com ponta sólida e anel branco, sem brilho desfocado (a compressão do vídeo transformava o desfoque em quadrados). Enquanto a pessoa usa o laser, a seta com o nome dela não aparece.
- **Quando quem apresenta sai, quem acompanha sai junto:** no compartilhamento de tela, parar de apresentar, fechar a aba ou mudar de página fecha as ferramentas de quem estava anotando, com o aviso "Fulano stopped presenting" no Meet. Na página ao vivo, se o host clicar em Parar, fechar a página, navegar ou sair da reunião, a aba que o convite abriu para o aluno é fechada, ele volta para o Meet e vê um aviso; uma aba que o aluno abriu sozinho só sai da sessão. Mesmo padrão do "Abrir o Canvas juntos".
- **Permissões novas:** `activeTab`, `contextMenus` e permissões de site opcionais (pedidas por site, só quando a pessoa liga *Apply on every visit* ou entra numa edição ao vivo). Nenhuma delas gera aviso na instalação.
- **Servidor de salas:** [room-config.js](room-config.js) passa a trazer o Worker publicado como padrão, então a versão descompactada de testes conecta sem configurar nada (antes vinha vazio e, depois de reinstalar, o Canvas compartilhado ficava desligado). `scripts/build-store.py` mantém esse endereço; `--server <url>` troca só no pacote e `--server off` gera sem tempo real.
- **Limites:** páginas internas do Chrome e a Chrome Web Store não podem ser editadas. Anotações acompanham a rolagem da página, não a de painéis internos com rolagem própria. A captura de tela precisa que o editor tenha sido aberto pelo ícone, atalho ou menu nessa aba.

Testado no Chromium 157 numa cópia real da Wikipédia e numa página com Trusted Types estrito: mover com guias, desfazer/refazer, edição de texto, caneta, retângulo, marcação de texto, painel de estilo, excluir/desfazer, inserir, duplicar, borracha, spotlight, restaurar a página (e desfazer), exportações e restauração das alterações depois de recarregar a página. A sala de colaboração foi verificada até a ponte do Meet; o fluxo com dois participantes precisa do servidor de salas.


**Tema claro:** no ícone da extensão, ative **Settings → Light theme → Save**. Aplica na hora ao Meet, às janelas Canvas/Assistant, menus, avisos, ferramentas de anotação no Meet e painel do editor. A preferência é local (`chrome.storage.local.meetLightTheme`); outras pessoas mantêm o próprio tema. Desativar restaura as cores originais. Vídeos e conteúdo compartilhado não recebem filtros.

Implementação em [theme.js](theme.js): tokens Material 3 e Hotlane, escopo nativo `.P9KVBf` e superfícies antigas medidos pelo REA no Meet aberto (Chromium 157, 20/11/2026). Os componentes em Shadow DOM usam variáveis herdadas com fallback para o tema original; Canvas, Assistant e o painel do editor observam a mesma preferência nos próprios documentos. O quadro branco também acompanha a troca, sem alterar o documento compartilhado.

Validação: `REA_PLAYWRIGHT_MODULE=... node tests/extension/theme-smoke.cjs` verifica salvar no popup, propagação para janelas e frames, menus criados depois da troca, quadro branco, novas abas e reversão/remoção da preferência.

A paleta clara mantém fundos nativos dos tiles e estados dos badges, com nomes legíveis sobre vídeo. No Canvas, a página é branca; hover, botões desabilitados, mensagens de erro, tooltips e avisos usam cores do tema. O teste de tema também cobre esses contrastes e a preservação das cores de mídia.

Refinamento do tema claro: bordas `#e5e7eb`, sombras leves, cabeçalhos com controles de 44 px e ferramentas secundárias discretas. A prévia local da câmera fica sem espelhamento nesse tema; a transmissão e os vídeos remotos não mudam. O Assistant usa uma apresentação compacta e mantém rascunhos locais por reunião. É preciso fornecer as notas: o painel não escuta a chamada e só envia após a confirmação no chat.

Avisos de dispositivos (como câmera não encontrada), balões com seta e superfícies antigas de menus/diálogos também recebem a paleta clara, incluindo os tokens MDC anteriores ao Material 3. A validação de tema cobre inserção tardia desses avisos, texto, setas e reversão para o tema original.

**Barras do Canvas:** Texto, Whiteboard e PDF compartilham os componentes de histórico; Whiteboard e PDF também compartilham zoom no header (reduzir, percentual/restaurar 100%, ampliar e ajustar). Seleção/mão, formas e desenho/texto mantêm a mesma ordem nos dois provedores gráficos. No Whiteboard, “Whiteboard options” reúne biblioteca, ajuda, exportação e opções de fundo; os controles flutuantes duplicados ficam ocultos. Menus de contexto, propriedades e diálogos do Excalidraw usam os tokens do Canvas, inclusive quando renderizados fora do quadro. Validação funcional: `REA_PLAYWRIGHT_MODULE=... node tests/extension/canvas-visual-smoke.cjs`.

**Anotação visual consistente:** as barras do editor (host/outras abas) e de quem anota a apresentação usam a definição de comandos e o tema de `page-editor/toolbar.js`. Histórico fica à esquerda; seleção, formas, desenho/texto e ferramentas específicas seguem a mesma ordem. Ícones Material Symbols de 20 px, controles de 40 px e seleção tonal acompanham o Canvas. A preferência de tema aplica só aos hosts em Shadow DOM, sem alterar as cores do site anotado. O participante mantém as ações permitidas pela apresentação. Validação: `REA_PLAYWRIGHT_MODULE=... node tests/extension/annotation-toolbar-smoke.cjs`.

### Conexão entre participantes

- **Chave de acesso do grupo:** [room-config.js](room-config.js) traz `key`. Com ela, [room.js](room.js) entra na sala da reunião por `POST /rooms/:code/enter`. A primeira pessoa cria a sala, e quem chega depois entra direto. Não existe mais dono, pedido de entrada nem aprovação: todos são `member` e iguais. Se o servidor não aceitar a chave (ou for uma versão antiga, sem `/enter`), volta o fluxo anterior: criar, pedir para entrar ou usar convite. A chave fica fixa no build enquanto a extensão é privada. Antes de lançar para o público, ela vira um campo nas configurações (`chrome.storage.local.meetRoomKey` já tem prioridade sobre o build). No build de desenvolvimento, `server` aponta para o servidor local (`http://127.0.0.1:8787`, `npm run dev` em [../server](../server)); o build da loja troca pelo Worker publicado. Detalhes e limites em [../server/README.md](../server/README.md#chave-de-acesso-como-funciona-hoje).
- **Reconexão automática:** além do backoff do [room-transport.js](room-transport.js), o `room.js` confere a conexão quando a aba volta a ficar visível, quando a rede volta e quando o computador acorda (um intervalo longo entre dois ticks do timer). Se o servidor não responde ao ping em 5 s, a conexão é refeita na hora (`connection.redial()`), sem esperar os 45 s do heartbeat. Uma aba cuja conexão foi substituída por outra aba do mesmo navegador recupera a sala quando volta a ser usada. Um token recusado (sala apagada depois de 30 min vazia) é trocado por outro com a chave, sem mostrar nada.
- **Reconectar** (*Detalhes da reunião*, [meet-panels.js](meet-panels.js)): refaz a conexão na hora (`MeetRoom` `reconnect()`), mantendo a credencial. Os outros veem a pessoa sair e voltar, e os Canvas abertos trocam o documento inteiro de novo. O resultado aparece embaixo dos botões: reconectado com N participantes, aguardando aprovação (fluxo sem chave) ou o erro.
- **Testar conexão:** no painel do Meet, se a conexão da sala não responde mas o servidor está no ar, a mensagem diz isso e sugere Reconectar. No popup, o teste funciona sem aba do Meet: testa o servidor a partir da extensão e explica o que falta ("abra uma chamada" ou "recarregue a aba do Meet").

### Gravação da chamada

Em **Record → Audio provider**, selecione um provedor antes de iniciar a gravação.

- **Host** é o padrão. Grava o áudio da aba e o microfone local em uma única trilha, com vídeo da aba opcional. No seletor do Chrome, escolha a aba do Meet e ative o compartilhamento de áudio.
- **Separated streams (experimental)** salva cada fluxo remoto detectado, o microfone local e o relatório `Audio streams.json`. O vídeo da aba é opcional. Se compartilhar a aba com áudio ao gravar vídeo, o vídeo também terá a mixagem. Os arquivos individuais acompanham a mesma linha do tempo. A associação com participantes é estimada.

O microfone é gravado direto do dispositivo que o Meet está usando, sem a supressão de ruído e o ganho automático do Meet. O cancelamento de eco continua ligado, para o som da chamada nos alto-falantes não entrar no arquivo. Enquanto você está no mudo do Meet, o arquivo recebe silêncio. Se o dispositivo não abrir, a gravação usa a faixa que o Meet envia.

As gravações ficam no OPFS, no navegador. Use **Save to folder…** para exportar ou **Delete** para apagar. A gravação termina ao sair da chamada ou ao interromper o compartilhamento. O codificador local é o [Mediabunny](https://mediabunny.dev/). Os resultados da chamada de teste e a análise do NetEq estão em [Meet Research](../meet-research/architecture/audio-pipeline.md).

### Transcrição ao vivo

Em *Ferramentas da reunião*, **Transcrever** (depois de Perg e Resp) transcreve a chamada enquanto ela acontece, com um modelo de fala. As legendas do Meet não são usadas: o áudio vem da mesma base da gravação em faixas separadas, sem o seletor de abas do Chrome.

- **De onde vem o áudio:** [meet-transcriber.js](meet-transcriber.js) roda na página do Meet (carregado no primeiro uso por `MEET_TRANSCRIBER_LOAD`) e usa os taps de [meet-stream-recorder.js](meet-stream-recorder.js): cada fluxo remoto que o Meet decodifica é uma fonte, e o microfone deste computador é outra (aberto do mesmo dispositivo do Meet, com supressão de ruído; em silêncio enquanto você está no mudo). Tudo vira 16 kHz mono e segue em pedaços de 100 ms. Quem fala em cada fluxo é estimado pelos indicadores de voz dos tiles (o mesmo `watchTiles` do gravador, agora em `MeetStreamRecorder.watchTiles`), e o nome vem do tile.
- **Motor:** [transcribe/engine.html](transcribe/engine.html) é uma página da extensão num iframe oculto, fora das janelas: fechar ou mover a janela não para a transcrição. O áudio vai da página do Meet direto para o motor por um `MessagePort`; a janela conversa com o motor por outro. O [segmenter.js](transcribe/segmenter.js) corta cada fonte em falas (detecção de voz por energia, com piso de ruído adaptativo; pausa de 0,7 s fecha a fala; falas longas são cortadas no ponto mais baixo antes de 24 s). As falas terminadas entram numa fila; com a fila vazia, a fala em andamento é relida a cada ~1 s para aparecer enquanto a pessoa fala (texto em itálico, trocado pelo final).
- **Provedores** ([transcribe/providers.js](transcribe/providers.js)): todos têm a mesma interface (`load()`, `transcribe({ audio, language })`, `dispose()`), então a fila e a janela não mudam com o provedor. Hoje: **Whisper local**, com [transformers.js](https://huggingface.co/docs/transformers.js) 4.3.2 e ONNX Runtime Web num Worker ([transcribe/whisper-worker.js](transcribe/whisper-worker.js)), em WebGPU quando o navegador tem (CPU como alternativa, bem mais lenta). Modelos: **Preciso** (large-v3-turbo, 564 MB, padrão), **Equilibrado** (small, 410 MB) e **Rápido** (base, 146 MB). O modelo é baixado do Hugging Face na primeira vez e fica no cache da extensão; depois, nada sai do computador. **OpenAI** e **ElevenLabs** aparecem como "Em breve".
- **Arquivos do modelo na extensão:** o MV3 não deixa carregar código de fora, então `transformers.min.js` e o `ort-wasm-simd-threaded.asyncify.{mjs,wasm}` (27 MB) ficam em [vendor/transformers/](vendor/transformers/). Só os pesos do modelo vêm da internet.
- **Transcrição guardada:** cada reunião tem a sua transcrição no IndexedDB da extensão (`meet-enhancer-transcripts`, pelo código da reunião), para recarregar a aba sem perder. O **Assistant** lê dali quando a pergunta é sobre o que foi dito na chamada (ferramenta `read_transcript`, veja [canvas-clone/README.md](../canvas-clone/README.md#transcrição-da-reunião-no-assistente)). Na janela: copiar, baixar `.txt` e limpar. A GPU é liberada 3 min depois de parar.
- **Filtros:** frases que o Whisper "ouve" em ruído (créditos de legenda como Amara.org, "inscreva-se", "obrigado" curto) e repetições em loop são descartadas.

