# 034 — Memória guardada: linha sob a resposta

Data: 2026-11-26 · dono: Designer · decisão: página "Decisão: memória guardada no chat é uma linha sob a resposta"

## Objetivo

Hoje cada memória vira um cartão próprio no fim do chat (`Row::Memory`, `screens/memory_chip.rs`), com borda, fundo,
etiqueta de escopo, Mover e Desfazer. Várias empilham e disputam espaço com a conversa. O objetivo é que a memória
seja um **recibo**: uma linha discreta presa à resposta que a guardou, que só chama atenção se a pessoa quiser agir.

## Quais memórias aparecem

| Origem | Como reconhecer hoje | No chat? |
|---|---|---|
| Guardada pelo agente com `zorel_remember` / `zorel_propose_skill` | `agentId` preenchido (`runtime.ts:847`, `:888`) | Sim, sob a resposta daquele turno |
| Extraída automaticamente da conversa | `agentId` nulo (`chat.ts:360`) | **Não.** Fica só na tela Memória |
| Criada à mão / pacote | `origin: "manual"`, `chatId` nulo | Não (já não aparece) |

Observação: os cartões do print do usuário ("Aprendido: …") são todos da extração automática (`lead()` só escreve
"Aprendido:" quando `agentId` é nulo). Só a regra acima já tira esses três do chat.

## Âncora (dependência do Backend)

A linha pertence a **uma mensagem de resposta**. O Backend expõe na memória o id da mensagem (ou do turno) que a guardou.
O desktop agrupa por esse campo e desenha a linha dentro de `reply_row` dessa mensagem.
Enquanto o turno está ao vivo, a linha aparece sob a resposta ao vivo (`live_row`) e continua no mesmo lugar quando ela
termina. Não pode haver salto.
Sem âncora (memória antiga, campo nulo): não mostra no chat. Não volta a usar `createdAt` para posicionar.

## Layout

Fica dentro da resposta, como último elemento do corpo (depois do texto e dos passos, antes da linha de falha, se houver),
alinhado à margem esquerda do texto da resposta. Margem superior `space::X1`. Não é uma linha própria do feed.

### Uma memória

```
[🧠] Guardou:  Prefere PRs pequenos e revisados antes do merge…        Desfazer  [⋯]
```

Reaproveita o cabeçalho do recibo de aprovação (`chat/receipt.rs`, `head`). Nenhum componente novo de base.

| Parte | Spec |
|---|---|
| Contêiner | `flex items_center`, `gap space::X2`, `h tokens::CONTROL_H_SM`, `px space::X2`, `rounded RADIUS_CONTROL_SM`. **Sem borda, sem `bg`**. Hover: `bg p.bg_control` |
| Marca | `IconName::Brain`, `icon::XS`, `p.text_muted` |
| Rótulo | "Guardou:" (`memoryChip.saved`), `flex_none`, `p.text_secondary`, `Step::Body` |
| Texto | `title` se houver, senão `text`. `flex_1 min_w_0 truncate` (**uma linha**), `p.text_muted`, `Step::Body`. Tooltip com o texto inteiro e o escopo: "Prefere PRs pequenos… · sobre você" |
| Desfazer | `Button` `Variant::Ghost`, `Size::Xs`, rótulo `memoryChip.undo`. Some ao clicar (a linha some junto) |
| Mais | `Button::icon_only(IconName::Ellipsis, "Mais opções")`, `Size::Xs`, abre `dropdown` |

Menu "Mais":
1. `heading`: escopo atual, com `scope_label` ("Sobre você", "Nas anotações de Tech Leader", "No projeto Zorel")
2. Um item por destino de `destinations()`: "Mover para <dono>", `IconName::CornerDownRight` (como hoje)
3. `separator`
4. "Abrir em Memória": navega para a tela Memória com a memória em foco

Sem pílula de escopo na linha. O escopo vai para o tooltip e o cabeçalho do menu.

### Várias memórias da mesma resposta (2 ou mais)

Fechada:
```
[🧠] Guardou 3 coisas                                                        [⌄]
```
- Mesmo contêiner, todo clicável (`Role::Button`, `aria_expanded`), como o `receipt`.
- Rótulo `memoryChip.savedMany` = "Guardou %{count} coisas" (`p.text_secondary`). Chevron `ChevronDown`/`ChevronUp` `icon::XS` à direita.
- Sem Desfazer na linha fechada, porque desfazer em lote é perigoso.

