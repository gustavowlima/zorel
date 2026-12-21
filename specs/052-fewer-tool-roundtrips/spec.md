# 052 Menos idas e voltas ao usar ferramentas dos conectores

Status: fases 0, 1 e 2 implementadas; a fase 3 aguarda medição. Acompanhamento: acesso "nenhum até ser concedido", rechecagem na execução, hash com servidor e pessoa, auditoria `mcp_server.used`, validação leve de tipos em uso real (decisões abertas no fim). Data: 2026-12-20.

## Objetivo

Chamar uma ferramenta de um conector custar o mesmo que chamar uma ferramenta listada (uma ida e volta ao modelo),
sem voltar a pagar no prompt as definições de centenas de ferramentas. A spec 005 resolveu o tamanho do prompt; esta
resolve o tempo e os turnos que ela passou a custar. Só a spec; o código vem nas fases.

## Baseline (o que já existe; não repetir)

| Tema | Hoje |
|---|---|
| Adiar ferramentas (005) | `turn-tools/open.ts:115`: se as definições MCP somadas passam de `MCP_DEFER_CHARS` (10.000), **todas** vão para trás de `zorel_find_tools` e `zorel_use_tool` (`team.ts`). |
| Busca | `findTools` (`team.ts`): palavras da consulta em nome (peso 2) e descrição (peso 1), até 8 resultados, **cada um com o esquema completo** (`turn-tools/connectors.ts:findCall`). |
| Chamada | `useCall`: nome desconhecido responde "Find it with zorel_find_tools first" (`connectors.ts:49`). Depois segue o mesmo caminho de uma ferramenta listada (`routeCall`: aprovação, aviso de texto de fora, resultado grande). |
| O que o modelo sabe | Nenhuma linha do prompt diz **quais** serviços estão conectados (não encontrei; confirmar na fase 0). A descrição da busca só dá exemplos (GitHub, Slack). |
| Entre turnos | O que a busca achou não vira ferramenta listada nos turnos seguintes do chat. |
| Conectores pessoais | `mcpServersFor(projectId, personId)` e `rt.personOfTurn` já limitam o que o turno vê à pessoa que perguntou. Esta spec depende disso. |

## Onde estão as idas e voltas

Adiado, o fluxo é buscar → resultado → chamar → resultado → responder: **2 idas e voltas a mais** que uma ferramenta
listada. Causas no código:

1. **Tudo ou nada**: um servidor com 80 ferramentas obriga o de 3 a exigir busca.
2. **Busca às cegas**: sem saber quais serviços existem, uma consulta com palavras erradas volta vazia e exige outra.
3. **Erro sem ajuda**: nome errado em `use` gasta um turno só para mandar buscar.
4. **Sem memória**: a mesma ferramenta é buscada de novo em cada turno do chat.

## Referência (agentes-chat, só leitura do clone local)

Limite **por conector** (mais de 40 ferramentas ou 100 mil caracteres vira diretório; os menores ficam listados), uma
linha por conector no prompt com a contagem de ferramentas, esquema completo só das 3 melhores correspondências,
`use_tool` que devolve o nome exato ou os mais próximos, e conjunto de grupos carregados guardado por conversa para o
prefixo do prompt não mudar. Para o Claude Code deixam o `ToolSearch` do próprio CLI adiar. Não há code mode no
produto deles (só o preset do conector Cloudflare, que já traz o seu).

## Fase 0: medir (implementada, sem mudar comportamento)

Duas fontes, porque a busca não deixa passo gravado (é uma ferramenta interna, como `zorel_read_result`):

- **FR-001 Spans**: `zorel_find_tools` roda no span `tool.find` com `results`, `empty` e `top` (o melhor nome); `zorel_use_tool`
  roda no span `tool.use` com `tool` e `outcome`: `ok`, `unknown_name`, `refused` (a pessoa recusou) ou `error`. O texto
  buscado nunca é registrado. `bad_args` só existe a partir da fase 1 (FR-012), que passa a distingui-lo.
  Código: `turn-tools/connectors.ts` (`findAttributes`, `useOutcome`).
