# 051 Zorel Cloud

Status: aprovada pelo dono em 2026-12-18, com D1 a D7 como recomendados (decididas, ver o fim) e "tudo em Effect, já": o `Room` também migra. Data: 2026-12-18.
Dono, 2026-12-18 ("entra tudo"): aceita um serviço do Zorel no ar, mesmo opcional; Gmail entra; o serviço usa Effect
(HttpApi + Schema), como o resto do projeto. Só a spec; o código vem nas fases.

## Objetivo

Um serviço pequeno e **opcional** em Cloudflare Workers que faz só o que um computador atrás de NAT e sem endereço
público não consegue: (1) ser alcançado pelo celular (relay), (2) completar o login do Google com uma única URI de
retorno (broker), (3) receber o aviso do Google de que algo mudou (entrada de eventos) e repassá-lo ao servidor ou
desktop. Ele não guarda token, e-mail nem conteúdo. Sem ele nada quebra, e dá para trazer o próprio cliente Google e
hospedar o próprio relay.

## Baseline (o que já existe; não repetir)

| Tema | Hoje |
|---|---|
| Relay (021) | `apps/relay`: Worker + Durable Object `Room` por id de servidor, sem dependências, sem Effect, hibernação de WebSocket. Rotas `/register/<id>` (servidor, saída), `/s/<id>/msg` e `/s/<id>/ws` (celular). Quadros binários `id(16) + tipo(1) + payload` (`protocol.ts`: REQUEST, RESPONSE, OPEN, UP, DOWN, CLOSE). Selagem ponta a ponta no cliente e no servidor (`packages/contracts/src/seal.ts`): o relay só vê id, endereço, tempo e tamanho. 11 testes em `worker.test.ts` (miniflare). Limites no `Room`: 24 MB por pedido, 8 MB por mensagem, 60 s (504), 64 pendentes (503). Limite por endereço não está no código: é regra de rate limiting da Cloudflare (ainda não criada). `wrangler.toml` com domínio `relay.zorel.dev`; `RELAY_URL = wss://relay.zorel.dev` está no código do servidor. Falta: o relay em produção e o teste no iPhone (021, passo 5). |
| Identidade | `serverIdentity` (`devices.ts`): chave ECDSA P-256 no cofre; fingerprint = SHA-256 do SPKI em base64url = id no relay. O relay já prova a posse: manda um nonce, o servidor assina (`auth.ts`, `verifyServer`). O desktop também usa a chave (bridge). |
| Google Agenda (032) | `google.ts`: código + PKCE, `state` de uso único (10 min), escopos `openid email calendar.events`, tokens no cofre (`google-calendar:<pessoa>`, campo `client` impede renovar com outro cliente). Cliente: o colado pela pessoa/admin (G7) > o Desktop embutido no app do desktop, redirect loopback (G8) > cliente Web do admin num servidor (G3). Callback `/api/oauth/google/callback` em cada servidor. Sem serviço do Zorel no meio (G8). |
| Eventos (033) | Tabela `signals` (`recordSignal`, kinds `event.upcoming`, `event.ended`; depois `mail.received`), unicidade (pessoa, fonte, kind, chave). A fonte do Google é **polling a cada 10 min** (janela ±2 h). Detectores puros sobre os sinais. |
| Rotinas (012) | FR-016: gatilhos compartilham uma forma de evento (de onde veio, o que carrega) para entrarem agenda e e-mail depois sem mudar execuções, resultados e entrega. Agenda e e-mail estão fora de escopo da 012. |
| Docs | `docs/server.md`: conectores OAuth voltam a `ZOREL_PUBLIC_URL/api/oauth/callback`; `docs/guides/google-calendar.md` explica o cliente próprio. |

Lacunas que esta spec fecha: o login do Google exige um cliente por servidor (e um secret embutido em cada build do
desktop); não há aviso de mudança (só polling); o relay não está no ar; gatilhos de rotina sobre agenda e e-mail não existem.

## 1. Forma do serviço

- **Um Worker, um deploy** (`apps/relay` continua o dono; renomear a pasta não vale o risco): rotas `relay.zorel.dev/*` (como hoje)
  e `zorel.dev/oauth/*`, `zorel.dev/hooks/*`, `zorel.dev/v1/*` (o resto de `zorel.dev` segue no site). Sem banco, sem KV, sem R2.
  Estado só em memória e no `Room` (DO, que já guarda apenas as conexões abertas).
