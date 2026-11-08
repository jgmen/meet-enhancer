# Lesson Canvas (React)

Componente React que reproduz o layout e o comportamento do canvas de aulas analisado: editor de texto rico por páginas, com barra de miniaturas e toolbar de formatação. O código e os ícones são próprios: [lucide-react](https://lucide.dev) + TipTap 3. Nenhum asset ou código do site original foi copiado.

```sh
npm install
npm run dev        # demo em http://localhost:5173 (porta padrão do Vite)
npm run build      # typecheck + bundle
```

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

- Toolbar: desfazer/refazer, tamanho do texto, negrito/itálico/sublinhado/tachado, listas numerada e com marcadores, cor do texto e realce (paleta 6×3), tabela, imagem/vídeo/áudio e fórmula (KaTeX; clique na fórmula para editar).
- Páginas: miniaturas ao vivo, página ativa em rosa, menu "Delete page", menu "+" (Add page / Upload PDF file) e botão para recolher a barra.
- Cada página tem o próprio editor e o próprio histórico de desfazer.
- Cabeçalho: Home, seletor de pessoa (menu) e "Join lesson" (desabilitado por padrão).
- Pílula "Rate Canvas" com diálogo de 1–5 estrelas e botão de dispensar.

## Fonte das medidas (análise REA + CDP, somente leitura)

**Observado** na página real, com estilos computados normalizados de zoom 110% para 100%:
- Fundo `#f4f4f8`, padding de 24px; cabeçalho de 40px; espaço de 12px até o corpo.
- Coluna de páginas de 72px e espaço de 20px até o cartão. Miniaturas de 72×72 com intervalo de 4px, borda `#dcdce5` (ativa: `#ff7aac`), rodapé de 24px com número em 600 12/16.
- Cartão branco com borda de 1px `#dcdce5` e raio de 8px. Toolbar de 48px com sombra `0 4px 16px rgba(18,17,23,.15)`. Grupos com padding de 4px e intervalo de 2px, separados por divisórias de 1px. Botões de 40×40 com raio de 8px.
- Editor TipTap/ProseMirror com padding de 48px, texto 20/28 `#121117` e placeholder `#6a697c`. Fonte: Figtree 400/600.
- Menus de 240px, itens de 48px e sombra `0 8px 32px rgba(18,17,23,.15)`. Popover de cor de 172×88 com amostras de 24px; nomes e cores das 18 amostras foram copiados dos `aria-label`.
- "Join lesson" desabilitado: fundo `#dcdce5`, borda de 2px `#a8a8b6`, texto `#6a697c`.

**Inferido** (não foi possível observar):
- O menu "Text size" não abriu durante a captura. Só "Small" (20px) foi confirmado; Medium (24), Large (32) e Extra large (40) foram escolhidos aqui.
- Os estados de hover/ativo dos botões vêm só do botão "Text color" aberto (fundo `#ebebf1`).
- Os diálogos de fórmula, mídia e avaliação são implementação própria.
- Sincronização em tempo real entre professor e aluno não está incluída: o componente expõe `onPagesChange` com o JSON de cada página. Para colaboração, adicione Yjs (`@tiptap/extension-collaboration`).