- **FR-002 Relatório (só leitura)**: `bun apps/server/scripts/tool-roundtrips.ts <zorel.db> [dias]`, com a análise em
  `src/tool-roundtrips.ts`. Lê `turns`, `steps` (passos `tool` de nome `servidor__ferramenta`) e `model_calls` e mostra:
  turnos com chamada de conector; chamadas por turno (1, 2, 3 ou mais: o encadeamento); pedidos ao modelo por turno
  (só onde o motor os informou, `estimated = 0`; os outros são contados à parte); parcela de chamadas a uma ferramenta que
  o mesmo chat já tinha chamado (o que a fase 3 serviria direto); ferramentas por chat (mediana); parcela do tempo do
  turno dentro de chamadas de conector; e as ferramentas que mais falham ou são recusadas. Rodar no banco de alguém só
  com a autorização da pessoa.
- **Limites conhecidos**: buscas vazias e nomes errados só aparecem nos spans (o banco não os vê); motores que só
  estimam os pedidos (`estimated = 1`) não permitem contar idas e voltas por turno; "chamada de conector" é reconhecida
  pelo nome `servidor__ferramenta`, então uma ferramenta de conector cujo nome não siga `exposedName` fica de fora.
- **SC-000**: os números decidem as metas das fases 1–3 (hoje não há medição; qualquer ganho citado nesta spec é
  estimativa). Em especial: se "3 ou mais" for pequeno, o code mode segue fora de escopo; se a parcela de repetição for
  baixa, a fase 3 não entra.
- **Testes** (feitos): o relatório sobre uma base de cenários conhecidos (janela, estados, nomes que não contam, repetição,
  falhas, tempo) e sobre uma base vazia; a classificação dos spans e a garantia de que a consulta não vai para eles.

## Fase 1: diretório no prompt e erro que ensina (implementada)

- **FR-010 Diretório**: quando há ferramentas adiadas, a **descrição de `zorel_find_tools`** (onde o modelo decide buscar,
  e que não mexe no prompt do sistema nem no cache dele) nomeia os servidores **adiados** com a contagem
  (`Services searched here: GitHub (31 tools), …`), até 20 e depois "and N more". Servidores listados não
  aparecem (já estão visíveis). Construído de `mcpDefs`, ou seja, só dos conectores da pessoa que perguntou
  (`personOfTurn`).
- **FR-011 Nome errado**: `use` com nome desconhecido responde com o nome exato quando há um a uma palavra de
  distância (`github_list_issues` → `github__list_issues`; o nome sem o serviço, com uma palavra a mais ou a menos) ou com até 3 próximos; só sem nenhum, manda buscar.
- **FR-012 Argumentos**: antes de pedir aprovação, `use` confere as chaves `required` do esquema. Faltando, devolve
  erro de ferramenta com as chaves que faltam e o esquema (até 1.500 caracteres), **sem** cartão de aprovação e sem
  chamar o servidor.
- **FR-013 Busca menor**: esquema completo só dos 3 melhores resultados; os demais com nome e descrição.
- **Canal compartilhado**: o diretório nunca inclui conector de outra pessoa; num canal com várias pessoas vale só o do
  autor da mensagem. Um conector pessoal não é citado pelo nome no texto que o agente posta no canal sem a pessoa
  pedir (regra no prompt do diretório; teste de que a linha não aparece para outro autor).

## Fase 2: adiar por servidor (implementada)

- **FR-020**: adia-se o **servidor**, não o conjunto. Um servidor é adiado se tem mais de `MCP_DEFER_TOOLS` (25)
  ferramentas ou mais de `MCP_DEFER_SERVER_CHARS` (8.000) caracteres. Depois, se o total do que sobrou listado passa
  de `MCP_DEFER_CHARS` (10.000), adiam-se os maiores, um a um, até caber.
