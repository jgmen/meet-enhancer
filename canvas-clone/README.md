# Lesson Canvas (React)

Editor de texto rico por páginas (TipTap 3), com barra de miniaturas e toolbar de formatação, no visual do Google Meet: tema escuro do Material 3, ícones [Material Symbols](https://fonts.google.com/icons) (Apache 2.0) e fonte Roboto (Google Sans quando instalada). Dentro da extensão, ele roda como o Canvas na lateral do Meet.

```sh
npm install
npm run dev               # demo em http://localhost:5173
npm run build             # typecheck + bundle da demo
npm run build:extension   # gera ../extension/canvas/ (entrada meet.html)
```

Depois de mudar o código do canvas, rode `npm run build:extension` e recarregue a extensão: a pasta `extension/canvas/` é gerada e versionada para a extensão continuar carregável sem build.

## Uso

```tsx
import { LessonCanvas } from './src/canvas'

<LessonCanvas
  defaultPages={pages}                 // ou pages + onPagesChange (controlado)
  onPagesChange={(p) => save(p)}       // TipTap JSON por página
  people={[{ id: 't1', name: 'Natascha', avatarUrl }]}
  currentPersonId="t1"
  onPersonChange={setPerson}
  onHome={() => navigate('/')}
  joinLessonDisabled={!lessonLive}
  onJoinLesson={join}
  uploadMedia={async (file) => uploadAndReturnUrl(file)}  // padrão: data URL
  onUploadPdf={pickPdf}                // mostra "Upload PDF file" no menu +
  onRate={(stars, comment) => send(stars, comment)}
/>
```

O componente ocupa 100% do contêiner pai: dê altura a ele.

## Recursos

- Toolbar: desfazer/refazer, tamanho do texto, negrito/itálico/sublinhado/tachado, listas numerada e com marcadores, cor do texto e realce (paletas do tema escuro do Google), tabela, imagem/vídeo/áudio e fórmula (KaTeX; clique na fórmula para editar).
- Páginas: miniaturas ao vivo, menu "Delete page", menu "+" e botão para recolher a barra. O "+" cria uma **Text page** (TipTap), um **Whiteboard** ([Excalidraw](https://github.com/excalidraw/excalidraw), MIT, tema escuro) ou uma página **PDF**; "Upload PDF file" (do app) continua aparecendo quando o app passa `onUploadPdf`.
- PDF ([PdfBoard.tsx](src/canvas/PdfBoard.tsx), [pdf-sync.ts](src/canvas/pdf-sync.ts)): o arquivo escolhido abre no [EmbedPDF](https://www.embedpdf.com) 3.3 (MIT; motor PDFium, Apache-2.0, em WebAssembly num Web Worker), carregado sob demanda. O PDF é um documento de verdade: texto selecionável, formulários preenchíveis e anotações PDF reais (caneta, marca-texto livre, grifar/sublinhar/riscar texto, texto, retângulo, elipse, linha e comentário), com desfazer/refazer, navegação entre páginas, zoom e download do PDF com tudo gravado. A toolbar é a do Canvas (mesmos botões). Limite de 15 MB por PDF e ~22 MB para o documento inteiro (o que a sincronização entrega a quem entra). PDFs com senha ou inválidos mostram um aviso. O WebAssembly exige `'wasm-unsafe-eval'` no CSP das páginas da extensão (manifest.json).
- Visual do Excalidraw ([src/canvas/excalidraw-theme.ts](src/canvas/excalidraw-theme.ts)): as variáveis de tema do Excalidraw recebem as cores e a fonte do Canvas, e os ícones dele são trocados por Material Symbols via máscara CSS no mesmo botão (sem API pública para ícones; se uma versão nova do Excalidraw mudar os `data-testid`, volta o ícone original). Quadros novos têm fundo transparente para mostrar a cor do cartão.
- Quadros: carregados sob demanda (só quando um quadro é aberto). A cena (`page.scene`) guarda os elementos, os arquivos de imagem e a cor de fundo. Na extensão, as fontes do Excalidraw vêm de `extension/canvas/fonts/`; só a Xiaolai (CJK, 13 MB) fica de fora e, se usada, vem do CDN do Excalidraw.
- Abaixo de 600px de largura (lateral do Meet), o layout fica compacto: páginas viram fichas numeradas, a toolbar quebra em linhas e o texto diminui.
- Cada página tem o próprio editor e o próprio histórico de desfazer.
- **Tab:** no editor de texto, Tab indenta o item da lista, passa para a próxima célula da tabela ou insere uma tabulação; Shift+Tab desfaz. O foco fica no editor.
- **Modo Vim ([src/canvas/vim.ts](src/canvas/vim.ts)):** o botão de teclado no fim da toolbar liga e desliga, só para você (fica salvo neste navegador, não no Canvas compartilhado). Ao lado aparece o modo: NORMAL, INSERT, VISUAL ou V-LINE. Mínimo, para movimentação e edição: `h j k l`, `w b e` (`W B E`), `0 ^ $`, `gg G`, contagens (`3j`); `x X`, `d`/`c`/`y` com movimento ou dobrado (`dw`, `cw`, `dd`, `yy`), `D C Y s S`, `p P`, `u` e Ctrl+R; `i a I A o O` entram no modo de inserção; `v` e `V` selecionam, depois `d x c s y`, e `o` troca a ponta. Esc (ou Ctrl+[) volta ao modo normal. Uma "linha" é um bloco de texto (parágrafo, título, item de lista, célula). Sem comandos `:`, registradores nomeados, marcas ou repetição (`.`). Copiar, colar e selecionar tudo com Ctrl continuam funcionando.
- Cabeçalho (Home, seletor de pessoa, "Join lesson") e pílula "Rate Canvas" são opcionais: aparecem só quando o app passa `onHome`, `people`, `onJoinLesson` ou `onRate`.

## No Google Meet

[src/meet.tsx](src/meet.tsx) é a entrada usada pela extensão: a janela principal (`MeetUI`) carrega `canvas/meet.html?meeting=<código>` num iframe na primeira abertura. O iframe isola o editor da política de Trusted Types e dos estilos do Meet. As páginas são salvas por reunião em `chrome.storage.local`, neste dispositivo.

### Canvas compartilhado (0.20.0)

No Meet, o Canvas é um documento [Yjs](https://yjs.dev) (CRDT): edições simultâneas de várias pessoas se juntam sem conflito.

- **Modelo ([src/canvas/collab.ts](src/canvas/collab.ts)):** `pages` (id → tipo e ordem); `text:<id>` (fragmento ligado ao TipTap pela extensão Collaboration, que também fornece desfazer/refazer só das próprias edições); `board:<id>`, `files:<id>` e `boardmeta:<id>` para cada quadro.
- **Quadros ([Whiteboard.tsx](src/canvas/Whiteboard.tsx)):** cada elemento do Excalidraw é uma entrada. Vence a versão maior; no empate, o menor `versionNonce`, a mesma regra do Excalidraw. Mudanças remotas passam por `reconcileElements`, que não mexe no elemento que você está editando, e não entram no seu desfazer. Elementos apagados ficam como lápides para o apagamento se propagar.
- **PDFs:** `pdf:<id>` guarda nome e bytes do arquivo (entram junto com a página, na mesma alteração). Cada participante abre o arquivo no próprio motor; o que muda é compartilhado por [pdf-sync.ts](src/canvas/pdf-sync.ts): `pdfannots:<id>` (cada anotação, pelo nome `nm`, como pacote de transferência do EmbedPDF; `{"d":1}` quando apagada) e `pdfform:<id>` (valor de cada campo pelo nome). Mudanças locais (origem `local` nos eventos do EmbedPDF) vão para o mapa; as do mapa são aplicadas no motor sem voltar para o mapa. Edição simultânea da mesma anotação: vence a última escrita. Os cursores ao vivo aparecem por página do PDF (Presence, em pontos da página). Apagar a página libera os bytes. Quem segue outro participante (`sync/follow.ts`) também acompanha a página do PDF em que ele está (`spot`); rolar o PDF por conta própria para de seguir, como trocar de página. Com o documento acima de 2 MB, o salvamento local espera uma pausa nas edições (até 10 s), e a extensão pede `unlimitedStorage`.
- **Página vazia inicial:** é um rascunho local que só entra no documento quando recebe conteúdo, para que cada pessoa que abre um Canvas vazio não crie uma página em branco.
- **Transporte ([src/sync/](src/sync/)):** `room-channel.ts` conecta o iframe ao content script da aba (`chrome.tabs.connect`, aceito só de páginas da extensão). `provider.ts` troca vetores de estado a cada conexão e a cada 30 s, junta edições locais a cada 50 ms, divide atualizações grandes em pedaços de 48 KB e limita o envio a 40 mensagens/s.
- **Armazenamento ([meet.tsx](src/meet.tsx)):** o estado Yjs vai para `canvas-doc:<código>` e uma cópia em JSON, no formato antigo, para `canvas:<código>`. Na primeira abertura, páginas da 0.18 são importadas.
- **Fora da demo:** em `npm run dev` (sem extensão), o canvas funciona localmente, sem sincronização. `LessonCanvas` continua aceitando `pages`/`onPagesChange` sem `collab`.

Limites: a sincronização só acontece com o Canvas aberto (ele carrega na primeira abertura). Quem nunca abriu o Canvas na reunião não envia nem recebe nada até abrir. Nos quadros, o cursor, o nome e a seleção de cada participante aparecem em tempo real ([src/sync/presence.ts](src/sync/presence.ts)). As posições são enviadas no máximo ~15 vezes por segundo e não ficam salvas; o nome vem da conta Google mostrada no Meet. Nas páginas de texto, o cursor de escrita e a seleção de cada participante aparecem com nome e cor ([CollaborationCaret](https://tiptap.dev/docs/editor/extensions/functionality/collaboration-caret) sobre o awareness do Yjs, em [src/sync/awareness.ts](src/sync/awareness.ts)). A cor é a mesma nos quadros e no texto. Imagens viajam como data URL dentro do documento: funcionam, mas deixam o documento e o armazenamento pesados.

## Assistente (assistant.html)

[src/assistant/](src/assistant/) é o chat privado do botão de IA, no visual do Canvas. Ele usa o ChatGPT com o plano da pessoa (**Continue with ChatGPT**): o service worker da extensão faz o login e guarda os tokens ([extension/chatgpt-auth.js](../extension/chatgpt-auth.js)), e [chatgpt.ts](src/assistant/chatgpt.ts) pede um access token a ele e chama a Responses API direto, com `store: false` e `stream: true`. [Markdown.tsx](src/assistant/Markdown.tsx) mostra as respostas como elementos React, sem HTML do modelo. A extensão o carrega em `canvas/assistant.html?meeting=<código>`; a conversa fica salva por reunião.


### Agente do Canvas

Com o Canvas aberto, envie uma mensagem pelo **Assistant**. Cada pedido inclui uma captura da página selecionada nessa aba do Meet, com ID, número e tipo. O chat mostra a origem, o truncamento e os limites de leitura. O texto inclui fórmulas e quebras de parágrafo. O quadro inclui textos, formas e posições. O agente recebe automaticamente uma imagem do quadro, da página interna visível do PDF ou das três primeiras imagens da página de texto. Cada imagem tem até 1.600 pixels no lado maior. Arrastar o PDF continua disponível para anexar o arquivo inteiro.

O agente usa a entrada de navegador do LangGraph.js, carregada na primeira mensagem. O grafo chama a Responses API com as ferramentas no namespace `canvas`. Se o modelo rejeitar o parâmetro de ferramentas, o grafo pode receber pedidos em JSON pelo mesmo stream de texto. Os dois formatos passam pela mesma validação. Ler outra página ou buscar trechos exige autorização no chat. A captura automática comporta até 12.000 caracteres e 300 elementos do quadro. A busca devolve até seis trechos correspondentes. O histórico enviado ao modelo fica restrito ao escopo da página.

Antes de editar, o chat mostra o texto literal e a página de destino. **Confirm edit** aplica a inserção em TipTap/Yjs ou cria um elemento do Excalidraw. Uma página nova e seu conteúdo entram na mesma transação Yjs. O salvamento por reunião e a sincronização usam o mesmo fluxo das edições manuais.

O teste de integração roda com `node tests/extension/canvas-agent-smoke.cjs` na raiz, com `playwright-core` disponível (ou `REA_PLAYWRIGHT_MODULE` apontando para o pacote), Chromium e as dependências de `server/` instaladas. Ele usa dois perfis temporários, o Worker de salas local e respostas OAuth/SSE controladas.

Pergunte “O que mudou desde que abri esta página?” para comparar o conteúdo ao abrir a página ativa com até quatro versões mais recentes. O histórico de texto e quadro fica em memória, reinicia ao trocar de página e só segue para o modelo quando o agente chama a ferramenta de histórico. A comparação cobre texto, fórmulas e tipos, posições e rótulos dos elementos do quadro. Ela não inclui formatação, pixels, autores nem alterações no PDF.

Peça pelo chat um resumo, exercícios, flashcards ou um guia de estudo (podem ser combinados no mesmo pedido). Antes da inserção, o assistente mostra perguntas, alternativas e respostas para aprovação. A confirmação cria uma página de estudo compartilhada. Se o pedido indicar a página de texto ativa, os blocos são acrescentados nela. Depois de confirmar, o Canvas abre o modo de estudo com um item por vez. Use as setas para navegar, clique no flashcard para revelar a resposta e marque o que aprendeu. Aberto pelo assistente, o modo de estudo fica só na sua tela; as respostas e o progresso duram enquanto ele estiver aberto. Feche esse modo para voltar ao editor. Versões anteriores do editor exibem os blocos como texto.

### Transcrição da reunião no assistente

Com **Transcrever** ligado (Ferramentas da reunião), o assistente sabe o que foi dito na chamada. Cada pedido leva uma nota curta (quantas frases, de que horário a que horário, quem falou). Quando a pergunta é sobre a chamada ("o que a professora acabou de falar?", "qual foi a lição de casa?", "faz um resumo da aula", "quem perguntou sobre X?"), o modelo chama `read_transcript` (namespace `meeting`) com `last_minutes` (0 = reunião inteira) e `query` (busca sem acento, com as frases vizinhas). [transcript.ts](src/assistant/transcript.ts) lê a transcrição na hora da chamada, direto do IndexedDB da extensão (`meet-enhancer-transcripts`, pelo código da reunião, a mesma origem da página): entram as frases ditas até um segundo antes. O limite é de ~60 mil caracteres; numa reunião mais longa vai o trecho mais recente, e o modelo pode pedir partes antigas por busca. As falas do microfone deste computador vêm marcadas como "(the person asking)". Funciona com o Canvas fechado. A leitura aparece embaixo da resposta ("Meeting transcript · last 5 min · 12 sentences") e não tira a resposta do histórico, então perguntas de seguimento continuam no contexto. Pedidos sem relação com a chamada não leem a transcrição.

### Enquetes

[polls.html](polls.html) ([src/polls/](src/polls/)) é a janela **Polls**, aberta pela entrada **Enquetes** em *Ferramentas da reunião* ([extension/meet-tool-pages.js](../extension/meet-tool-pages.js)). Ela segue o desenho das ferramentas do próprio Meet (o Timer, medido numa chamada): seta ← para voltar à lista de ferramentas e ×, uma frase dizendo quem pode usar, cartões com contorno, campos com o rótulo na borda, “Cancelar” como texto e “Iniciar” preenchido. Os textos seguem o idioma do Meet (português ou inglês). Para votar, escolhe-se uma opção (botão de rádio) e toca-se em **Votar**. O resultado mostra cada opção, os votos e a porcentagem à direita, e uma barra embaixo. No menu, a entrada usa o ícone `poll` da fonte do Meet.

- **Voto individual:** cada navegador tem uma chave de votante (`pollsVoterId` em `chrome.storage.local`). **Mudar voto** substitui o voto anterior da mesma pessoa; **Remover voto** retira. Encerrada a enquete, ninguém vota mais.
- **Resultado:** aparece depois de votar (ou para todos quando a enquete termina). Quem criou vê o resultado mesmo sem votar (com **Votar** para abrir as opções) e os nomes de cada opção. Os nomes ficam no documento compartilhado; a janela só os mostra para quem criou.
- **Sincronização ([polls-doc.ts](src/polls/polls-doc.ts)):** um documento Yjs próprio no canal `polls` da sala, salvo por reunião em `polls-doc:<código>`. `polls` guarda cada enquete (pergunta, opções, autor, encerrada) e `votes:<id>` os votos (chave de votante → opção e nome). Até 50 enquetes por reunião; as mais antigas saem primeiro. Funciona mesmo depois de quem criou sair da chamada.
- **Aviso:** ao lançar, a página envia `{ t:'poll-new', id, question, name }` no canal `polls`; quem está com a janela fechada recebe um aviso com **Vote**, que abre a janela.

### Perg e Resp

[qa.html](qa.html) ([src/qa/](src/qa/)) é a janela **Perg e Resp** (Q&A), feita sobre a mesma base das Enquetes ([src/tools/shared.tsx](src/tools/shared.tsx): documento por reunião, chave de votante, nome da conta, idioma do Meet, ícones e campos). Cada pergunta tem autor, horário, votos (+1, um por pessoa) e o estado *respondida*. Abas **Abertas** / **Respondidas**; ordem **Populares** (mais votos) ou **Recentes**.

- **Sincronização ([qa-doc.ts](src/qa/qa-doc.ts)):** documento Yjs no canal `qa` da sala, salvo em `qa-doc:<código>`. `questions` guarda as perguntas e `upvotes:<id>` os votos (chave de votante → 1). Até 200 perguntas por reunião.
- **Quem pode o quê:** todos perguntam, votam e marcam como respondida (a sala não tem dono); só quem perguntou exclui.
- **Aviso:** ao enviar, a página manda `{ t:'qa-new', id, question, name }` no canal `qa`; quem está com a janela fechada recebe um aviso com **Ver**.

### Estudo ao vivo

No Meet, clicar em **Open** num cartão de flashcards ou de questões abre o estudo para todos ([src/sync/study-live.ts](src/sync/study-live.ts)). Quem clicou conduz: responde, vira os cartões e avança. Os outros participantes entram sozinhos como espectadores, na mesma página, e veem cada resposta, a dica, o cartão virado e a barra de progresso com acertos (verde) e erros (vermelho) por item. O espectador não responde nem avança, mas pode ajudar: abrir a dica da questão ou virar o flashcard na tela de quem estuda, que vê o nome de quem ajudou. O cabeçalho de quem conduz mostra quem está assistindo.

- **Entrar e sair:** o × do espectador (ou trocar de página) para de assistir; um aviso no rodapé, “… is studying … · Watch”, permite voltar. Fechar o estudo de quem conduz encerra para todos. Quem estuda sozinho (sessão aberta pelo assistente) não é puxado para a de outra pessoa.
- **Canvas fechado:** a extensão ([extension/canvas-follow.js](../extension/canvas-follow.js)) abre o Canvas minimizado ou fechado quando alguém começa a estudar e o minimiza de novo quando a sessão termina. Minimizar durante a sessão vale até ela acabar. Quem entra na reunião no meio da sessão também é levado a ela.
- **Configuração:** com “seguir o Canvas” desligado no popup (`meetFollowCanvas`), nada abre sozinho: o aviso **Watch** aparece no Canvas.
- **Mensagens (canal `canvas`, efêmeras, fora do documento):** `study` (sessão completa: título, blocos e estado; `null` encerra), `study-state` (estado após cada mudança e a cada 15 s), `study-request`, `study-watch` e `study-help` (estes dois só para quem conduz). Quem conduz é o único que altera o estado; tudo o que chega é validado contra os blocos. Uma sessão maior que um quadro da sala (~56 KB) fica só na tela de quem a abriu.
