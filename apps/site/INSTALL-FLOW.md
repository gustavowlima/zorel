# Instalador único: roteiro no terminal

Comando único para o app e para o servidor:

```sh
curl -fsSL https://zorel.dev/install | sh
```

Este documento descreve cada tela do instalador, os textos em pt-BR e em inglês, o que já vem marcado e as mensagens de erro. A implementação fica com o backend: `apps/site/install` (sh POSIX) e o assistente `zorel-server setup` (`apps/server/src/setup/main.ts`, textos em `packages/i18n`).

> **Estado (2026-12-16):** o assistente do servidor (`zorel-server setup`) já segue este roteiro em acesso, token,
> resumo e "nada muda antes da confirmação". Duas decisões do dono mudaram o texto abaixo: **"Como instalar?" continua
> sendo uma pergunta, com o Docker marcado** (e instalado pelo assistente quando falta), e há um passo opcional para
> entrar na conta de IA. O comando único `install` (tela M1) ainda não existe: o servidor usa `zorel.dev/server`. O app tem o seu: `zorel.dev/install` (`apps/site/install`, macOS e Linux) e `zorel.dev/install.ps1` (Windows), sem perguntas, com `--plan`.

## Princípios

1. **Enter sempre funciona.** Toda pergunta tem um padrão sensato. Quem só aperta Enter chega a um Zorel funcionando, desde que entre na conta do Tailscale pelo link que aparece.
2. **Uma pergunta por tela, e só quando a resposta não pode ser descoberta.** Idioma, sistema, chip, systemd, Docker, instalação anterior e se a máquina tem tela são detectados, não perguntados.
3. **Nada muda na máquina antes do "Instalar agora?".** Hoje o Tailscale é instalado antes do resumo. Isso deve passar para depois da confirmação.
4. **Os rótulos falam do resultado, e o nome da tecnologia fica no detalhe.** A pessoa escolhe "rede privada", não "Tailscale".
5. **Todo erro diz o que aconteceu, se algo mudou e o que fazer.** Antes da confirmação, o erro sempre termina com "Nada foi alterado.".

## Visual no terminal

- **No `install` (sh):** é um menu numerado. O padrão vem marcado com `›` e aparece entre colchetes no prompt, e Enter aceita. Quando o locale não é UTF-8, `›` vira `>` e `…` vira `...`.
- **No assistente (`@clack/prompts`):** continua como hoje, com setas e Enter, e Esc ou Ctrl+C cancelam.
- **Cores:** só onde o terminal aceita (`[ -t 1 ]` e `NO_COLOR` vazio). Erro em vermelho com `✗`, sucesso em verde com `✓`, dicas em cinza. Nada depende só da cor (WCAG 1.4.1), porque o símbolo vem sempre junto.
- O nome **Zorel** aparece uma vez no topo. Não há banner ASCII nem emoji.

---

## Detecção (antes de qualquer tela)

| Sinal | Como | Uso |
|---|---|---|
| Idioma | `LC_ALL`, `LC_MESSAGES`, `LANG`: `pt*` é pt-BR, `en*` é en | Se for `C`, `POSIX` ou vazio, faz a pergunta **I0**. O idioma resolvido segue para o assistente como `--lang`, para ele **nunca perguntar de novo**. |
| Sistema e chip | `uname -s`, `uname -m` (no Mac, `sysctl hw.optional.arm64`) | Define quais caminhos existem. |
| Tem tela? | Linux: `DISPLAY` ou `WAYLAND_DISPLAY` presentes **e** `SSH_CONNECTION` vazio | Define qual opção vem marcada. |
| Servidor já instalado | `/etc/zorel/setup.json` existe | Vai direto ao assistente, no menu de gerenciar (tela S-M). |
| App já instalado | macOS: `/Applications/Zorel.app`. Linux: `~/.local/bin/zorel` | O rótulo do app vira "Atualizar o app". |
| Terminal | `[ -r /dev/tty ]` | Sem terminal, não há perguntas (ver "Sem terminal"). |

### Qual caminho vem marcado

