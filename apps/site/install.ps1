# Installs or updates the Zorel app on Windows (x64), in PowerShell:
#   irm https://zorel.dev/install.ps1 | iex
# The installer is the NSIS Setup.exe of the release, run silently for this user (no administrator). Its download is
# checked against the .sha256 the release lists, and nothing is installed when they differ. Run it again to update.
# For the team's server (Linux): curl -fsSL https://zorel.dev/server | sh
# $env:ZOREL_PLAN = '1' says what it would do and stops: nothing is fetched or changed. $env:ZOREL_LOCAL_DIR: a folder with
# the release's files, to try a build; $env:ZOREL_DRY_RUN = '1': download and check, then stop before installing.
# Everything is inside a function, called on the last line: a download cut short runs nothing.

function Install-Zorel {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $latest = 'https://github.com/gustavowlima/zorel/releases/latest/download'
  $name = 'Zorel-win-x64-Setup.exe'
  $pt = (Get-UICulture).Name -like 'pt*'
  function Say($p, $e) { if ($pt) { Write-Host $p } else { Write-Host $e } }
  function Stop-With($p, $e) { Say "x $p" "x $e"; throw 'zorel-install-stopped' }

  if ($env:ZOREL_PLAN) {
    Say 'Isto só mostra o plano; nada é baixado nem alterado.' 'This only shows the plan; nothing is downloaded or changed.'
    Say "1. Baixar $latest/$name e o $name.sha256 dele; se não baterem, nada é instalado" "1. Download $latest/$name and its $name.sha256; if they don't match, nothing is installed"
    Say '2. Rodar o instalador em silêncio, só para o seu usuário' '2. Run the installer silently, for your user only'
    return
  }
  if (-not [Environment]::Is64BitOperatingSystem) { Stop-With 'O Zorel para Windows só existe para 64 bits.' 'Zorel for Windows is 64-bit only.' }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("zorel-install-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    foreach ($file in @($name, "$name.sha256")) {
      $to = Join-Path $tmp $file
      if ($env:ZOREL_LOCAL_DIR) { Copy-Item (Join-Path $env:ZOREL_LOCAL_DIR $file) $to }
      else {
        if ($file -eq $name) { Say "Baixando $name…" "Downloading $name…" }
        try { Invoke-WebRequest -UseBasicParsing -Uri "$latest/$file" -OutFile $to } catch { Stop-With "Não consegui baixar $file. Nada foi instalado." "Couldn't download $file. Nothing was installed." }
      }
    }
    $want = ((Get-Content (Join-Path $tmp "$name.sha256") -TotalCount 1) -split '\s+')[0].ToLower()
    $got = (Get-FileHash -Algorithm SHA256 (Join-Path $tmp $name)).Hash.ToLower()
    if ($want.Length -ne 64 -or $got -ne $want) { Stop-With 'O download veio diferente do publicado. Nada foi instalado.' "The download doesn't match the release. Nothing was installed." }
    Say '✓ Download conferido' '✓ Download checked'
    if ($env:ZOREL_DRY_RUN) { Say "ZOREL_DRY_RUN: $name confere; nada foi instalado." "ZOREL_DRY_RUN: $name checks out; nothing was installed."; return }

    Say 'Instalando…' 'Installing…'
    $run = Start-Process -FilePath (Join-Path $tmp $name) -ArgumentList '/S' -Wait -PassThru
    if ($run.ExitCode -ne 0) { Stop-With "O instalador terminou com o código $($run.ExitCode)." "The installer ended with code $($run.ExitCode)." }
    Say '✓ Zorel instalado. Abra pelo menu Iniciar.' '✓ Zorel is installed. Open it from the Start menu.'
    Say '  Para atualizar depois, rode este comando de novo (ou use a atualização dentro do app).' "  To update later, run this command again (or use the app's update)."
  } finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}

try { Install-Zorel } catch { if ($_.Exception.Message -ne 'zorel-install-stopped') { Write-Host "x $($_.Exception.Message)" }; if ($MyInvocation.InvocationName -ne '.') { $global:LASTEXITCODE = 1 } }
