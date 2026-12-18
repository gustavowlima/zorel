# 050 Ciclo de vida da memória

Status: proposta, aguarda o dono (decisões abertas no fim). Data: 2026-12-18.

## Objetivo

A memória da pessoa não envelhece em silêncio, não repete o que já foi trocado por algo novo, não volta depois de
esquecida e nunca guarda como fato da pessoa o que um agente supôs. Só a spec; o código vem nas fases.

## Baseline (o que já existe; não repetir)

| Tema | Hoje |
|---|---|
| Guardar e injetar (001) | `memories` (`schema.ts`): `scope` (`user`, `project:`, `agent:`), `state` (`pending`, `active`, `forgotten`), `origin` (`auto`, `manual`), `chatId`, `agentId`, `replaces`, `confirmedAt`, `essential`. Fixas primeiro, depois as mais associadas à conversa, depois as mais recentes por `confirmedAt`; um só orçamento por turno. |
| Recall (002, 034) | Fatos pelo mapa e por palavras, mais trechos de mensagens passadas, fundidos por posição, até 2.000 caracteres. Recibo "Guardou:" sob a resposta para o que o agente guardou. |
| `confirmedAt` | Já existe e já é atualizado na criação, na edição (`updateMemory`), em "Still true", no merge de variante igual (`addMemory`) e quando a extração devolve `confirm` (`confirmMemories`). |
| Revisão de antigas | Já existe na tela Memória: seção "Still true?" com `STALE_DAYS = 60` (`apps/web/src/features/memory.tsx`), botões Still true / Forget, e a memória continua no prompt. **Só no cliente**: o servidor não conhece o prazo. |
| Esquecer | `state = "forgotten"` fora do prompt; `forgottenMemories` entra no prompt da extração ("não proponha de novo, nem em outras palavras") e `pastMessages` não recupera trecho com texto esquecido. Apagar de vez: `DELETE /api/memories/:id`, só se já esquecida (`main.ts`). |
| Substituição | A extração aceita `replaces` (id de memória existente); vira **proposta pendente**. Aprovada, o texto novo é gravado em cima da antiga e o anterior vira versão (`memory_versions`). Não há estado "arquivada" nem aponta-para-quem-substituiu; vale hoje só ao aprovar proposta. |
| Só o que a pessoa disse | A extração pede `evidence` (nº das mensagens) e `parseConsolidation` descarta memória cuja evidência não seja de mensagem da pessoa; nome ou número só dito por agente é recusado. A evidência **não é guardada** depois de validada. |

Lacunas que esta spec fecha: o prazo de 60 dias vale só na tela; esquecer é verificado só pelo modelo (não por regra do
servidor); substituição não tem estado próprio nem vale fora de proposta; a evidência se perde.

## 1. Revisão de memória antiga

- Regra: uma memória `active` de fato sem `confirmedAt` há mais de 60 dias está **vencida**. Vencida não sai do
  contexto; sai da lista "ainda valem?" quando a pessoa decide: **Ainda vale** (`confirmedAt = agora`) ou **Esquecer**
  (ver 2). Ignorar não muda nada, e o prazo recomeça só com "Ainda vale".
- O que confirma (`confirmedAt = agora`): criar, editar, "Ainda vale", merge de variante igual, e a extração devolver
  `confirm` por uma conversa posterior. Uma memória só **recuperada** no recall não conta como confirmação.
- Estados: `active` → (60 dias) `active` + vencida → `active` (Ainda vale) ou `forgotten`.
- Contrato: `Memory.stale: boolean` calculado no servidor (`now - confirmedAt > 60 d`); a constante sai do web. Sem
  tabela nova nem coluna. Rótulo "Still true?" vira "Ainda valem?" (en: "Still valid?").
- Fica de fora: habilidades (`kind: "skill"`) e memórias `essential`: não vencem (decisão aberta D1).
- Testes: servidor marca `stale` a 61 dias e não a 59; editar, "Ainda vale" e `confirm` zeram o prazo; recall não
  zera; vencida segue no prompt. Web: a seção usa `stale` do servidor.

## 2. Substituição e esquecimento