| Máquina | Pergunta M1? | Padrão |
|---|---|---|
| macOS | **Não** (o servidor não roda em macOS) | App |
| Linux x64 com tela, sem SSH | Sim | App |
| Linux x64 sem tela, ou por SSH | Sim | Servidor |
| Linux ARM64 | **Não** (o app ainda não existe para ARM64) | Servidor, com a linha informativa **M1-arm** |
| Servidor já instalado nesta máquina | **Não** | Gerenciar servidor (S-M) |
| `--app` ou `--server` | **Não** | O que a flag pedir |
| Windows, ou outro sistema | — | Erro **E-os** |

Flags do `install`:
- `--app` e `--server` pulam a pergunta M1.
- `--lang pt-BR|en` pula a pergunta I0.
- Qualquer outro argumento segue para o assistente.
- `https://zorel.dev/server` continua funcionando e equivale a `install --server`.

---

## Telas do `install` (sh)

### I0: Idioma (só quando não dá para detectar)

```
Zorel

Idioma / Language
› 1) Português (Brasil)
  2) English
[1]:
```
Entrada inválida: repete com `Digite 1 ou 2. / Type 1 or 2.`

### M1: Como vai usar

| | pt-BR | en |
|---|---|---|
| Título | Como você vai usar o Zorel nesta máquina? | How will you use Zorel on this machine? |
| Opção 1 | Neste computador: o app, para você trabalhar com os agentes | On this computer: the app, for you to work with the agents |
| Opção 1 (já instalado) | Atualizar o app neste computador | Update the app on this computer |
| Opção 2 | Como servidor da equipe: fica ligado, e a equipe conecta pelo app | As your team's server: always on, and the team connects from the app |
| Inválido | Digite 1 ou 2. | Type 1 or 2. |

```
Zorel

Como você vai usar o Zorel nesta máquina?
  1) Neste computador: o app, para você trabalhar com os agentes
› 2) Como servidor da equipe: fica ligado, e a equipe conecta pelo app
[2]:
```

**M1-arm**, uma linha no lugar da pergunta:
- pt-BR: `Esta máquina é Linux ARM64: vamos instalar o servidor da equipe (o app ainda não existe para ARM64).`
- en: `This machine is ARM64 Linux: installing your team's server (the app isn't available for ARM64 yet).`

### Caminho App

Sem perguntas. É o `apps/desktop/scripts/install.sh` de hoje, chamado com o idioma já resolvido.

| Passo | pt-BR | en |
|---|---|---|
| A1 | Baixando o Zorel para {macOS \| Linux}… | Downloading Zorel for {macOS \| Linux}… |
| A2 (só macOS, antes do sudo) | Para colocar o Zorel em Aplicativos, o macOS pede a senha de administrador. | To put Zorel in Applications, macOS asks for your administrator password. |
| A3 sucesso, macOS | ✓ Zorel instalado. Abra pelo Launchpad ou em Aplicativos. | ✓ Zorel is installed. Open it from Launchpad or Applications. |
| A3 sucesso, Linux | ✓ Zorel instalado em ~/.local/bin/zorel. Para abrir: zorel | ✓ Zorel is installed at ~/.local/bin/zorel. To open it: zorel |
| A3 Linux sem `~/.local/bin` no PATH | (linha extra) Adicione ~/.local/bin ao PATH para abrir com "zorel". | (extra line) Add ~/.local/bin to your PATH to open it with "zorel". |
| A4 (dica final, sempre) | Tem um servidor da equipe? No app: Adicionar servidor… | Have a team server? In the app: Add a server… |

Se o app for escolhido como root no Linux, mostre um aviso e uma confirmação, com padrão **Não**:
- pt-BR: `Você está como root: o app ficaria só para o root. Instalar mesmo assim? [s/N]`
- en: `You're running as root: the app would be for root only. Install anyway? [y/N]`

### Caminho Servidor (parte sh, antes do assistente)

