#!/bin/bash
# usage: shot.sh OUT.png — puts the app's window at ZV_X,ZV_Y (1200x800) and captures only that window.
# Stage Manager shrinks a window that lost focus to a thumbnail; a click on the thumbnail brings it back.
. "$(dirname "$0")/env.sh"
W=$(agent-desktop list-windows --app zorel-native 2>&1 | grep -o '"id":"w-[0-9]*"' | head -1 | cut -d'"' -f4)
read X Y WD HT <<< "$(agent-desktop list-windows --app zorel-native 2>&1 | python3 -c "import sys,json;d=json.load(sys.stdin)['data'][0]['bounds'];print(int(d['x']),int(d['y']),int(d['width']),int(d['height']))")"
if [ "$WD" -lt 600 ]; then agent-desktop mouse-click --headed --xy=$((X+WD/2)),$((Y+HT/2)) >/dev/null 2>&1; sleep 2; fi
agent-desktop move-window --window-id "$W" --x=$ZV_X --y=$ZV_Y >/dev/null 2>&1
agent-desktop resize-window --window-id "$W" --width 1200 --height 800 >/dev/null 2>&1
sleep 2
agent-desktop screenshot --window-id "$W" "$1" 2>&1 | grep -o '"ok":[a-z]*'
