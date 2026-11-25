// What a chat keeps running in the background (parity 6.30; the web app's src/features/processes.tsx ChatProcesses): its
// servers, shells and agent sessions, each with its CPU and memory and a Stop. A turn is the chat's reply itself and a
// connection belongs to no chat, so neither is counted here. The screen words the rows; this only picks and adds them.
use zorel_wire::types::ProcessList;

/// What a row's Stop does: a server by its pid, a shell by its chat and id, an agent session by its key.
#[derive(Clone, Debug, PartialEq)]
pub enum Stop {
    Server { pid: f64 },
    Terminal { chat: String, id: String },
    Session { key: String },
}

/// What a row is, with the facts its name is worded from.
#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// A server the agents started: its command and the ports it listens on.
    Server { command: String, ports: Vec<u16> },
    /// A shell in the chat's terminal: its label (when it has one), its number, and whether a command runs in it.
    Terminal { label: Option<String>, n: u32, busy: bool },
    /// An agent's session in the chat: the agent, when it is still known, and the harness it runs in.
    Session { agent: Option<String>, provider: String },
}

#[derive(Clone, Debug, PartialEq)]
pub struct ChatProcess {
    pub kind: Kind,
    pub cpu: f64,
    pub memory: f64,
    /// Runs inside another process (a server in a shell): listed, but left out of the totals.
    pub nested: bool,
    pub stop: Stop,
}

/// What a chat keeps running: its rows, and the CPU and memory of them with the nested ones left out.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct ChatProcesses {
    pub rows: Vec<ChatProcess>,
    pub cpu: f64,
    pub memory: f64,
}

/// The background processes of `chat`, read from the engine's list (servers the chat's agents started, its terminal's
/// shells, and its agent sessions).
pub fn of_chat(list: &ProcessList, chat: &str) -> ChatProcesses {
    let servers = list
        .servers
        .iter()
        .filter(|s| s.chat_ids.iter().any(|c| c == chat))
        .map(|s| ChatProcess {
            kind: Kind::Server {
                command: s.command.clone(),
                ports: s.ports.iter().map(|port| *port as u16).collect(),
            },
            cpu: s.cpu,
            memory: s.memory,
            nested: s.nested,
            stop: Stop::Server { pid: s.pid },
        });
    let terminals = list
        .terminals
        .iter()
        .filter(|t| t.chat_id == chat)
        .map(|t| ChatProcess {
            kind: Kind::Terminal {
                label: t.label.clone(),
                n: t.n as u32,
                busy: t.busy,
            },
            cpu: t.cpu,
            memory: t.memory,
            nested: false,
            stop: Stop::Terminal {
                chat: t.chat_id.clone(),
                id: t.id.clone(),
            },
        });
    let sessions = list.sessions.iter().filter(|s| s.chat_id == chat).map(|s| ChatProcess {
        kind: Kind::Session {
            agent: s.agent_id.clone(),
            provider: s.provider.clone(),
        },
        cpu: s.cpu,
        memory: s.memory,
        nested: false,
        stop: Stop::Session { key: s.key.clone() },
    });
    let rows: Vec<ChatProcess> = servers.chain(terminals).chain(sessions).collect();
    let (cpu, memory) = rows
        .iter()
        .filter(|row| !row.nested)
        .fold((0.0, 0.0), |(cpu, memory), row| (cpu + row.cpu, memory + row.memory));
    ChatProcesses { rows, cpu, memory }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use zorel_wire::types::ProcessList;

    use super::{Kind, Stop, of_chat};

    fn list() -> ProcessList {
        serde_json::from_value(json!({
            "connections": [{ "cpu": 9.0, "id": "c1", "local": true, "memory": 9.0, "name": "Files" }],
            "servers": [
                { "chatIds": ["chat-1"], "command": "vite", "cpu": 4.0, "folder": "/p", "memory": 100.0, "nested": false,
                  "pid": 40.0, "ports": [5173.0], "projectId": null },
                { "chatIds": ["chat-1"], "command": "node watch", "cpu": 1.0, "folder": "/p", "memory": 20.0, "nested": true,
                  "pid": 41.0, "ports": [], "projectId": null },
                { "chatIds": ["chat-2"], "command": "other", "cpu": 50.0, "folder": "/q", "memory": 500.0, "nested": false,
                  "pid": 42.0, "ports": [3000.0], "projectId": null }
            ],
            "sessions": [
                { "agentId": "a1", "chatId": "chat-1", "cpu": 2.0, "key": "s-1", "memory": 30.0, "provider": "claude-cli", "usedAt": 0.0 },
                { "agentId": null, "chatId": "chat-2", "cpu": 7.0, "key": "s-2", "memory": 70.0, "provider": "codex", "usedAt": 0.0 }
            ],
            "terminals": [
                { "busy": true, "chatId": "chat-1", "cpu": 3.0, "id": "t-1", "label": null, "memory": 10.0, "n": 1.0 },
                { "busy": false, "chatId": "chat-2", "cpu": 0.0, "id": "t-2", "label": "api", "memory": 5.0, "n": 2.0 }
            ],
            "usage": { "cores": 8.0, "cpu": 10.0, "memory": 1000.0, "parts": [], "totalMemory": 16000.0 }
        }))
        .expect("a process list")
    }

    #[test]
    fn a_chat_keeps_its_own_servers_shells_and_sessions_and_its_totals_leave_nested_ones_out() {
        let mine = of_chat(&list(), "chat-1");
        assert_eq!(
            mine.rows.len(),
            4,
            "two servers, a shell and a session of this chat, and no other chat's"
        );
        assert_eq!(
            mine.rows[0].kind,
            Kind::Server {
                command: "vite".into(),
                ports: vec![5173]
            }
        );
        assert_eq!(mine.rows[0].stop, Stop::Server { pid: 40.0 });
        assert!(mine.rows[1].nested, "a server in a shell is listed, marked nested");
        assert_eq!(
            mine.rows[2].kind,
            Kind::Terminal {
                label: None,
                n: 1,
                busy: true
            }
        );
        assert_eq!(mine.rows[3].stop, Stop::Session { key: "s-1".into() });
        // Totals: the server, the shell and the session; the nested server is listed but not added.
        assert_eq!(mine.cpu, 4.0 + 3.0 + 2.0);
        assert_eq!(mine.memory, 100.0 + 10.0 + 30.0);
    }

    #[test]
    fn a_chat_with_nothing_running_has_no_rows_and_connections_never_count() {
        let empty = of_chat(&list(), "chat-9");
        assert!(empty.rows.is_empty());
        assert_eq!((empty.cpu, empty.memory), (0.0, 0.0), "a connection belongs to no chat");
    }
}
