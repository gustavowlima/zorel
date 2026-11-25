#!/bin/bash
# usage: set.sh geral|celular|provedores|conectores|habilidades|processos|armazenamento|auditoria OUT.png — a Settings
# section (open Settings first with go.sh settings).
. "$(dirname "$0")/env.sh"
case $1 in geral) Y=88;; celular) Y=126;; provedores) Y=164;; conectores) Y=202;; habilidades) Y=240;; processos) Y=278;; armazenamento) Y=316;; auditoria) Y=354;; esac
"$(dirname "$0")/shot.sh" /dev/null >/dev/null 2>&1
W=$(agent-desktop list-windows --app zorel-native 2>&1 | grep -o '"id":"w-[0-9]*"' | head -1 | cut -d'"' -f4)
for i in 1 2 3; do agent-desktop mouse-click --headed --xy=$((ZV_X+380)),$((ZV_Y+Y)) >/dev/null 2>&1; sleep 2; done
agent-desktop screenshot --window-id "$W" "$2" 2>&1 | grep -o '"ok":[a-z]*'