- **Tudo em Effect, `Room` incluído** (decisão do dono, 2026-12-18): o Worker de entrada é `HttpApi` + `Schema` (handler web do HttpApi) e
  o `Room` roda a sua lógica em Effect (pendentes, limites, autenticação, quadros como `Effect`/`Schema`; as bordas do runtime do DO,
  `acceptWebSocket`/`getWebSockets`/anexos, continuam chamadas diretas e síncronas, para a hibernação funcionar como hoje).
  O contrato da API fica em `packages/contracts/src/cloud.ts`; o servidor usa o mesmo contrato como cliente tipado.
  **Condição**: se o `Room` em Effect quebrar a hibernação, o contrato de testes ou ficar mais lento de forma mensurável, para-se,
  registra-se o número e a causa e o dono decide. `protocol.ts` não muda de formato; ganha um tipo no fim, `NOTICE = 6`
  (relay → servidor, só aviso, ver 4). Um servidor antigo descarta o tipo desconhecido (`decodeFrame` retorna `undefined`).
- **Contrato de não regressão**: o `worker.test.ts` atual passa **sem edição** depois da migração (mesmos 404, 426, 413, 503, 504).
- Cloud é escolha por instalação: constante de build `CLOUD_URL` (como `RELAY_URL`, nunca variável de ambiente), mais
  configuração para trocar o relay e o cliente Google pelos próprios. Desligado, o servidor se comporta como hoje.

### Spike da fase 2 (2026-12-18, Miniflare/workerd local, Effect 4.2.1)

- **Bundle** (`wrangler deploy --dry-run --minify`): relay de hoje 6 KiB (2,6 KiB gzip); Worker com HttpApi + Schema 573 KiB (190 KiB gzip). Longe do limite de 3 MiB do plano gratuito.
- **Cold start** (primeira resposta de uma instância nova): ~4–5 ms hoje; ~16–20 ms com HttpApi. Longe do limite de 1 s de inicialização.
- **`Room` em Effect** (500 pedidos sequenciais e 200 em paralelo pelo DO, 3 rodadas alternadas contra o `Room` antigo): sequencial 4,2 ms vs 3,9 ms, paralelo 1,6–2,9 ms vs 1,5–2,6 ms por pedido. Diferença ≤ 0,3 ms, dentro do ruído da máquina (desvio ~0,6 ms); não é mensurável de forma estável. O `worker.test.ts` passa sem edição (11 de 11).
- Não medido: hibernação real em produção (o Miniflare não prova que o DO dorme e acorda); a lógica usa os mesmos anexos de socket de antes.
- `/register` e `/s/*` continuam como uma função em Effect (não um `HttpRouter`): a resposta 101 com `webSocket` não cabe num `HttpServerResponse`.

## 2. Identidade sem senha

- Todo pedido a `/v1/*` é assinado com a chave que o servidor/desktop já tem (ECDSA P-256, SHA-256). Cabeçalhos:
  `x-zorel-key` (JWK público compacto), `x-zorel-ts`, `x-zorel-nonce`, `x-zorel-sig` sobre
  `v1\n<método>\n<caminho>\n<sha256 do corpo>\n<ts>\n<nonce>`. O id é o fingerprint do SPKI: o mesmo cálculo de `verifyServer`
  (extrair para uma função só, usada pelo `Room` e pela API). Janela de ±60 s. Sem estado: um replay dentro da janela só
  repete uma operação idempotente (código do Google só vale uma vez; refresh é idempotente).
- Limites: **por identidade** no `Room` do id (contador em memória, janela deslizante; é um DO por id) e **por IP** com a regra de
  rate limiting da Cloudflare (a mesma que a 021 já pedia para `/s/*`; valores definidos e testados na fase 1).
  Cota por identidade: `begin` 10/h, `token` 20/h, `refresh` 120/h, `channel` 20/dia. Estouro dá 429 com `retry-after`.
- Uma identidade é grátis (qualquer um gera uma chave): por isso os limites são por IP também, e nada na API devolve dado
  de outra pessoa: o serviço só repassa o que o Google devolve a quem tem o code/refresh token.