- **FR-021**: `zorel_find_tools` busca só nas ferramentas adiadas; `zorel_use_tool` aceita qualquer ferramenta
  exposta ao turno (já é assim: `ctx.routes`). Sem nada adiado, as duas ferramentas não são listadas (como hoje).
- **FR-022**: `ctx.deferred` deixa de ser booleano e passa a ser o conjunto de servidores adiados.

## Fase 3: fixar o que o chat já usou

- **FR-030**: as ferramentas MCP que este chat já chamou com sucesso por `use` (derivado dos passos, sem tabela nova)
  são listadas direto nos turnos seguintes, na ordem do primeiro uso, no máximo 8 e 6.000 caracteres. Sai da lista
  se o servidor foi desconectado ou deixou de expô-la.
- **FR-031 Cache do prompt**: o conjunto só cresce (ordem do primeiro uso, sem reordenar), para a lista de ferramentas
  mudar o mínimo; crescer invalida o prefixo uma vez. Se a medição da fase 0 mostrar que o ganho não paga essa
  invalidação, a fase não entra.
- **FR-032**: ferramenta fixada segue o mesmo `routeCall` que qualquer listada; fixar não muda aprovação nem permissão.
  Os passos do trace seguem mostrando o nome da ferramenta, como hoje.

## Fora de escopo

- **Code mode** (o modelo escreve código que chama as ferramentas): precisaria de sandbox e de aprovação por chamada
  dentro do script. Reavaliar só se, depois da fase 3, a medição ainda mostrar encadeamentos longos (3 ou mais
  chamadas seguidas por turno).
- Mudar a ordem de execução das chamadas (paralelismo): ver decisão D3.

## Dependências e restrições

- Nada contorna permissões: toda chamada passa por `routeCall` (aprovação, aviso de texto de fora, encurtamento).
- Conectores pessoais: só os da pessoa do turno entram no diretório, na busca e nas fixadas (ver o trabalho de
  propriedade em `connections.ts`).
- Tudo em inglês no código; textos para a pessoa só se surgirem (esta spec não cria tela).

## Testes (por fase)

- **0** (feito): `tool-roundtrips.test.ts`.
- **1**: com um servidor de 80 ferramentas, o contexto lista a linha `Nome (80 ferramentas)`; `list_issue` responde
  com `list_issues`; chamar sem uma chave `required` não abre cartão de aprovação nem chama o servidor; a busca traz o
  esquema só nos 3 primeiros; o diretório de A não mostra o conector pessoal de B.
- **2**: um servidor de 3 ferramentas ao lado de um de 80 continua listado direto; abaixo do limite nada é adiado
  (como o teste da 005); o servidor maior é adiado primeiro quando o total passa do orçamento.
- **3**: depois de um `use` bem-sucedido, o turno seguinte do mesmo chat lista a ferramenta; outro chat não; servidor
  removido sai da lista; o limite de 8 vale; a ordem não muda.

## Decisões abertas (do dono)

- **D1**: valores de partida de `MCP_DEFER_TOOLS` (25) e `MCP_DEFER_SERVER_CHARS` (8.000): o agentes-chat usa 40 e
  100.000, para um modelo que aguenta mais; ajustar pela medição.
- **D2**: teto de fixadas (8 ferramentas, 6.000 caracteres) e se vale por chat ou por agente.
- **D3**: confirmar se as chamadas de uma mesma resposta rodam em paralelo (não verifiquei) e, se não rodam, se as de
  leitura devem rodar.
- **D4**: o Claude Code recebe nossas ferramentas por um gateway MCP (`engines.ts`) e tem busca própria de
  ferramentas. Verificar se a nossa busca empilha com a dele; se sim, para esse motor não adiar por conta própria
  (como faz o agentes-chat).
