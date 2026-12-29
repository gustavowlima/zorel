# Zorel · Plano de melhoria de UI/UX para desktop

Proposta para o aplicativo desktop, a interface web em telas grandes e o site. Mobile fica fora desta entrega. Preservar a marca, os temas, a navegação lateral e a densidade de ferramenta de trabalho.

## Resultado esperado

Uma pessoa que acabou de entrar consegue delegar uma tarefa com suas próprias palavras, revisar quem vai executá-la e acompanhar o resultado. Quem já usa o Zorel consegue retomar o trabalho e resolver pendências sem passar pela configuração inicial outra vez.

**Cenário de referência** — “Compare três hotéis em Lisboa para duas pessoas, de 10 a 13 de maio, até €600 no total. Organize as opções em uma planilha.” Usar o mesmo pedido nos testes do produto e na demonstração do site. Identificar dados simulados como exemplo.

## Ordem de entrega

| Ordem | Entrega | Esforço relativo | Condição para avançar |
|---|---|---|---|
| P0.1 | Cadastro e boas-vindas | Pequeno | Quem já informou o nome pode seguir sem digitá-lo de novo |
| P0.2 | Primeiro pedido, configuração e envio | Grande | Pedido sobrevive à configuração, ao cancelamento e à falha recuperável |
| P1.1 | Agentes e estados vazios | Médio | Cada ação abre o fluxo certo e preserva o contexto |
| P1.2 | Continuidade entre Início, chat e resultado | Médio | É possível identificar responsável, pendência e entrega |
| P2 | Demonstração no site | Médio | O exemplo reproduz um fluxo validado no produto |

O esforço é uma estimativa de complexidade. Validar o escopo do P1.2 com dados de teste antes de estimar prazo. Legibilidade, teclado e tratamento de erros fazem parte de cada entrega.

## P0.1 · Evitar a segunda apresentação

No cadastro por convite, usar o nome da conta como sugestão editável para as boas-vindas. Se houver nome de preferência salvo para essa pessoa, respeitá-lo. Se não houver nome disponível, manter a pergunta atual. Em uma instalação compartilhada, trocar de conta ou servidor não pode revelar o nome anterior.

**Aceite** — testar convite, instalação local, troca de perfil e opção de pular. Pular leva ao Início em um estado utilizável. Conferir a origem do nome de conta antes de alterar a persistência local.

## P0.2 · Primeiro pedido

### Composição proposta para uma conta sem agentes, com provedor disponível

```text
 Início
             O que você quer delegar?

             ┌─────────────────────────────────────────────────┐
             │ Compare três hotéis em Lisboa para duas pessoas │
             │ e organize as opções em uma planilha.           │
             │                                                 │
             │ + Anexar       Sem projeto ▾    [Preparar agente]│
             └─────────────────────────────────────────────────┘
             Revise a proposta antes de enviar a tarefa.
             Escolher um modelo de agente      Criar do zero
```

Manter a largura atual do editor. Concentrar atenção no pedido e em uma ação principal. Mostrar sugestões apenas com o campo vazio. Ao selecionar uma, preencher um exemplo editável e focar o trecho a completar. Nunca substituir um rascunho existente sem escolha explícita.

### Comportamento

| Situação | Ação principal | O que acontece |
|---|---|---|
| Verificando conta e agentes | Aguardar | Reservar o espaço do controle sem piscar o aviso de configuração |
| Falta provedor | Conectar provedor | Explicar a necessidade, permitir escrever e voltar ao pedido após conectar |
| Sem agente, pedido vazio | Escolher modelo de agente | Abrir o catálogo no contexto atual. Continuar permitindo digitação |
| Sem agente, pedido preenchido | Preparar agente | Abrir o fluxo de criação com o pedido preenchido. Explicar qual modelo receberá o texto antes da geração |
| Há agentes, nenhum disponível no projeto | Escolher agente do projeto | Oferecer membros permitidos ou orientar como pedir acesso |
| Proposta pronta | Revisar e criar | Mostrar função, modelo, ferramentas e permissões de cada agente. Permitir editar ou remover |
| Agente disponível | Enviar | Indicar quem receberá o pedido. Enviar somente após a ação explícita |
| Geração falhou | Tentar novamente | Preservar conteúdo e oferecer criação manual |

**Reutilização técnica** — integrar `screens/home/index.tsx` ao modal de `screens/agents/new-agent/new-agent-host.tsx` e à geração em `use-draft.ts`, sob `apps/web/src`. A geração de propostas já existe. A passagem do pedido e o retorno com os agentes escolhidos devem ser implementados e testados. Manter texto e referências de anexos em memória, isolados por conta e projeto. Não inserir conteúdo na URL. O gerador atual recebe texto, modelo e projeto. Explicar que os anexos acompanham a tarefa no envio.

**Aceite** — escrever uma vez, cancelar o modal, reabrir, simular erro, tentar novamente e enviar. Verificar texto, anexos, projeto e destinatários em cada etapa. Uma confirmação produz uma única conversa mesmo com clique duplo. Fechar a proposta devolve foco ao editor. Uma resposta tardia após cancelar não cria agentes. Com agentes disponíveis, manter o envio direto e os atalhos existentes.

## P1.1 · Cada estado vazio leva a uma ação útil

