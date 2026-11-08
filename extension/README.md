# Painel de apoio — versão 0.9.0

Carregue esta pasta em chrome://extensions com Modo do desenvolvedor ativo. A versão local já foi instalada no Chromium usado nos testes.

A entrada Painel de apoio abre nosso conteúdo no host nativo de Meeting tools. O próprio Meet calcula posições, tamanhos e animações dos tiles; a lateral padrão não escala a grade por CSS. Funciona sem abrir o chat antes. O ícone Meeting tools permanece ativo como categoria; clique nele para voltar à lista nativa. Chat segue sua entrada normal.

Fechar o painel fecha o host; mudar para chat/ferramentas preserva a lateral nativa. A largura pode ser ajustada pela borda interna. Ao soltar, o host confirma a largura e o Meet recalcula a grade. Reabrir volta à largura padrão do chat.

Outros modos: lateral esquerda, janela flutuante (puxador ⠿, bordas/canto, encaixe por arraste) e Tela cheia da reunião (⛶, palco com tiles na coluna direita). Escape restaura o modo anterior quando expandido e fecha nos outros modos. A opção de painel lateral do navegador continua disponível.

Usa controles públicos da interface; não chama serviços/controladores privados nem incorpora bundles do Google. Sem servidor, telemetria ou captura de mídia/mensagens/cookies. Permissões: sidePanel e scripting restrito ao Meet.

Na sala real, Auto, Tiled, Spotlight e Sidebar foram comparados abrindo a extensão primeiro e o chat somente depois. Geometria dos tiles: diferença zero; animações geométricas: mesmos parâmetros e keyframes. A primeira abertura foi testada em oito documentos sintéticos novos, com uma ativação nativa de ferramentas e zero aberturas de chat. Detalhes e limitações no diretório pai do projeto.

A integração depende da entrada de Meeting tools da interface observada. Se ainda estiver carregando, a abertura aguarda a montagem do controle. Se estiver explicitamente desabilitado, usa o fallback local, cuja geometria/animação não é garantida como idêntica ao chat. Outras versões do DOM, contas, compartilhamento remoto e muitos participantes reais exigem revalidação.
