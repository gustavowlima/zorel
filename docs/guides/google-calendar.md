# Conectar o Google Agenda ao Zorel

**No aplicativo do computador, não é preciso configurar nada**: ele vem com o cliente do Zorel, basta clicar em
**Conectar**. Este guia é para dois casos:

- **Você hospeda o Zorel num servidor**: o cliente OAuth é seu, criado no Google Cloud por um owner/admin, e vale para a
  equipe toda (o Google só devolve a pessoa para endereços cadastrados no cliente).
- **Você prefere usar o seu próprio cliente** no computador, no lugar do cliente do Zorel.

O cliente é configurado **uma vez por Zorel**. Depois **cada pessoa** clica em **Conectar** e entra com a **própria** conta Google (cada uma tem seus tokens). O Client secret fica no chaveiro do sistema (ou no cofre do servidor), nunca no banco.

## 1. Criar o projeto

1. Abra <https://console.cloud.google.com/> e entre com sua conta Google.
2. No seletor de projetos (topo), clique em **Novo projeto**, dê um nome (por exemplo "Zorel") e **Criar**.

## 2. Ativar a Google Calendar API

1. Menu › **APIs e serviços** › **Biblioteca**.
2. Busque **Google Calendar API** e clique em **Ativar**.
3. Para **Exportar para Google Sheets** (planilhas), ative também a **Google Drive API**.

## 3. Tela de consentimento OAuth

1. **APIs e serviços** › **Tela de consentimento OAuth** (ou **Google Auth Platform** › **Branding**).
2. Tipo de usuário: **Externo** (ou **Interno**, se for uma conta Google Workspace e só gente da sua organização usar).
3. Preencha nome do app, e-mail de suporte e e-mail de contato.
4. Em **Escopos** (Data access), adicione:
   - `openid`
   - `.../auth/userinfo.email` (email)
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/drive.file` (só para exportar planilhas: dá acesso apenas aos arquivos que o Zorel criar)
5. Em **Usuários de teste** (Audience), adicione o e-mail de **cada pessoa** que vai conectar a agenda (até 100 enquanto o
   app estiver em modo Testing). Quem não estiver na lista recebe um erro de acesso do Google.

## 4. Criar o cliente OAuth

**APIs e serviços** › **Credenciais** › **Criar credenciais** › **ID do cliente OAuth**:

- **Zorel no seu computador**: tipo **App para computador**. Não há URI para registrar: o Google aceita o endereço
  local (`http://127.0.0.1:<porta>/api/oauth/google/callback`) que o Zorel mostra na tela de configuração.
- **Servidor de equipe**: tipo **Aplicativo da Web**. Em **URIs de redirecionamento autorizados**, adicione exatamente o
  endereço que o Zorel mostra, por exemplo `https://zorel.suaempresa.com/api/oauth/google/callback`. Só administradores
  do servidor podem salvar o cliente.

Copie o **Client ID** e o **Client secret**.

## 5. Colar no Zorel

1. Agenda › **Conecte sua agenda** › Google Agenda › **Conectar** (ou Ajustes › Conectores › Suas contas ›
   **Cliente Google**).
2. Cole o Client ID e o Client secret, confira a URI de redirecionamento (botão **Copiar**) e clique em **Salvar**.
3. O navegador abre o Google: escolha a conta e permita. A aba diz que pode ser fechada e a Agenda já mostra seus eventos.

Para trocar ou remover o cliente: Ajustes › Conectores › Suas contas › **Cliente Google**. Depois de trocar, cada pessoa
conecta de novo. Removido no computador, volta a valer o cliente do Zorel.

## Modo de teste: validade de 7 dias

Enquanto o app estiver em **Testing** na tela de consentimento, o Google expira a autorização (o refresh token) em
**7 dias**: depois disso, clique em **Conectar** de novo. Para acabar com isso, publique o app (**Publicar app**, "In
production") e passe pela verificação do Google para o escopo sensível `calendar.events`; com o app verificado a
conexão não expira.

## Para desenvolvimento

As variáveis `ZOREL_GOOGLE_CLIENT_ID` / `ZOREL_GOOGLE_CLIENT_SECRET` (computador) e `ZOREL_GOOGLE_WEB_CLIENT_ID` /
`ZOREL_GOOGLE_WEB_CLIENT_SECRET` (servidor) servem de alternativa quando nenhum cliente foi salvo no app.

`bun run desktop:build` grava o cliente do Zorel (tipo **App para computador**) no aplicativo a partir de
`ZOREL_GOOGLE_CLIENT_ID` / `ZOREL_GOOGLE_CLIENT_SECRET`; na release, dos segredos de mesmo nome no GitHub. Sem eles, o
aplicativo pede o cliente da pessoa.