| Passo | pt-BR | en |
|---|---|---|
| S0a (sem root, antes de chamar o sudo) | O servidor cria um serviço do sistema, então o instalador vai pedir a sua senha (sudo). | The server sets up a system service, so the installer will ask for your password (sudo). |
| S0b | Baixando o Zorel… (com a barra do curl) | Downloading Zorel… (with curl's progress bar) |
| S0c | ✓ Baixado e conferido | ✓ Downloaded and verified |

Em seguida chama `zorel-server setup --lang <idioma>` como root, lendo de `/dev/tty`.

---

## Telas do assistente (`zorel-server setup`)

### Decisão: qual acesso vem marcado

Hoje o padrão é o **Cloudflare Tunnel**, mas quem nunca fez isso trava nele. Antes da primeira pergunta, a pessoa precisa:
1. criar uma conta na Cloudflare,
2. ter um **domínio já gerenciado pela Cloudflare**,
3. entrar no Zero Trust, que pode pedir um cartão mesmo no plano grátis,
4. criar o túnel e o public hostname,
5. copiar um token longo de volta para o terminal.

São cinco passos fora do terminal, e qualquer um deles pode travar.

O **Tailscale** pede um passo só: abrir um link e entrar com Google, GitHub ou Microsoft. Ele instala sozinho, gera o endereço HTTPS sozinho (`maquina.tailnet.ts.net`) e é privado por padrão. O custo é que **cada pessoa da equipe instala o app Tailscale**, no computador e no celular, e precisa ser convidada para a rede.

**Decisão:**
- O padrão passa a ser **Tailscale**, com o selo "recomendado".
- Se `cloudflared` já estiver instalado na máquina, o padrão vira **Cloudflare**, porque a pessoa já passou por ele.
- A ordem das opções fica por facilidade.
- O custo do Tailscale aparece **antes** de confirmar, no resumo (S4), e de novo no fim (S6).

> Futuro: quando o relay (`apps/relay`) estiver publicado, ele deve virar o padrão, porque não pede conta nenhuma. Não entra agora.

### Perguntas que saem ou ficam para depois

| Hoje | Agora | Por quê |
|---|---|---|
| Idioma (no assistente) | Sai: vem do `install` como `--lang` | Evita perguntar duas vezes |
| "Como instalar?" (direto ou Docker) | **Sai** | Direto quando há systemd. Docker só quando falta systemd, ou com `--docker`. Quem não sabe o que é systemd não deveria precisar escolher. |
| "O Tailscale não está instalado. Instalar agora?" | **Sai** | Escolher Tailscale já é a resposta. A instalação acontece depois do "Instalar agora?". |
| Token da Cloudflare | Fica, e aceita **colar o comando inteiro** | A Cloudflare mostra `sudo cloudflared service install eyJ…`, e a pessoa cola a linha toda. O assistente extrai o token: a palavra mais longa que começa com `eyJ`, ou o texto depois de `--token`. |
| Resumo e confirmação | Fica | É o único ponto em que dá para desistir antes de mudar a máquina |

Com Tailscale, o caminho padrão fica com **uma pergunta** (acesso, com Enter) e **uma confirmação** (Enter). Depois disso, a pessoa só abre um link.

### S1: Abertura

```
┌  Zorel · servidor da equipe
◇  Linux x64 · systemd · Docker
```
(O texto não muda: `setup.title`, `setup.checking`, `setup.checked`.)

### S2: Acesso

`select`, com o padrão definido na decisão acima.

| Chave | pt-BR | en |
|---|---|---|
| `setup.access` | Como a equipe vai chegar até este servidor? | How will your team reach this server? |
| `setup.tailscale` | Rede privada (Tailscale) | Private network (Tailscale) |
| `setup.tailscaleHint` | o mais fácil: você só entra na sua conta por um link · cada pessoa usa o app Tailscale | the easiest: you just sign in through a link · each person uses the Tailscale app |
| `setup.cloudflare` | Endereço público pela Cloudflare | Public address through Cloudflare |
| `setup.cloudflareHint` | precisa de um domínio na Cloudflare · nenhuma porta aberta, o IP fica escondido | needs a domain on Cloudflare · no open port, the IP stays hidden |
| `setup.domain` | Meu domínio, direto nesta máquina | My own domain, straight to this machine |
| `setup.domainHint` | abre as portas 80 e 443 · o IP da máquina aparece | opens ports 80 and 443 · the machine's IP is visible |
| `setup.proxy` | Já tenho um proxy ou túnel | I already have a proxy or tunnel |
| `setup.proxyHint` | apontando para http://127.0.0.1:4317 | pointing to http://127.0.0.1:4317 |
| `setup.recommended` | recomendado | recommended |

Ordem: Tailscale, Cloudflare, domínio, proxy. O selo "recomendado" vai na opção marcada por padrão.

### S3: Detalhes de cada acesso

**S3-tailscale:** não tem pergunta. Segue direto para o resumo (S4).

**S3-cloudflare:** um `note` com os passos, e depois duas perguntas.

| Chave | pt-BR | en |
|---|---|---|
| `setup.cloudflareSteps` | 1. Abra one.dash.cloudflare.com › Networks › Tunnels › Create a tunnel › Cloudflared.<br>2. Dê um nome (ex.: zorel) e salve.<br>3. Em Public hostname, escolha o domínio e um nome (ex.: zorel.suaempresa.com), com o serviço HTTP localhost:4317.<br>4. Copie o comando de instalação que aparece. | 1. Open one.dash.cloudflare.com › Networks › Tunnels › Create a tunnel › Cloudflared.<br>2. Name it (e.g. zorel) and save.<br>3. Under Public hostname, pick the domain and a name (e.g. zorel.yourcompany.com), with the service HTTP localhost:4317.<br>4. Copy the install command it shows. |
| `setup.cloudflareToken` | Cole o comando da Cloudflare (ou só a chave) | Paste Cloudflare's command (or just the key) |
| `setup.badToken` *(nova)* | Não achei a chave aí. Ela começa com eyJ. | No key found there. It starts with eyJ. |
| `setup.cloudflareHost` | O public hostname que você criou | The public hostname you created |
| `setup.badHost` | Só o nome, ex.: zorel.suaempresa.com | Just the name, e.g. zorel.yourcompany.com |

O token é segredo. O campo deve ser `password` (mostra `▪`) e **nunca** pode aparecer no resumo nem em log.

**S3-domain**

| Chave | pt-BR | en |
|---|---|---|
| `setup.domainName` | Qual domínio? (ele já precisa apontar para o IP desta máquina) | Which domain? (it must already point to this machine's IP) |
| `setup.dnsMismatch` *(nova, aviso, não bloqueia)* | {host} ainda não aponta para esta máquina ({ip}). O HTTPS só vai funcionar depois que apontar. | {host} doesn't point to this machine ({ip}) yet. HTTPS will only work once it does. |

O `dnsMismatch` é desejável, mas não obrigatório. Ele aparece quando o DNS do domínio não resolve para nenhum IP da máquina. Se não der para descobrir o IP público, não mostre o aviso.

**S3-proxy**

| Chave | pt-BR | en |
|---|---|---|
| `setup.proxyUrl` | O endereço que a equipe vai abrir | The address your team will open |
| `setup.badUrl` | Precisa começar com https:// | It must start with https:// |

### S4: Resumo e confirmação

`note` com `setup.summary`, e depois `confirm` com padrão **Sim**.

| Chave | pt-BR | en |
|---|---|---|
| `setup.summary` | Endereço: {url}<br>Acesso: {access}<br>Dados: {data} | Address: {url}<br>Access: {access}<br>Data: {data} |
| `setup.summaryTailscaleUrl` *(nova, no lugar de {url})* | o nome desta máquina na sua rede Tailscale (aparece no fim) | this machine's name on your Tailscale network (shown at the end) |
| `setup.summaryTailscale` *(nova, linha extra só com Tailscale)* | Quem for usar precisa estar na sua rede Tailscale, com o app Tailscale no computador e no celular. | Everyone who uses it must be on your Tailscale network, with the Tailscale app on their computer and phone. |
| `setup.confirm` | Instalar agora? | Install now? |

`{data}` mostra `/var/lib/zorel/data` na instalação direta, ou `volume zorel-data` no Docker. Ela substitui a linha "Instalação", porque a pessoa não escolheu o método.

### S5: Progresso

São spinners. Os textos já existem; mudam a ordem e um texto novo do Tailscale.

1. Só com Tailscale: `Configurando o acesso…`. Se faltar, o Tailscale é instalado. Depois aparece o link:

| Chave | pt-BR | en |
|---|---|---|
| `setup.tailscaleUp` | Abra este link e entre na sua conta Tailscale (pode ser no celular): | Open this link and sign in to your Tailscale account (your phone works too): |

   O link vai numa linha sozinha, sem nada em volta, para dar para copiar. O spinner espera até a máquina entrar na rede.

2. `Baixando o Zorel…`, que termina em `Baixado e conferido`.
3. `Instalando…`, que termina em `Instalado`.
4. Com Cloudflare ou domínio: `Configurando o acesso…`, que termina em `Acesso pronto`.
5. `Aguardando o Zorel responder…`, que termina em `O Zorel está no ar`.

### S6: Pareamento e próximos passos

Mantém `setup.pairOwner`, `pairAddress`, `pairCode`, `pairInvite` e `pairHowOwner`. Acrescenta um `note` final:

| Chave | pt-BR | en |
|---|---|---|
| `setup.nextTitle` *(nova)* | Próximos passos | Next steps |
| `setup.nextSteps` *(nova)* | 1. No seu computador, instale o app: curl -fsSL https://zorel.dev/install \| sh<br>2. No app: Adicionar servidor… e cole o convite acima.<br>3. Para conectar outra pessoa, rode aqui: {cmd} | 1. On your computer, install the app: curl -fsSL https://zorel.dev/install \| sh<br>2. In the app: Add a server… and paste the invite above.<br>3. To connect someone else, run this here: {cmd} |
| `setup.nextTailscale` *(nova, linha extra só com Tailscale)* | Convide a equipe para a sua rede Tailscale: login.tailscale.com/admin/users | Invite your team to your Tailscale network: login.tailscale.com/admin/users |
| `setup.doneUp` | O Zorel está em {url} | Zorel is at {url} |

O `nextSteps` substitui o `setup.pairTip`, porque o passo 3 cobre o que ele dizia. O convite e o código ficam **acima** do `note`, para serem a primeira coisa que a pessoa procura.

### S-M: Servidor já instalado

Continua como hoje (`setup.existing`, `whatNow`, `update`, `newCode`, `uninstall`). As confirmações destrutivas continuam com padrão **Não**. Muda só uma coisa: a primeira opção, "Atualizar", vem marcada.

---

## Sem terminal (`curl … | sh` em script, sem /dev/tty)

- App: instala sem perguntar.
- Servidor, ou padrão servidor sem flag: termina com **E-tty**.
- Se o padrão detectado for app, instala o app e mostra antes uma linha: `Sem terminal: instalando o app. Para o servidor, rode num terminal com --server.` (en: `No terminal: installing the app. For the server, run it in a terminal with --server.`)

## Mensagens de erro

Todas saem em stderr, com `✗` e em vermelho quando há cor. O texto muda na causa e na ação; quando o erro acontece antes de qualquer mudança, ele termina com "Nada foi alterado." (en: "Nothing was changed."). As que já existem ficam como estão.

| Id | Quando | pt-BR | en |
|---|---|---|---|
| E-os | Windows ou outro sistema | Este instalador é para macOS e Linux. No Windows, baixe o app em zorel.dev. | This installer is for macOS and Linux. On Windows, download the app from zorel.dev. |
| E-arch | Chip desconhecido | O Zorel roda em x64 ou ARM64, não em {arch}. | Zorel runs on x64 or ARM64, not on {arch}. |
| E-server-mac | `--server` no macOS | O servidor da equipe roda em Linux. Neste Mac, instale o app: curl -fsSL https://zorel.dev/install \| sh | The team server runs on Linux. On this Mac, install the app: curl -fsSL https://zorel.dev/install \| sh |
| E-app-arm | `--app` em Linux ARM64 | O app ainda não existe para Linux ARM64. Aqui dá para instalar o servidor: curl -fsSL https://zorel.dev/install \| sh -s -- --server | The app isn't available for ARM64 Linux yet. You can install the server here: curl -fsSL https://zorel.dev/install \| sh -s -- --server |
| E-tty | Servidor sem terminal | O servidor faz algumas perguntas: rode este comando num terminal. | The server asks a few questions: run this command in a terminal. |
| E-sudo | Sem root e sem sudo | Precisa de permissão de administrador. Entre como root e rode o comando de novo. | Administrator rights are needed. Log in as root and run the command again. |
| E-tool | Falta `tar`, `curl` ou `sha256sum` | Falta o {tool} nesta máquina. Instale (ex.: sudo apt install {pkg}) e rode de novo. | {tool} is missing on this machine. Install it (e.g. sudo apt install {pkg}) and run again. |
| E-net | Download falhou | Não consegui baixar o Zorel ({reason}). Confira a internet desta máquina e rode de novo. | Couldn't download Zorel ({reason}). Check this machine's internet and run again. |
| E-sum | Checksum não bate | O download não bateu com o checksum publicado: nada foi instalado. Rode de novo; se repetir, avise em zorel.dev. | The download didn't match its published checksum: nothing was installed. Run again; if it repeats, report it at zorel.dev. |
| E-nosystemd | Sem systemd e sem Docker | Esta máquina não tem systemd nem Docker, e o Zorel precisa de um dos dois para ficar ligado. | This machine has neither systemd nor Docker, and Zorel needs one of them to stay running. |
| E-ts-timeout | O link do Tailscale não foi aberto em 10 min | A máquina não entrou na rede Tailscale. Rode o comando de novo quando puder abrir o link. | The machine didn't join the Tailscale network. Run the command again when you can open the link. |
| E-cancel | Esc ou Ctrl+C | Nada foi alterado. (antes da confirmação) / Parou no meio: rode de novo para terminar. (depois da confirmação) | Nothing was changed. (before confirming) / Stopped halfway: run again to finish. (after confirming) |
| E-start | Não respondeu | O Zorel não respondeu. Veja o motivo: {logs} | Zorel didn't respond. See why: {logs} |

## Acessibilidade e terminal

- Nenhuma informação depende só de cor ou símbolo: a cor sempre acompanha o texto.
- O padrão sempre aparece entre colchetes no `install`, para quem usa leitor de tela, e no `select` do clack aparece selecionado.
- Linhas com até 100 colunas. Os links ficam numa linha sozinha.
- `NO_COLOR` e a saída fora de TTY desligam as cores.

## Critérios de aceite

1. Num Mac, `curl -fsSL https://zorel.dev/install | sh` instala o app **sem nenhuma pergunta**, a não ser a senha do macOS.
2. Numa VM Ubuntu limpa, por SSH e com `LANG=C.UTF-8`: o idioma é perguntado **uma vez**, M1 vem com "servidor" marcado, e só com Enter (mais o link do Tailscale) termina com o convite de pareamento.
3. O assistente não pergunta idioma, método de instalação nem "instalar o Tailscale?".
4. Nada é instalado nem alterado antes do "Instalar agora?". Cancelar antes disso mostra "Nada foi alterado." e a máquina fica igual.
5. Colar a linha `sudo cloudflared service install eyJ…` inteira no campo do token funciona. O token não aparece na tela, no resumo nem em log.
6. Com Tailscale, o resumo e a tela final dizem que cada pessoa precisa estar na rede Tailscale.
7. `--app`, `--server` e `--lang` pulam as perguntas correspondentes, e `zorel.dev/server` continua indo direto ao servidor.
8. Todas as telas e erros existem em pt-BR e em inglês, e os do assistente ficam em `packages/i18n`.
9. Rodar de novo num servidor instalado vai direto a "O que você quer fazer?", com "Atualizar" marcado.

## Em aberto (decisão do dono)

- **Docker:** com esta proposta, o Docker não é mais uma pergunta. Ele só é usado quando a máquina não tem systemd, ou com `--docker`. Mesmo nesse caso, a imagem `ghcr.io/gustavowlima/zorel` precisa ser pública. Uma ressalva: a imagem é gerada a partir do repositório, então torná-la pública pode expor mais do código do que o pacote do R2. Isso vale conferir antes de abrir.
