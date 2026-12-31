# Zorel on a server

Zorel can run on a machine you control (a VPS or a box at home) and be used by a team from the Zorel app: each person
has private chats and memory, and sees the projects they were added to. People sign in to the web app with an e-mail and
password. The desktop and phone apps can connect a device with a one-time code. Spec: `specs/014-server-team/spec.md`.

## What it needs

- Linux with Docker or Podman (or Bun 1.4.4 to run from source).
- An address people reach over HTTPS: a domain behind a reverse proxy (Caddy below), or a Tailscale name.
  Plain HTTP is accepted only for `localhost`.
- One folder for the data (the database, the vault, the agents' files).

## Settings (environment)

| Variable | Required | What it is |
|---|---|---|
| `ZOREL_SERVER` | yes | `1` turns server mode on (the image sets it) |
| `ZOREL_PUBLIC_URL` | yes | The address people type in the app, e.g. `https://zorel.example.com`. Origins and OAuth returns come from it |
| `ZOREL_MCP_URL` | no | A public address for Zorel's MCP server alone, e.g. `https://mcp.example.com` (see [Zorel's MCP server](#zorels-mcp-server)) |
| `ZOREL_LISTEN` | no | Where the server listens. Default `127.0.0.1:4317`; the image uses `0.0.0.0:4317` |
| `ZOREL_TRUSTED_PROXIES` | no | Comma-separated addresses of your reverse proxies; only their `X-Forwarded-For` is believed |
| `ZOREL_HOME` | no | The data folder (the image uses `/data`) |
| `ZOREL_WEB_DIR` | no | Folder with the web build: build it with `bun run build:web` and set `ZOREL_WEB_DIR=apps/web/dist` (the folder holds `index.html`). Set, the server also serves the app to browsers and offers e-mail and password sign-in; absent, none of that exists. Set but wrong, it refuses to start |
| `ZOREL_ALLOWED_ORIGINS` | no | Extra origins a browser may open sockets from (exact, `https://…`; `http://localhost:5173` for development; never `*`). The public URL is always allowed. They can't read responses or change things with the cookie |
| `ZOREL_FOLDER_ROOTS` | no | Where a project's folder is picked from, separated like `PATH` (`/srv/projects:/home/team/repos`). Default: the home folder. Listing shows only real folders inside them, never hidden folders, links that lead out, or the data folder. A project's folder (picked or cloned into) must be inside them by the same rule, and only owners and admins choose it. `/` is refused |

A misconfigured server refuses to start and says why. It never starts open.

## Install it (one command)

On the server, in a terminal:

```sh
curl -fsSL https://zorel.dev/server | sh
```

It downloads this machine's server bundle from the latest release (x64 or ARM64), checks it against the release's
`SHA256SUMS`, and opens the setup wizard (`zorel-server setup`), which asks in your language (from `LANG`, or it
asks; `sh -s -- --lang pt-BR` forces it):

1. **How your team reaches it**: Tailscale (recommended: it installs itself, you open one link to sign in, and it finds
   the address; everyone who uses Zorel needs the Tailscale app), Cloudflare Tunnel (recommended when `cloudflared` is
   already here: no open port, the machine's IP stays hidden; paste Cloudflare's whole install command, or just its
   key, and the public hostname), a domain with HTTPS (Caddy on 80/443: shows the machine's IP), or your own
   proxy/tunnel pointing at `http://127.0.0.1:4317`.
2. **How it's installed**: Docker (recommended: the image below, data in the `zorel-data` volume and the agent CLIs,
   their sign-ins and project folders in `zorel-home`; Docker is installed with its official script when missing), or
   straight on the machine (a `zorel` system user, the program in `/opt/zorel`, the data in `/var/lib/zorel/data` and
   the agent CLIs' sign-ins in its home `/var/lib/zorel`, settings in `/etc/zorel/zorel.env`, the `zorel` systemd service).
3. A summary of what will be installed, and one confirmation. **Nothing on the machine changes before it.**
4. It starts Zorel and tries the agents' sandbox where the agents will run (see below).
5. If the server has no owner, choose how to create the account. In the terminal, enter a name, e-mail and password, and confirm the masked password. After creation, sign in at the address the installer prints. The invitation option prints the first owner's address and one-time code, with links for the app and browser. It works for one hour.
6. Optionally, sign the agents' AI in (Claude or Codex) from the terminal, or do it later in the app.

Run it again to **finish creating the owner** if the server still needs one, **update** (below), **go back to the previous version** (when an update left one), get **a new code**
(the first owner's while there's none, else one for the owner's new computer), or **uninstall** (the data stays unless
you say otherwise). Logs: `journalctl -u zorel` (or `docker logs zorel`).

### The `zorel` command

The setup also leaves a command on the server, on a machine with systemd running a published version (where the app's
**Update** button works). It comes with the update to the version after 0.8.6 on a server you already have.

| Command | What it does |
|---|---|
| `zorel status` | the version, the address, whether it answers, and how the last update went (no password) |
| `zorel update` | installs the latest version, as the button does, and says how it ended |
| `zorel pair [name]` | a one-time code for another computer or phone, or to set a new password: the owner's, or that person's |
| `zorel logs [-f]` | the last 100 lines the server wrote; `-f` keeps following |

The last three ask for your password through `sudo`. Ctrl+C during `zorel update` leaves the update going.

The releases publish `zorel-server-linux-x64.tar.gz`, `zorel-server-linux-arm64.tar.gz` and `SHA256SUMS`
(`apps/server/scripts/release-linux.ts`, CI job `server-bundle`). To try a bundle before a release:
`ZOREL_BUNDLE=/path/to/zorel-server-linux-<arch>.tar.gz sh server` (the script is `apps/site/server`).
`sh -s -- --plan` (or `--dry-run`) prints what it would download and run, and stops: nothing is fetched or changed. The whole
script is one function called on its last line, so a download cut short runs nothing.

## Run it by hand (Docker)

Each release publishes the image (amd64 and arm64) to `ghcr.io/gustavowlima/zorel`, tagged with its version and
`latest`:

```sh
docker pull ghcr.io/gustavowlima/zorel:latest
docker run -d --init --name zorel --restart unless-stopped -p 127.0.0.1:4317:4317 \
  --security-opt seccomp=unconfined --security-opt apparmor=unconfined --security-opt systempaths=unconfined \
  -v zorel-data:/data -v zorel-home:/home/bun \
  -e ZOREL_PUBLIC_URL=https://zorel.example.com \
  -e ZOREL_TRUSTED_PROXIES=172.17.0.1 \
  ghcr.io/gustavowlima/zorel:latest
docker exec zorel bun apps/server/src/entry.ts pair   # the first owner's code (valid 1 hour)
```

Or build it from the code: `docker build -t ghcr.io/gustavowlima/zorel:latest .` in a checkout, then the same
`docker run`.

In the Zorel app, **Add a server…**: the address, the code and your name make the first owner. Run `pair` again for a
new code if it expired.

## The agents' sandbox

Unless an agent never asks (full access), agents run in bubblewrap (with socat): they write only where they may and can't open Zorel's data
folder. The image and the installer bring both programs, but the machine must let them make namespaces:

- **Docker** refuses that by default; the three `--security-opt` above allow it. They loosen the container's own walls
  to put a wall around each agent inside it, so use this container for Zorel only. A container made before they were
  added keeps working without them, with the limits below: remove it and run the command above (the data is in the volume).
- **Without Docker**, install `bubblewrap` and `socat` (the installer does).
- **Ubuntu 23.10 and later** also refuse namespaces to every program with AppArmor, in Docker too. The installer adds a
  profile (`/etc/apparmor.d/zorel-agents`, removed when Zorel is) and leaves the system's restriction on: a direct
  install allows `/usr/bin/bwrap` alone (any user of the machine may then run it), Docker allows Zorel's container
  alone. By hand, for Docker: write the file below, run `apparmor_parser -r /etc/apparmor.d/zorel-agents` as root, and
  use `--security-opt apparmor=zorel-agents` instead of `apparmor=unconfined`.

  ```
  abi <abi/4.0>,
  include <tunables/global>

  profile zorel-agents flags=(unconfined) {
    userns,
  }
  ```

When the sandbox can't start, the log says so (`[bwrap] …`), Claude's commands are limited to reading, the agents that
need it are refused, and the vault is closed.

## The agents' browser

It reaches public sites only, never the server's own network. The one exception is a site Zorel itself is running as a preview:
the browsers of that chat, and of the tasks around it, can open it.

An agent starts its project's site without asking when an owner or admin asked for the work; for a member's, an admin approves it
first. That site runs as the server's user, outside the agents' sandbox and with the internet.

## The vault on a server

The saved logins are in `vault.json`, and the key that opens it is beside it. So the vault works only while every agent
is kept out of that folder, and closes by itself (Settings › Vault says why) when:

- an agent **never asks** (full access). Only an owner or admin can give it, on the agent's page or on an approval card;
- an agent may use **Codex** where Zorel can't fence it (any system but Linux);
- the sandbox can't start.

Closed means no agent signs in and no new password is saved. It does not protect what was saved before: an agent with
Full access could read it. Delete the logins before giving it.

## Reaching it

Zorel listens only on the machine's loopback (`127.0.0.1:4317`); it never changes the machine's network, firewall or
DNS. How your devices reach it is yours to choose. Every way below carries the app's one WebSocket (`/rpc`) and HTTPS;
the address you pick is `ZOREL_PUBLIC_URL`, and it must be HTTPS (plain HTTP works only on the machine itself).

| Way | What it exposes | Notes |
|---|---|---|
| Reverse proxy with HTTPS (Caddy, below) | The machine's IP, port 443 | Simplest with a domain; keep the machine patched |
| Tailscale (below) | No inbound port; a tailnet-only HTTPS name | Free plan: 6 users, non-commercial |
| WireGuard (your own) | One UDP port that answers no unauthenticated packet | Free and open; each device needs the WireGuard app. Point a domain name at the private address and get a certificate by DNS validation (Caddy with a DNS plugin), so it's still HTTPS |
| Headscale / NetBird | Like Tailscale, with coordination you host | The coordinator must be reachable from the internet |
| Cloudflare Tunnel | No inbound port, IP hidden, a public HTTPS name | Free with a domain on Cloudflare; TLS ends at Cloudflare, so it can read the traffic |

### HTTPS with Caddy

```caddyfile
zorel.example.com {
  reverse_proxy 127.0.0.1:4317
}
```

Caddy gets the certificate and passes WebSockets through. Set `ZOREL_TRUSTED_PROXIES` to the address Caddy connects
from (the Docker bridge, `172.17.0.1`, when Caddy runs on the host). With nginx, pass the WebSocket upgrade:

```nginx
location / {
  proxy_pass http://127.0.0.1:4317;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
}
```

### Tailscale (no public domain)

```sh
tailscale serve --bg 4317
```

Then `ZOREL_PUBLIC_URL=https://<machine>.<tailnet>.ts.net`. Only people in your tailnet reach it. Don't use
`tailscale funnel`: it makes the server public.

### Cloudflare Tunnel

```sh
cloudflared tunnel --url http://127.0.0.1:4317   # or a named tunnel with your hostname
```

Then `ZOREL_PUBLIC_URL=https://<your hostname>`. Consider a Cloudflare Access policy in front of it as a second gate.

## The team

Each desktop or phone app creates a P-256 key in the system keychain. The server keeps the public key and uses it to
verify the device's sign-in. A one-time code (`XXXX-XXXX-XXXX`) brings a device in, typed in the app's **Add a server…**
with the address:

- **Invite someone** (Settings › Team, admins): pick the role, send the code however you like. It works once, for a
  day; they type their name with it and their account is made. Only an owner invites owners.
- **Another computer of yours** (Settings › Team › Connect another computer): a code for 10 minutes, asked by this
  computer signing with its key (a session alone can't make one). Every new device shows in Settings › Team and in
  the activity log.
- **Lost your computers**: an admin makes you a new code (Settings › Team › New code); an owner's, only another owner.
  The owner can always get one on the server itself: `sudo -u zorel /opt/zorel/zorel-server pair` (Docker:
  `docker exec zorel bun apps/server/src/entry.ts pair`; add a person's name to make it for them).
- **Remove a device or a person**: Settings › Team. It's signed out at once and never signs in again; removing someone
  also revokes their phones and pauses their routines.

Admins change roles and remove people; the team always keeps one owner. A project's people: admins tick who belongs;
owners and admins see every project.

## In a browser (web access, spec 037)

Set `ZOREL_WEB_DIR` to the web build and people can use Zorel at the server's address in a browser, besides the app. Nothing
changes for the app and the phone: their device keys stay the way in.

Notifications in a browser go through the push service of the browser's maker (Apple, Google, Mozilla or Microsoft), so
the server needs to reach the internet for them. They arrive with Tailscale off; opening the chat needs it on. Each one is
encrypted for that browser and says only that something needs you, which chat, and how many things wait. Signing out or
revoking the browser ends them.

- **First owner**: `zorel-server pair` prints the owner's code. Open `https://<address>/join`, type the code, your name, an
  e-mail and a password (12 to 128 characters; common ones are refused). That makes the owner and the team.
- **Everyone else**: Settings › Team › Invite makes a code (it can be tied to one e-mail address). They open `/join`. There is no
  open registration: without a code nobody makes an account.
- **Sign in**: `/login`. A wrong password and an unknown e-mail look the same. After 5 wrong tries on an e-mail (or 20 from one
  address) sign-in is locked for a minute, then longer; a right password releases the e-mail. Failures and locks are in the
  activity log. Behind a proxy, set `ZOREL_TRUSTED_PROXIES` so the address counted is the real one.
- **Forgot the password / no e-mail yet** (also for people who joined from the app): an owner or admin makes them a code
  (Settings › Team › New code), they open `/reset` and type it with the new password (and an e-mail if they have none), and
  every session they had ends. The sign-in page then says which e-mail to use. An owner with nobody to ask runs `zorel pair`
  on the server: it prints a link to that page too. There is no e-mail sending: a mailer is a hook (`makeAuth({ mailer })`),
  not built.
- **Each browser is a device**: it shows in the person's devices (named from the browser, renamable), and revoking it, signing out,
  signing out everywhere, changing the password or removing the person ends its session at once. A session ends after 12 hours
  idle or 7 days.
- The cookie (`__Host-zorel_session` on https) is HttpOnly, Secure and SameSite=Strict; pages carry a CSP that allows only the
  server's own origin. Keep the server on HTTPS: the password crosses the network.

Trade-off against device keys: a password can be phished or reused elsewhere, and a reset code is as strong as the admin who
makes it; a device key never leaves its computer. Prefer the app for owners and admins; a second factor is planned (not built).

## From the desktop app

**Install it from the app**: **Settings › General › Servers › Install on another computer** opens a chat with Zorel's
Installer. Give it the computer's SSH address (`user@host`) and the HTTPS address you'll use; add the key it shows
to `~/.ssh/authorized_keys` there; compare the computer's key when asked. It then checks the machine, gets the code,
pulls the image (or builds it when it can't) and runs it on `127.0.0.1:4317` only, one command at a time, each shown for your OK, and ends with
the first owner's code. Linux with Docker and git; on a team server only admins can use it.

**Switch between them**: the place picker at the foot of the sidebar shows where you are; press it for this computer and
every server (with whether each answers now) or use ⌘1…⌘9 (Ctrl+1…9 on Windows and Linux). Each server keeps its own
device key; agents, files and the agents' browser stay on the server: the app only shows it. When the last thing open
was a team server, the app doesn't start its own local server until you switch to **This computer**. Opening the
server's address in a browser only says to use the app.

## Engines and connectors

- **Claude Code / Codex subscriptions**: Settings › Providers › Sign in. On a server the CLI can't open a browser:
  the screen shows its link (and a device code for Codex). Open it, then paste the code the page gives back.
- **API keys**: Settings › Providers, stored in the vault.
- **Connectors (OAuth)**: the service sends you back to `ZOREL_PUBLIC_URL/api/oauth/callback`; register that
  address where the service asks for a redirect URL.
- **GitHub**: each person connects theirs in Settings › Connectors with an access key (a fine-grained personal access
  token: Contents and Pull requests with write, for the repositories they choose). The agents use it as a connector, and
  on the server it also signs that person's own clones, pushes and pull requests in, over https. The key goes to
  github.com only; an agent's shell never gets it, so a `git push` or `git pull` an agent runs itself still needs a login
  of the server's own (`gh auth login` as the user Zorel runs as).

## Zorel's MCP server

Any AI that speaks MCP over HTTP (Claude Code, Codex, Cursor) can work with your artifacts. Settings › Integration makes a token
for it; the computer it runs on has to reach `ZOREL_PUBLIC_URL` (with Tailscale, be on the
tailnet). The address is `ZOREL_PUBLIC_URL/mcp`, with the token in `Authorization: Bearer …`. Files go to one-use addresses under
`/mcp/files/`: a reverse proxy in front must let a request of up to 50 MB through.

claude.ai and other AIs on the web call from their own servers, so they don't reach a Zorel on Tailscale. Give the MCP server a
public name and keep the rest private:

1. In Cloudflare, make a tunnel on this machine with the hostname `mcp.example.com`, pointing at `http://127.0.0.1:4317`.
2. Set `ZOREL_MCP_URL=https://mcp.example.com` and restart Zorel. Integration then shows this address.

At that name Zorel answers only `/mcp` and its file addresses; the app, the sign-in and the API answer 404. With
`ZOREL_MCP_URL` set, those answer only at the name of `ZOREL_PUBLIC_URL` or of an origin in `ZOREL_ALLOWED_ORIGINS`, and on the
machine itself (`localhost`, `127.0.0.1`): a visit by the machine's IP or by another name gets 404. So a proxy in front must
pass the `Host` header as it came (as above; one that replaces it with its own would open everything at that name). Without a valid token
`/mcp` gives nothing, and repeated wrong ones from an address are refused (a good one never is; behind a tunnel or proxy,
`ZOREL_TRUSTED_PROXIES` is what tells one visitor from another). TLS ends at Cloudflare, so it can read what the AI
reads and writes.

## Backup and restore

Everything is in the data folder. Stop the server and copy it whole:

```sh
docker stop zorel
docker run --rm -v zorel-data:/data -v "$PWD":/backup alpine tar czf /backup/zorel-data.tgz -C /data .
docker start zorel
```

Do the same with the `zorel-home` volume: it holds the agent CLIs' sign-ins and the project folders under `~`.

`vault.key` (in the data folder) unlocks `vault.json`, which holds the session secret, the server's identity key,
API keys and connector tokens. Without it, every device must pair again with a new code and keys must be set again. Keep backups as private as the server itself.

To restore, put the folder back in place (same `vault.key`) and start the server.

## Updating

Owners and admins see a notice in Zorel when a newer version is out (also in Settings › General), with **Update**. The
new version downloads while everyone works; then Zorel closes for about a minute and comes back by itself. Agents at work
pause and go on from where they stopped. If the new version doesn't start, the one before comes back with its database,
and the notice shows why. The update is written in the audit log. Nothing is updated without someone asking.
In the server's terminal, `zorel update` does the same.

Zorel itself can't change the program it runs from. It leaves an empty file, and a service of the machine
(`zorel-update`, as root) does the rest. That service installs only the latest release, signed with Zorel's key and newer
than the one in use, whoever asked. Its log is `journalctl -u zorel-update`.

The button needs systemd and Zorel's own image. Without them, or on a server installed before 0.8.4, the notice gives the
command to paste in the server's terminal: the same as the install, then **Update**. Running it once on an older server
turns the button on.

The new version is fetched while the current one still works. Then Zorel stops, and the program (or container), its
settings and a copy of the database are set aside; the new version starts and must answer. If it doesn't, the previous
one comes back as it was, by itself, and the installer shows what the new one said. The same happens at the next boot if
the machine loses power halfway. Zorel is down for those seconds
(up to three minutes when the new version hangs). It is not blue-green: two versions would write the same database.

Settings you added yourself stay: the other lines of `/etc/zorel/zorel.env`, and in Docker the `ZOREL_*` variables you gave
the container with `-e` (not other variables, mounts or ports). The values Zorel writes itself (the address,
`ZOREL_LISTEN`, `ZOREL_TRUSTED_PROXIES`, `LANG` and the program's paths) are written again.

The previous version stays aside until the next update (in Docker, its image too). To return to it later, run the
command and choose **Go back to the previous version**: the database goes back to that moment too, and a copy of the
current one is kept in `/var/backups/zorel/before-going-back`.

By hand, with Docker only:

Pull the new image and run it again on the same volume; database changes apply at start:

```sh
docker pull ghcr.io/gustavowlima/zorel:latest
docker rm -f zorel   # the data stays in the zorel-data and zorel-home volumes
# then the same docker run as above
```

## Bot de reuniões

O bot pode ser iniciado na Agenda com um link `https://meet.google.com/abc-defg-hij`. Um administrador ativa o bot em **Ajustes → Reuniões**. A preferência fica salva no servidor. **Verificar navegador** testa Chrome, Edge ou Chromium com sandbox. Se faltar um navegador compatível, o Zorel baixa o Chromium. No Linux, as bibliotecas do navegador e o suporte ao sandbox dependem da distribuição.

No Linux, **Autenticar Zorel Notes** abre Chrome ou Chromium com interface gráfica em uma tela virtual privada. A imagem aparece no modal da Agenda, onde o proprietário digita o login e conclui o segundo fator. A imagem Docker inclui `Xvfb`, `xdotool` e `ffmpeg`; fora do contêiner, o instalador e cada atualização instalam os que faltarem. Sem Chrome nem Chromium na máquina, o Zorel baixa um Chromium na primeira vez. No Ubuntu 23.10 ou mais novo, o AppArmor impede esse Chromium de abrir com isolamento: instale o Google Chrome. O perfil é temporário e o Zorel guarda a sessão no cofre após **Salvar sessão**. A transmissão usa captura contínua pelo FFmpeg e o WebSocket autenticado do Zorel.

A primeira chamada prepara o Parakeet TDT 0.6B v3 (NVIDIA, quantizado pelo projeto sherpa-onnx, CC BY 4.0). O servidor verifica os SHA-256 dos arquivos baixados e reutiliza a cópia no diretório de dados. O pacote do servidor inclui o módulo nativo de voz.

O proprietário pode abrir **Ajustes → Reuniões → Autenticar Zorel Notes**, entrar no Google com a conta dedicada e escolher **Salvar sessão**. O navegador de login é separado dos navegadores dos agentes. No Desktop local, ele roda no próprio computador e os cookies ficam no cofre do sistema. No modo servidor, ele roda na máquina do Zorel e o acesso remoto exige HTTPS.

O bot entra como convidado quando não existe uma sessão Google dedicada. Em um servidor que usa o cofre em arquivo, um administrador pode importar os cookies de uma conta **dedicada ao bot**, já autenticada separadamente. Pare o servidor e forneça no stdin um objeto de estado de navegador com a lista `cookies` no formato Playwright. O comando armazena somente os cookies Google válidos no cofre. Reinicie o servidor depois da operação.

```bash
bun apps/server/src/meetings/account-cli.ts /caminho/dos/dados import < /caminho/do/estado-do-bot.json
bun apps/server/src/meetings/account-cli.ts /caminho/dos/dados clear
```

A captura começa depois que o bot entra no Meet. Para encerrar, use **Sair** nos detalhes da reunião. O áudio é processado em memória e só o texto é persistido. A Agenda mostra o estado da chamada, a transcrição e os pontos explicitamente anunciados que puderam ser identificados.

Em **Ajustes › Reuniões › Modelos** (só administradores) você escolhe como transcrever:

- **Parakeet v3** (~670 MB, padrão): melhor precisão, 25 idiomas, incluindo português. Roda no servidor.
- **Whisper Base** (~160 MB): menor e mais rápido, multilíngue, menos preciso. Roda no servidor.
- **OpenRouter (nuvem)**: sem download, mas **o áudio da reunião é enviado ao OpenRouter**. Usa a mesma chave de Ajustes › Provedores (a tela abre um diálogo para colá-la) e um modelo que você escolhe entre os que aceitam áudio; o recomendado é só sugerido, nunca escolhido por você. Sem a chave e o modelo, nada é enviado.

Os modelos locais são baixados com verificação de checksum, mostram o progresso e podem ser excluídos (o servidor baixa de novo se for preciso). O **modelo de resumo** escreve as notas e os pontos (decisões, ações, perguntas, riscos) quando a reunião termina — a transcrição é enviada a esse modelo, e cada ponto precisa citar uma fala real, senão é descartado — e é com ele que a "Revisar com IA" começa. A chave "Escrever as notas ao fim da reunião" desliga isso; então o botão "Gerar notas" da reunião faz o mesmo sob demanda. "Automático" deixa o Zorel escolher o primeiro disponível (Claude Sonnet, depois Codex).

Os mesmos modelos locais servem ao **ditado** na caixa de mensagem: o microfone grava, o servidor transcreve e o texto volta para revisão antes do envio. O áudio não é guardado nem enviado a terceiros. Se nenhum modelo foi baixado, o microfone oferece o download a um administrador. O navegador só libera o microfone em HTTPS (ou em `localhost`).
