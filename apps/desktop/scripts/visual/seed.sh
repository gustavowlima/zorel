#!/bin/bash
# usage: seed.sh [PORT] — a fresh throwaway engine with a few agents and a project (no AI call is ever made), and the
# debug app on it, with an empty profile that skips the first run. Needs `cargo build -p zorel-native` first.
# NEVER type into the app's message box here: the engine still finds the signed-in Claude/Codex CLIs of this computer.
. "$(dirname "$0")/env.sh"
PORT=${1:-4330}
# Stop only this port's throwaway pair: the engine listening on PORT and the debug app pointed at it. Never by name
# alone ("apps/server/src/main.ts" or "zorel-native" also match the person's own running Zorel).
kill $(lsof -nP -tiTCP:"$PORT" -sTCP:LISTEN) $(pgrep -f "zorel-native --engine http://127.0.0.1:$PORT") 2>/dev/null; sleep 2
STAMP=$(date +%s); H=$ZV_DIR/home-$STAMP; C=$ZV_DIR/cfg-$STAMP; mkdir -p "$H" "$C"
printf '{"firstRunSkipped": true, "personName": "QA", "firstAgentPending": false, "openingSeen": true}' > "$C/native-prefs.json"
cd "$ZV_REPO"
(printf '%s\n' "$ZV_TOKEN" | PORT=$PORT ZOREL_SESSION_STDIN=1 ZOREL_HOME=$H nohup bun apps/server/src/main.ts > "$ZV_DIR/server-$PORT.log" 2>&1 &)
for i in $(seq 1 60); do curl -s -H "x-zorel-token: $ZV_TOKEN" http://127.0.0.1:$PORT/api/agents | grep -q Zorel && break; sleep 1; done; sleep 2
post(){ curl -s -X POST -H "x-zorel-token: $ZV_TOKEN" -H 'content-type: application/json' -d "$2" http://127.0.0.1:$PORT$1 > /dev/null; }
agent(){ post /api/agents "{\"projectId\":null,\"name\":\"$1\",\"title\":\"$2\",\"description\":\"\",\"instructions\":\"$3\",\"model\":\"claude-cli/sonnet\",\"accountId\":null,\"effort\":null,\"access\":\"workspace\",\"color\":\"$4\"}"; }
agent Duda "Cuida dos seus clientes" "Responde clientes." aqua
agent "Tester QA" "Testa o checkout" "Roda os testes." rose
agent Probe "Atualiza o FAQ" "Mantem o FAQ." lime
post /api/projects '{"name":"QA projeto","brief":"","path":null}'
(ZOREL_CONFIG_DIR=$C nohup target/debug/zorel-native --engine http://127.0.0.1:$PORT --token "$ZV_TOKEN" > "$ZV_DIR/app-$PORT.log" 2>&1 &)
sleep 9; echo "seeded on $PORT (profile $C)"
