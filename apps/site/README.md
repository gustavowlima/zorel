# zorel.dev

A single static page, no build step: `index.html` (CSS and JS inline; fonts from Google Fonts). Open it in a browser
to preview. The install section links to the latest GitHub release page, where the release job uploads the
desktop bundles (dmg, NSIS exe, deb, AppImage; nothing to keep in sync here).

The install commands are files of this folder, served as they are: `install` (macOS and Linux app: `curl -fsSL https://zorel.dev/install | sh`),
`install.ps1` (Windows app: `irm https://zorel.dev/install.ps1 | iex`) and `server` (the team's Linux server). The first two fetch
`Zorel-mac-arm64.dmg`, `Zorel-win-x64-Setup.exe`, `Zorel-linux-x64.deb` or `.AppImage` and their `.sha256` from the latest release
(the release job names them so; `sh install --plan` shows what one would do). Try a build first with `ZOREL_LOCAL_DIR`.

Publishing: Cloudflare serves the folder as static files on `zorel.dev` and `www.zorel.dev` (`wrangler.jsonc`;
`_headers` adds the security headers; `.assetsignore` keeps this README and the config off the site):

```bash
cd apps/site && bunx wrangler@4.151.3 login    # once, as the Cloudflare account owner
cd apps/site && bunx wrangler@4.151.3 deploy
```

The releases must be public (a public repository) for the download links to work for anyone else.