- Substituir: uma memória nova pode trazer `replaces: <id>` (ativa, mesmo dono e escopo ou escopo mais amplo). Ao a nova
  ficar `active` (aprovada, ou direto no modo "undo"), a antiga vira `archived`: fora do prompt, do recall e da lista
  principal, visível em "Arquivadas" com "Substituída por …" e restaurável. Hoje o texto é sobrescrito; passa a ser uma
  memória nova + a antiga arquivada.
- Esquecer: `state = "forgotten"`. Sai do contexto e **fica gravado** (texto normalizado) para impedir aprender de novo.
  Regra no servidor, antes de salvar: proposta cujo texto normalizado é `similar` a uma esquecida do mesmo dono é
  descartada, sem depender do modelo; o prompt da extração continua listando as esquecidas como hoje.
- Apagar de vez: remove a linha esquecida **e** o registro que bloqueia; a partir daí pode ser aprendida de novo. A
  confirmação diz isso. Hoje já existe a rota; muda só o texto e o teste.
- Estados: `pending` → `active` | descartada; `active` → `forgotten` | `archived`; `archived` → `active` (restaurar) |
  removida; `forgotten` → `active` (desfazer) | removida (Apagar de vez).
- Contrato/tabela: `MemoryState` ganha `archived`; `memories.state` aceita o valor (check/enum em migração do drizzle);
  `replacedBy: Id | null` em `Memory` e `memories.replaced_by`. `replaces` continua como está.
- Testes: `replaces` ativo arquiva a antiga e `replacedBy` aponta a nova; restaurar desfaz; proposta igual a esquecida
  é descartada pelo servidor; Apagar de vez permite aprender de novo; arquivada fora do prompt e do recall.

## 3. Extração só do que a pessoa disse

- Regra: um fato **sobre a pessoa** só nasce de mensagem da pessoa. O que um agente supôs, resumiu ou afirmou nunca é
  evidência. Fato guardado por agente (`zorel_remember`) continua possível, mas fica marcado como do agente
  (`agentId`) e nunca em escopo `user` sem evidência da pessoa.
- Cada memória de origem `auto` guarda as mensagens de evidência. Hoje a validação existe (`parseConsolidation`) e o
  resultado é descartado; passa a ser gravado.
- Contrato/tabela: `memory_evidence(memory_id → memories on delete cascade, message_id, at)`; `Memory.evidence:
  ReadonlyArray<{ messageId, chatId }>` (id e chat, sem o texto, para não duplicar conteúdo e não vazar de projeto
  para projeto). A tela Memória mostra "Dito em …" com link para a mensagem. Memória manual não tem evidência.
- Testes: memória cuja evidência é só mensagem de agente é descartada; evidência gravada e devolvida; apagar a memória
  apaga a evidência; apagar a mensagem não quebra a memória (some a referência).

## Decisões abertas para o dono

- **D1.** Habilidades e memórias fixas (`essential`) entram na revisão de 60 dias? Recomendo não: a pessoa as marcou.
- **D2.** Arquivada é visível e restaurável, ou some como esquecida? Recomendo visível por 30 dias, depois apagada.
- **D3.** Prazo de 60 dias fixo ou uma preferência? Recomendo fixo agora.
- **D4.** Fato de agente (`zorel_remember`) sobre a pessoa sem fala dela: bloquear ou só guardar como pendente? Recomendo
  pendente, nunca `active` sozinho.
- **D5.** Apagar a conversa apaga a evidência (mensagem some) mas mantém a memória? Recomendo manter, sem a referência.

## Fases

1. `stale` no servidor e na tela; textos "Ainda valem?" (sem migração).
2. Evidência gravada e mostrada (`memory_evidence`, migração aditiva).
3. Esquecer por regra do servidor + texto de "Apagar de vez" (sem migração).
4. `archived` e `replacedBy` (migração do estado), com restaurar.

Cada fase entra sozinha e é reversível; 1 e 3 não mexem no banco.

## Fora de escopo

- Esquecimento automático por idade, ou decaimento de relevância no recall.
- Migrar memórias existentes (dev, sem backfill: sem evidência antiga, a tela só não mostra "Dito em").
- Detectar contradição sem `replaces` explícito; mudar o mapa (entidades e relações); mudar orçamento do prompt.
- Memória de equipe/hospedagem com mais de um dono (segue como na spec 001).