- Porta aberta: o formato leva `v:1` e ignora um campo opcional `acct` (conta com e-mail, futura). Nada de conta agora.

## 3. Broker de OAuth do Google

Um cliente OAuth **Web** do Zorel; uma URI de retorno: `https://zorel.dev/oauth/google`. Sem armazenar nada: o `state`
carrega tudo, assinado.

1. `POST /v1/oauth/google/begin` (assinado) `{ features: ("calendar"|"gmail")[], dest, challenge }` → `{ url }`. O app gera o
   verifier PKCE e manda só o challenge. `dest` é validado **aqui**: `http://127.0.0.1|[::1]|localhost:<porta>/api/oauth/google/callback`
   (desktop) ou `https://<host>/api/oauth/google/callback` (servidor; host com nome, nunca IP nem rede privada).
   `state = base64url(json{ id, dest, features, exp(10 min), n }) + "." + HMAC-SHA256(STATE_KEY, json)`.
2. Google volta em `GET /oauth/google?code&state`. O broker confere a assinatura e a validade e responde **302 para o `dest` do
   state, com `code` e `state`**. Nunca lê `dest` de parâmetro solto: sem redirecionador aberto. Se `error=`, mostra uma página
   fixa. Esta página só mostra o host do destino ("Voltando para o Zorel de <host>").
3. O app redime: `POST /v1/oauth/google/token` (assinado, mesmo id do state) `{ code, verifier, state }`. O broker troca com
   o secret e devolve `{ access_token, refresh_token, expires_in, scope, id_token }` e esquece. O e-mail vem do `id_token`, como hoje, e fica só no cofre do app.
4. `POST /v1/oauth/google/refresh` (assinado) `{ refresh_token }` → novo `access_token`. O refresh token mora no cofre do app (`google-calendar:<pessoa>`, `client: "cloud"`), nunca no serviço.
- **Escopos só quando a pessoa liga cada função**: Agenda: `calendar.events`; Gmail: `gmail.readonly`, pedido depois com
  `include_granted_scopes=true` quando ela liga "gatilhos de e-mail". O servidor valida o `scope` devolvido e trata escopo a menos como função desligada.
- Tokens trocados de cliente não renovam (já tratado por `Stored.client`): trocar entre Cloud, cliente próprio e embutido pede reconectar, com aviso.
- **Decisão D1 (secret)**: o cliente "App para computador" só aceita retorno em loopback (a confirmar na doc do Google); então não serve para uma única
  URI `https://` e não atende servidor público. **Recomendo cliente Web + secret no broker** (Workers Secret): é o único modo de ter uma URI
  só, vale igual para desktop e servidor, e tira o secret de dentro de cada build do desktop (hoje embutido e extraível), com um ponto de
  rotação. Custo: o broker entra no caminho da renovação (indisponível, o token em cache ainda vale ~1 h; o cliente próprio é a saída).

## 4. Entrada de eventos

O Google só avisa por URL pública; o desktop não tem uma. O serviço recebe o aviso e entrega **só** `NOTICE {kind, ref}` ao
`Room` do servidor, que o repassa pela conexão que já existe. O conteúdo vem do Google, pelo servidor, com o token da pessoa.

- **Agenda**: o servidor pede `POST /v1/hooks/channel` `{ kind: "calendar", ref }` e recebe `{ id, token, address }`. `id` é aleatório;
  `token = v1.<serverId>.<ref>.<mac>` (HMAC com `HOOK_KEY`). O servidor chama `events.watch` com esses valores
  e `address = https://zorel.dev/hooks/google/calendar`. O Google posta sem corpo (`X-Goog-Channel-Token`, `X-Goog-Resource-State`);
  o Worker confere o MAC, extrai `serverId/ref` do próprio token (sem mapa guardado), manda o `NOTICE` ao `Room` e responde 200. `sync` inicial é ignorado.
  O servidor então roda `events.list` com `syncToken` (410 → leitura completa) e grava `signals` (033).