| Área | Composição e ação | Critério de aceite |
|---|---|---|
| Agentes | Mostrar uma seleção do catálogo existente com função, exemplo de entrega e ferramentas. Oferecer catálogo completo e criação manual | Escolher um modelo abre sua configuração sem repetir a escolha |
| Rotinas | Na primeira visita sem rotinas, sugerir “Resumo de segunda-feira” junto à semana, com opção de dispensar | Abrir editor com recorrência sugerida. Confirmar agente, horário e fuso antes de ativar |
| Artefatos | Reunir “Criar documento”, “Criar planilha”, demais formatos e “Enviar arquivo” perto da orientação | Abrir o editor escolhido ou seletor de arquivo. Cancelar mantém a localização |
| Memória | Exemplo editável “Prefiro relatórios em português”, junto ao campo Ensinar | Mostrar escopo e exigir confirmação para guardar. Permitir esquecer |
| Tarefas | Dar precedência a Nova tarefa. Manter sugestões de contas em segundo plano | A tarefa pode ser criada sem ativar sugestões |
| Agenda | Manter a opção de adiar conexão e acesso às rotinas | Ao dispensar, a grade continua utilizável |
| Projetos e notificações | Preservar as entradas de projeto e a explicação de aprovações | Uma busca vazia oferece limpar filtros. Uma falha oferece tentar novamente |
| Uso e ajustes | Distinguir período sem atividade, ausência de conexão e falha de leitura. Manter explicações perto dos controles | Alterar período ou corrigir a conexão sem perder o contexto |

Aplicar a mesma regra em todas as listas. Distinguir primeira utilização, filtro sem resultado, falta de permissão, carregamento e falha. Exibir exemplos somente na primeira situação. Reutilizar os componentes de `packages/ui` e evitar criar uma segunda versão do catálogo.

## P1.2 · Retomar o trabalho

Esta etapa é uma hipótese de melhoria. A revisão inicial cobriu sobretudo telas vazias. Antes de redesenhar, preparar um projeto de teste com dois agentes, uma aprovação pendente, uma tarefa em execução, uma falha e uma planilha entregue.

1. **Início** — verificar as seções existentes de pendências, trabalho em andamento, resumo e recentes. Dar precedência a decisões que bloqueiam alguém. Cada linha deve abrir a conversa ou entrega correspondente.
2. **Chat** — conferir autor, ação solicitada, consequências e possibilidade de negar. Manter detalhes técnicos expansíveis. Ao falhar, indicar o que foi concluído e a partir de onde repetir.
3. **Editores** — abrir documento, planilha, quadro e tabela a partir de uma conversa. Verificar salvamento, falha, comentários e retorno à mensagem de origem.
4. **Navegador e terminal** — verificar projeto ativo, controle do usuário, processo em execução e como interrompê-lo. Confirmar que fechar um painel tem consequência previsível.

**Aceite** — pedir a alguém para localizar a aprovação, identificar o agente parado, abrir a planilha e retornar ao pedido. Registrar desvios e corrigir somente lacunas observadas. Conferir também o aplicativo Tauri com barra nativa e sidebar recolhida.

## P2 · Site

Manter a abertura e a demonstração de colaboração. Em `apps/site/index.html`, substituir a sequência de nove tópicos do Workspace por uma prévia navegável do projeto de Lisboa. Mostrar três momentos do mesmo trabalho, com conteúdo legível.

- **Pedido** — datas, orçamento e responsáveis.
- **Decisão** — uma opção excede o orçamento. Mostrar como a pessoa revisa o que o agente encontrou.
- **Entrega** — planilha comparável com fontes e total da estadia.

Usar imagens ou estados reais do produto com dados fictícios sinalizados. Manter recursos secundários em uma lista compacta e reservar as perguntas expansíveis para o FAQ. A demonstração deve funcionar por teclado, sem reprodução automática obrigatória.

## Qualidade visual e validação

- Usar os tokens de `packages/ui/src/tokens.css` e as orientações de `apps/web/DESIGN.md`. Conferir texto auxiliar, foco e controles desabilitados nos dois temas antes de mudar a escala tipográfica global.
- Testar 1280 × 720, 1440 × 900 e 1920 × 1080, zoom de 100% e 150%, sidebar aberta e recolhida. Em janelas baixas, manter a ação principal alcançável e permitir rolagem no modal.
- Validar pt-BR e inglês, nomes longos, navegação por Tab, Escape, retorno do foco, leitor de tela e movimento reduzido. Estados importantes precisam de texto além da cor.
- Cobrir com testes de componente a escolha da ação principal e a preservação do pedido. Rodar `bun run test:app` e `bun run check:app` após implementar. Registrar capturas antes e depois com os mesmos dados.

### Como decidir se melhorou

Proposta de teste moderado com cinco pessoas, incluindo iniciantes e usuários recorrentes. Medir a versão atual primeiro. Usar tarefas equivalentes e alternar a ordem das versões. As metas abaixo são critérios propostos para o piloto, sem dados observados até aqui.

| Tarefa | Meta proposta |
|---|---|
| Enviar o primeiro pedido sem orientação | Pelo menos 4 de 5 concluem |
| Cancelar a configuração e voltar ao pedido | 5 de 5 recuperam texto, anexos e projeto |
| Explicar quem vai agir e o que foi autorizado | Pelo menos 4 de 5 respondem corretamente |
| Retomar uma entrega existente | Pelo menos 4 de 5 encontram a entrega e a conversa de origem |
| Verificar controle sobre a execução | Zero envios ou ativações involuntárias |

Comparar tempo até o primeiro envio, tentativas bloqueadas e repetições de informação. Separar o tempo de espera pelo provedor. Registrar observações sem coletar o conteúdo real das conversas. Tratar os resultados do piloto como evidência qualitativa.