Aberta: abaixo do cabeçalho, uma lista com `gap space::X0_5` e recuo `pl space::X5` (alinhado ao texto, depois da marca).
Cada item é a linha de uma memória **sem a marca e sem o rótulo "Guardou:"** (só texto, Desfazer e Mais).
O estado aberto fica no conjunto `open` do feed, com a chave `memories-<messageId>`, igual ao `receipt`.

Ao desfazer um item, a contagem cai. Se sobrar 1 memória, vira a linha simples. Se sobrar 0, a linha some.

## Estados

| Estado | Comportamento |
|---|---|
| Nenhuma memória na resposta | Nada é desenhado. Não reserva espaço |
| Recém-guardada (turno ao vivo) | Entra com o `frame_row`/fade já usado para linhas novas. Sem destaque de cor |
| Desfazer clicado | A linha some na hora (otimista). Se o servidor falhar, volta e aparece o toast de erro que já existe para `forget_memory` |
| Mover concluído | O tooltip e o cabeçalho do menu passam a mostrar o escopo novo. Toast "Movida para %{dono}" (`memory.movedTo`), que já existe |
| Sem destinos para mover | Os itens "Mover para" não aparecem. Ficam só o cabeçalho e "Abrir em Memória" |
| Mensagem coberta pelo resumo | Herda a opacidade 0.55 da mensagem e continua funcionando |

## Microcopy (pt-BR / en)

| Chave | pt-BR | en |
|---|---|---|
| `memoryChip.saved` | Guardou: | Saved: |
| `memoryChip.savedMany` | Guardou %{count} coisas | Saved %{count} things |
| `memoryChip.more` | Mais opções | More options |
| `memoryChip.openInMemory` | Abrir em Memória | Open in Memory |
| `memoryChip.undo` | Desfazer (existe) | Undo (exists) |

O nome do agente não entra porque a linha já está dentro da resposta dele. "Aprendido:" (`memory.chipLearned`) deixa de ser usado no chat.

## Acessibilidade

- Contraste: `text_muted` sobre o fundo do chat já passa em AA no tema escuro (é o mesmo par do recibo de aprovação).
- Alvo de toque: botões `Size::Xs` usam `HIT_REACH_XS`. Não diminuir.
- Teclado: Tab passa por Desfazer e por Mais. Na versão agrupada, o cabeçalho é focável e Enter/Espaço abre e fecha.
- Leitor de tela: o cabeçalho agrupado tem `Role::Button` e `aria_expanded`. Desfazer anuncia "Desfazer: <texto da memória>".

## Movimento

Abrir e fechar o grupo usa o `collapse` que já existe (só transform/altura, sem mudar o layout do resto do feed).
Nada de animação extra na entrada além do `frame_row`.

## O que sai

- `Row::Memory` e o filtro de memórias em `feed.rs::wanted_rows`.
- O cartão `memory_chip::chip` (borda, `bg_surface`, pílula). `scope_label` e `destinations` continuam e são reutilizados.
- O teste gpui de Mover passa a clicar no menu "Mais" da linha nova.

## Critérios de aceite

1. Memória extraída automaticamente (`agentId` nulo) nunca aparece no chat. Continua na tela Memória.
2. Memória guardada por um agente aparece **dentro** da resposta que a guardou, e não como linha solta no fim do feed.
3. Linha sem borda e sem fundo, com altura `CONTROL_H_SM` e texto em uma linha com reticências.
4. Com 2 ou mais memórias na mesma resposta, aparece uma linha "Guardou N coisas", que abre e fecha pelo clique ou pelo teclado.
5. Desfazer remove só aquela memória. Com 1 restante, o grupo vira a linha simples.
6. Mover e o escopo ficam no menu "Mais". O escopo aparece no cabeçalho do menu e no tooltip.
7. Durante o turno ao vivo, a linha aparece sob a resposta e não muda de lugar quando o turno termina.
8. Testes gpui: linha simples (Desfazer e Mover pelo menu), grupo (abre, desfaz até 1 e vira linha simples), memória sem `agentId` ausente do feed.
9. Strings novas em `pt-BR.json` e `en.json`.