- **Gmail**: o servidor chama `users.watch` com `topicName` do tópico do Zorel (Pub/Sub; o Gmail só publica nele), renovado a cada 24 h.
  Uma assinatura **push** entrega em `https://zorel.dev/hooks/google/gmail` com JWT OIDC da conta de serviço (o Worker valida `aud`
  e `email`). O corpo traz `{emailAddress, historyId}`: o Gmail **não** deixa pôr um token. Logo o Worker precisa saber qual
  servidor atende aquele e-mail. Solução mínima: `POST /v1/hooks/gmail/register {email, ref}` (assinado, renovado junto com o watch) grava num DO `MailIndex` apenas
  `HMAC(INDEX_KEY, email) → [{serverId, ref}]`, com alarme de expiração em 8 dias. Nunca o e-mail. O aviso sai como `NOTICE {gmail, ref}` sem `historyId`; o servidor usa o seu `history.list`.
  Esta é a única exceção a "sem estado" (D3).
- **Entrega**: sem servidor conectado o aviso é descartado (nada guardado). Ao conectar, o servidor faz uma sincronização de
  recuperação. Avisos do mesmo `kind/ref` são juntados (no máx. 1 a cada 30 s no `Room`).
- **Renovação e expiração**: o servidor renova o canal do Calendar na metade da vida e em cada início; Gmail todo dia. Canal vencido ou
  `404/410` recria. **Polling é a rede de segurança e não é removido**: com Cloud ligado e canal vivo, de 10 min passa a 30 min; sem aviso por
  2 h, volta a 10 min. Sem Cloud, igual a hoje.
- Segurança: o Worker não confia no que o POST do Google diz além do MAC/JWT; nenhum corpo é registrado.

## 5. Gatilhos de rotina

Sem mudar como as rotinas rodam (012 FR-016): o `signal` da 033 já é a forma única de evento (fonte, kind, chave, `at`, payload pequeno).
Novos gatilhos leem esse formato; polling e push escrevem o mesmo sinal, então a chave de unicidade evita disparo duplo.

| Gatilho | Sinal | Quando dispara | Parâmetros |
|---|---|---|---|
| Reunião começa | `event.upcoming` | no `at` (início), ou N min antes | minutos antes (0–60), só com outros convidados (opcional) |
| Reunião termina | `event.ended` | no `at` (fim) | idem |
| E-mail chegou de… | `mail.received` | ao gravar o sinal | remetente (endereço ou domínio) |

- `mail.received`: payload `{ from, subject (≤120), threadId }`, vindo de `messages.get format=metadata`. Corpo e anexos nunca são lidos nem guardados pelo gatilho.
- Dedupe: (rotina, chave do sinal). Reunião movida atualiza `at` e rearma o gatilho que ainda não disparou.
- Os gatilhos funcionam sem Cloud (polling) e com cliente próprio ou embutido; Cloud só encurta a latência.
- No servidor, o gatilho usa o cliente do admin e a conta Google de cada pessoa.

## Regras do serviço

- Opcional e substituível: Cloud ligado por instalação; `CLOUD_URL` e `RELAY_URL` trocáveis; cliente Google próprio vence o broker.
- Sem banco. Estado permitido: conexões abertas e contadores em memória no `Room`; `MailIndex` com hash e expiração (D3).
- Logs sem conteúdo: só rota, status, 8 primeiros caracteres do id, contagens. **Nunca** query string (carrega `code` e `state`), nem corpo, e-mail ou token. Logpush e tail desligados. Um teste (como "the relay logs no payload") envia valores conhecidos e confere que não aparecem em nenhum log.
- Segredos (só estes): `GOOGLE_CLIENT_SECRET`, `STATE_KEY`, `HOOK_KEY`, `INDEX_KEY` (Workers Secrets; fora do repositório; conta Cloudflare com 2FA). `STATE_KEY`/`HOOK_KEY`/`INDEX_KEY` levam `kid` e o serviço aceita a atual e a anterior; o secret do Google é trocado criando o novo no console, subindo e apagando o velho. Rotação a cada 90 dias e em qualquer suspeita; roteiro em `docs/cloud.md`.
- Falha do Cloud nunca derruba o app: erro vira "Cloud indisponível", o app segue com polling e o que já tinha.

## Tabelas e contratos

- Servidor: `Stored.client` ganha `"cloud"`; `Settings`: `cloud:enabled`; nada de tabela nova (sinais já existem na 033). `Settings` guarda por pessoa `ref` do canal (opaco) e a data de vencimento.
- Contrato `cloud.ts` (Schema): `Begin`, `TokenRequest/TokenResponse`, `Refresh`, `Channel`, `GmailRegister`, `Notice { kind: "calendar"|"gmail", ref }`, `Problem { code, retryAfter? }`.
- `protocol.ts`: `Kind.NOTICE = 6`. Nenhuma outra mudança de quadro.
- `wrangler.toml`: rotas de `zorel.dev`, DO `MailIndex` (migração `v2`, classe SQLite), secrets acima.

