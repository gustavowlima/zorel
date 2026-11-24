#!/bin/bash
# usage: agent.sh work|profile|tools|memory|activity OUT.png — opens the first global agent's page (Duda in the seed) on that tab and captures.
. "$(dirname "$0")/env.sh"
case $1 in work) X=630;; profile) X=723;; tools) X=853;; memory) X=1035;; activity) X=1180;; esac
"$(dirname "$0")/go.sh" agents /dev/null >/dev/null
W=$(agent-desktop list-windows --app zorel-native 2>&1 | grep -o '"id":"w-[0-9]*"' | head -1 | cut -d'"' -f4)
for i in 1 2; do agent-desktop mouse-click --headed --xy=$((ZV_X+449)),$((ZV_Y+529)) >/dev/null 2>&1; sleep 2; done
for i in 1 2; do agent-desktop mouse-click --headed --xy=$((ZV_X+X-55)),$((ZV_Y+27)) >/dev/null 2>&1; sleep 2; done
agent-desktop screenshot --window-id "$W" "$2" 2>&1 | grep -o '"ok":[a-z]*'
