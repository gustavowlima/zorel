#!/bin/bash
# usage: go.sh home|pend|agents|routines|memory|settings OUT.png — opens that sidebar place and captures the window.
# The window is restored first (Stage Manager shrinks an unfocused one) and the navigation click is repeated: the first click of a placed window only focuses it.
. "$(dirname "$0")/env.sh"
case $1 in home) Y=106;; pend) Y=144;; agents) Y=182;; routines) Y=220;; memory) Y=258;; settings) Y=774;; esac
X=76; [ "$1" = settings ] && X=240
"$(dirname "$0")/shot.sh" /dev/null >/dev/null 2>&1
W=$(agent-desktop list-windows --app zorel-native 2>&1 | grep -o '"id":"w-[0-9]*"' | head -1 | cut -d'"' -f4)
agent-desktop mouse-click --headed --xy=$((ZV_X+620)),$((ZV_Y+380)) >/dev/null 2>&1; sleep 1
for i in 1 2 3; do agent-desktop mouse-click --headed --xy=$((ZV_X+X)),$((ZV_Y+Y)) >/dev/null 2>&1; sleep 2; done
agent-desktop screenshot --window-id "$W" "$2" 2>&1 | grep -o '"ok":[a-z]*'