## Testes

- Relay: `worker.test.ts` atual, sem edição, passa depois da migração; novo: `NOTICE` chega ao servidor assinado e a um servidor antigo não quebra.
- Identidade: assinatura válida; adulterada, fora da janela e chave que não bate com o id são 401; cota por identidade dá 429.
- Broker: `state` adulterado ou vencido recusado; `dest` fora da regra recusado no `begin`; o callback nunca redireciona para algo que não esteja no state; `token` com id diferente do state recusado; escopo a menos tratado; secret nunca aparece em resposta nem log.
- Hooks: token com MAC errado, canal desconhecido e JWT com `aud` errado são ignorados (200 vazio sem entrega); `sync` não gera aviso; dois avisos em 30 s viram um; servidor offline descarta.
- Servidor: com Cloud desligado nada muda (teste de regressão do `google.test.ts`); aviso dispara sync com `syncToken`; 410 refaz; polling cobre aviso perdido; um sinal vindo por push e por polling dispara a rotina uma vez.
- Sem chamada real ao Google nos testes (cliente injetável, como 032 FR-006). Uma verificação manual por fase no ambiente real.

## Riscos

- **Disponibilidade**: o Cloud é ponto único para celular remoto, login novo, renovação e avisos. Mitigação: tudo opcional, token em cache, polling, cliente próprio, relay próprio. Meta de operação ainda não definida (D7).
- **Abuso**: identidades grátis, URL pública de hook, relay como túnel. Limites por IP e identidade, teto de corpo, quadros opacos, `NOTICE` juntado; hooks sem corpo útil.
- **Verificação do app no Google** (maior prazo, começar já): `calendar.events` é escopo **sensível** (verificação de marca, domínio, política de privacidade, vídeo de demonstração). `gmail.readonly` é **restrito**:
  além disso, avaliação de segurança anual por terceiro (CASA) e uso limitado aos dados do app; como os tokens passam pelo broker, deve-se assumir que se aplica.
  Sem verificação, o app fica em "Testing": até 100 usuários e refresh token que expira em 7 dias. Pré-requisitos: política de privacidade em `zorel.dev/privacy`, domínio verificado no Search Console e no Cloud (necessário também ao endereço do webhook), tela de consentimento com os escopos exatos.
- **Privacidade**: o broker vê tokens em trânsito (memória). O Pub/Sub vê o e-mail do usuário do Gmail e o `historyId`. Política de privacidade e documentação precisam dizer isso com clareza.
- **Phishing de consentimento**: um link `begin` de um atacante leva a vítima ao Google com o app "Zorel"; o atacante receberia o code no seu `dest`. Mitigação: `dest` fixo no state (só loopback ou https com nome) e o Google mostra o app e os escopos; a página intermediária com o host do destino não foi construída (o callback é um 302); risco residual aceito.
- **Dependência de Effect no Worker e no `Room`**: tamanho do bundle, cold start e latência do `Room`; medir no spike da fase 2 antes de migrar.

## Custos (ordem de grandeza; conferir as tabelas atuais antes de decidir)

Plano pago dos Workers (US$ 5/mês de base) cobre o início. O que cresce: pedidos do Worker, pedidos do DO (mensagens de WebSocket entram com desconto na hibernação) e, no Gmail, mensagens do Pub/Sub (centavos por GB, fora da faixa grátis). O 1 aviso/30 s por canal limita o custo por servidor. A avaliação CASA do Gmail custa dinheiro e semanas (valor não levantado). Domínio já existe.

## O que não foi confirmado

- Duração máxima e `expiration` aceita no canal do Calendar (a doc fala em canais que expiram; o valor e a renovação ideal vêm de teste).
- Cotas e limites do Pub/Sub e do `users.watch`; se o tópico precisa estar no mesmo projeto do cliente OAuth.
- Que o cliente "App para computador" só aceita loopback (afeta D1).
- Se `gmail.readonly` é o escopo mínimo (D4) e se o CASA se aplica a um broker sem armazenamento.
- Nome exato do handler web do HttpApi na 4.2.1 e peso do bundle; detalhes do rate limiting da Cloudflare (regra x binding).

