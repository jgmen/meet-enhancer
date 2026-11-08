# Meet Enhancer — versão 0.15.0

Carregue esta pasta em chrome://extensions com Modo do desenvolvedor ativo. A versão local já foi instalada no Chromium usado nos testes.

A entrada Painel de apoio abre nosso conteúdo no host nativo de Meeting tools. O próprio Meet calcula posições, tamanhos e animações dos tiles; a lateral padrão não escala a grade por CSS. Funciona sem abrir o chat antes. O ícone Meeting tools permanece ativo como categoria; clique nele para voltar à lista nativa. Chat segue sua entrada normal.

Fechar o painel fecha o host; mudar para chat/ferramentas preserva a lateral nativa. A largura pode ser ajustada pela borda interna. Ao soltar, o host confirma a largura e o Meet recalcula a grade. Reabrir volta à largura padrão do chat.

Outros modos: lateral esquerda, janela flutuante (puxador ⠿, bordas/canto, encaixe por arraste) e Tela cheia da reunião (⛶, palco com tiles na coluna direita ou faixa inferior em áreas estreitas). Escape restaura o modo anterior quando expandido e fecha nos outros modos. A opção de painel lateral do navegador continua disponível.

Usa controles públicos da interface; não chama serviços/controladores privados nem incorpora bundles do Google. Sem servidor, telemetria ou captura de mídia/mensagens/cookies. Permissões: sidePanel e scripting restrito ao Meet.

Na sala real, Auto, Tiled, Spotlight e Sidebar foram comparados abrindo a extensão primeiro e o chat somente depois. Geometria dos tiles: diferença zero; animações geométricas: mesmos parâmetros e keyframes. A primeira abertura foi testada em oito documentos sintéticos novos, com uma ativação nativa de ferramentas e zero aberturas de chat. Detalhes e limitações no diretório pai do projeto.

A integração depende da entrada de Meeting tools da interface observada. Se ainda estiver carregando, a abertura aguarda a montagem do controle. Se estiver explicitamente desabilitado, usa o fallback local, cuja geometria/animação não é garantida como idêntica ao chat. Outras versões do DOM, contas, compartilhamento remoto e muitos participantes reais exigem revalidação.

No modo expandido, as transições de geometria são lidas do CSS do Meet em execução. A entrada e a restauração são animadas; movimento reduzido desativa os efeitos. O arranjo do palco continua local, preservando os nós nativos. Validado nos quatro layouts com câmera ativa, sem apresentação externa nesta rodada. Evidências: artifacts/extension/PRESENTATION-MOTION.md no repositório.

Correção 0.10.1: a restauração devolve dimensões e ancoragem ao Meet imediatamente. A saída animada usa somente transform e remove seus efeitos/marcadores ao concluir ou cancelar, restaurando também os estilos de dimensão dos vídeos e seus contêineres internos.

Versão 0.11.0: na troca lateral → palco, aguarda um quadro para o Meet confirmar o fechamento e usa o destino final da grade. A lateral em saída não limita o palco; oscilações abaixo de meio pixel não reiniciam o movimento. A entrada usa translate/scale com a duração/curva do Meet e mantém dimensões físicas estáveis.

Versão 0.12.0: botão de apoio em uma barra própria no canto inferior esquerdo e lateral esquerda espelhada do host do Meet. A grade usa o recálculo nativo e mantém as dimensões dos tiles. Selecionar Lateral esquerda ou clicar no novo ícone abre esse encaixe; a borda direita ajusta a largura. O host é compartilhado: chat/ferramentas fecham o apoio à esquerda e voltam à direita.

Correção 0.12.1: a grade acompanha a borda enquanto o mouse está pressionado, com prévia responsiva nas duas laterais. A soltura confirma o layout no Meet e remove a prévia sem a animação atrasada. Não abre/fecha o host a cada movimento.

Correção 0.12.2: ao soltar o mouse, a prévia e o bloqueio de transições só são removidos depois que o Meet termina de regravar a geometria dos tiles. Antes, o tile voltava à largura antiga e animava ~90 px por 0,5 s.

Versão 0.13.0: o painel de apoio virou uma janela genérica ([meet-window.js](meet-window.js)) no estilo do Meet: menu de disposição no ícone de grade, minimizar, maximizar/restaurar e fechar. O corpo fica vazio para conteúdo futuro.

Versão 0.14.0: o controle da janela foi separado em [ui.js](ui.js). [content.js](content.js) só cuida da integração com a extensão (versão, mensagens com o service worker, `pageshow`). Para criar e controlar uma janela:

```js
const win = MeetUI.create({ label:'Example', title:'Example', content:element, width:800, height:600 });
win.open(); win.close(); win.toggle(); win.isOpen();
win.setContent(otherElement); win.setTitle('Other title');
win.element.addEventListener('meet-window-close', () => { /* release content resources */ });
```

`width`/`height` definem o tamanho no modo flutuante; na lateral, a largura segue o host do Meet. A integração com o Meet (botões na barra e host nativo da lateral) é única por página: crie uma janela por vez.

Versão 0.15.0: todos os textos do código da extensão (rótulos, avisos, menu, painel lateral do Chrome e manifesto) estão em inglês. Os seletores que procuram botões do Meet em português ("Sair da chamada", "Conversar com todos", "Fechar") continuam, para funcionar com o Meet nesse idioma.