## Decisões (D1 a D7 aprovadas pelo dono em 2026-12-18, como recomendado)

| # | Decisão | Decidido |
|---|---|---|
| D1 | Secret no broker (cliente Web) ou cliente Desktop com PKCE sem secret | **Cliente Web com secret no broker** (seção 3); retirar o secret dos builds do desktop |
| D2 | Cloud ligado por padrão? | **Desligado até a pessoa usar algo que precisa** (celular remoto, Conectar Google); aviso claro na hora de ligar; nunca silencioso |
| D3 | Gmail: índice `HMAC(e-mail) → servidor` num DO | **Aceitar** (só hash, expira em 8 dias). Alternativa: Gmail só por polling, sem push, e sem exceção |
| D4 | Gmail: `gmail.readonly` ou `gmail.metadata` | **Perguntar ao Google/testar antes da fase 5**; usar o menor que sirva para remetente e assunto |
| D5 | Domínio: API e hooks no apex `zorel.dev` (rotas) ou subdomínio | **Apex** para `/oauth/google` (exigência do dono) e `/hooks`; `relay.zorel.dev` como está |
| D6 | Aviso com o servidor offline | **Descartar**; recuperar por sincronização na conexão |
| D7 | Meta de disponibilidade e quem atende o serviço | Definir antes da fase 2; sem SLA público, a spec assume "melhor esforço" |

## Fases (pequenas e reversíveis)

1. **Relay no ar + teste do iPhone.** Sem código novo além de regra de rate limit: deploy do `apps/relay` em `relay.zorel.dev`, regra por IP, `RELAY_URL` em build de teste, teste no celular real (021 passo 5). Em paralelo e sem código: política de privacidade, domínio verificado, pedido de verificação do app no Google (Agenda). Volta atrás: desligar `RELAY_URL`.
2. **Base Effect.** Spike de bundle e cold start; Worker de entrada em HttpApi e `Room` em Effect, com as mesmas rotas, assinatura, limites, `cloud.ts`. `worker.test.ts` passa sem edição. Volta atrás: trocar a entrada pelo `worker.ts` antigo.
3. **Broker da Agenda.** `begin`/callback/`token`/`refresh`, escopo `calendar.events`, servidor e desktop usam quando Cloud está ligado. Volta atrás: cliente embutido/próprio como hoje.
4. **Entrada de eventos da Agenda.** `NOTICE`, canais do Calendar, sync por `syncToken`, polling mais lento com rede de segurança, gatilhos "reunião começa/termina".
5. **Gmail.** Escopo pedido ao ligar, Pub/Sub, `MailIndex`, `history.list`, `mail.received`, gatilho "e-mail chegou de…". Só depois de D3, D4 e do caminho da verificação restrita.

## Fora de escopo

Conta com e-mail e senha no Cloud; guardar tokens, e-mails ou mensagens no serviço; Outlook e outros provedores; envio de e-mail e escrita no Gmail; Zorel Cloud como hospedagem de servidor; notificações push de celular (APNs/FCM); fila de avisos para servidor offline; painel de administração; cobrança.

## Estado da implementação (2026-12-18, branch `feat/zorel-cloud`)

- Fase 2 feita: `Room` e entrada em Effect (`apps/relay/src/worker.ts`), `NOTICE = 6`, assinatura de pedidos (`identityOf` em `auth.ts`, `signCloudRequest` em `packages/contracts/src/cloud.ts`), limites por identidade no `Room`. Bundle final do Worker com o broker: 601 KiB (200 KiB gzip).
- Fase 3 feita no código: broker `begin`/callback/`token`/`refresh` (`apps/relay/src/cloud.ts`); no servidor `apps/server/src/cloud.ts` e `Stored.client = "cloud"` (`google.ts`), com `cloud:enabled` desligado por padrão e cliente próprio vencendo o broker.
- Pendente: rota e tela para ligar `cloud:enabled` (hoje só `setEnabled` no código); secrets e `GOOGLE_CLIENT_ID` no Cloudflare; deploy, domínio e rate limit por IP (fase 1, do dono); a rota interna `notice` do `Room` existe, mas nada a chama até a fase 4.
