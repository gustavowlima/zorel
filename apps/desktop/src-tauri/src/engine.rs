// The page's way to the engine (spec 036 D9). Every function returns JSON the page decodes with the contract's types.
use std::{
    collections::HashMap,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

use crate::engine_process::{Launch, Process};
use serde_json::{Value, json};
use tauri::{State, ipc::Channel};
use zorel_wire::{
    http::{Credential, Http},
    rpc::Rpc,
};

/// The RPC tags of packages/contracts/src/events.ts (`ZorelRpc`); a test checks this list against that file, because
/// `Rpc` takes a tag that lives as long as the program.
const TAGS: [&str; 11] = [
    "send",
    "steer",
    "interrupt",
    "retry",
    "decide",
    "subscribeChat",
    "subscribeStatus",
    "notices",
    "changes",
    "approvals",
    "expiredApprovals",
];

fn known_tag(tag: &str) -> Result<&'static str, String> {
    TAGS.iter()
        .copied()
        .find(|t| *t == tag)
        .ok_or_else(|| format!("unknown rpc tag: {tag}"))
}

pub struct Engine {
    link: Result<(String, Http, Rpc), String>,
    /// The server this shell started (None for an engine attached by env, which is never stopped from here).
    process: Mutex<Option<Process>>,
    /// The streams the page has open, by the id `engine_stream` gave it: `engine_stop` ends one.
    streams: Mutex<HashMap<u64, tokio::task::JoinHandle<()>>>,
    next: AtomicU64,
}

impl Engine {
    /// The engine: one already running when ZOREL_ENGINE_URL (like http://127.0.0.1:4319) and ZOREL_ENGINE_TOKEN are
    /// set (development), else the one this shell starts (the packaged server, or the checkout's under bun) and waits for.
    pub fn start() -> Self {
        let (link, process) = match (std::env::var("ZOREL_ENGINE_URL"), std::env::var("ZOREL_ENGINE_TOKEN")) {
            (Ok(url), Ok(token)) => (Ok(Self::link(url.trim_end_matches('/').to_string(), token)), None),
            _ => match Launch::packaged().or_else(Launch::dev) {
                None => (
                    Err("no engine: set ZOREL_ENGINE_URL and ZOREL_ENGINE_TOKEN".to_string()),
                    None,
                ),
                Some(launch) => {
                    // The network runtime outlives this call, so the child it spawns keeps running.
                    let started = tauri::async_runtime::block_on(zorel_wire::runtime::spawn(Process::start(launch)));
                    match started
                        .map_err(|e| e.to_string())
                        .and_then(|r| r.map_err(|e| e.to_string()))
                    {
                        Ok(p) => (Ok(Self::link(p.url.clone(), p.secret.clone())), Some(p)),
                        Err(e) => {
                            eprintln!("engine: {e}");
                            (Err(e), None)
                        }
                    }
                }
            },
        };
        Self {
            link,
            process: Mutex::new(process),
            streams: Mutex::new(HashMap::new()),
            next: AtomicU64::new(1),
        }
    }

    fn link(url: String, secret: String) -> (String, Http, Rpc) {
        let http = Http::new(&url, Credential::secret(secret.clone()));
        let rpc = Rpc::connect(&url, Credential::secret(secret));
        (url, http, rpc)
    }

    fn get(&self) -> Result<&(String, Http, Rpc), String> {
        self.link.as_ref().map_err(Clone::clone)
    }

    pub(crate) fn http(&self) -> Result<Http, String> {
        Ok(self.get()?.1.clone())
    }

    pub(crate) fn base(&self) -> Result<String, String> {
        Ok(self.get()?.0.clone())
    }

    /// Quit: stops the server this shell started, with its agents (SIGTERM to its process group).
    pub fn stop(&self) {
        if let Some(process) = self.process.lock().ok().and_then(|mut p| p.take()) {
            process.stop();
        }
    }
}

/// Whether there is an engine (never its address or secret: `engine_base` is the one way out for the address).
#[tauri::command]
pub fn engine_status(engine: State<'_, Engine>) -> Value {
    json!({ "connected": engine.link.is_ok() })
}

/// One HTTP request to the engine: `method` is GET, POST, PATCH, PUT or DELETE; `path` starts with /api.
#[tauri::command]
pub async fn engine_request(
    engine: State<'_, Engine>,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<Value, String> {
    let (_, http, _) = engine.get()?;
    let http = http.clone();
    let body = body.unwrap_or(Value::Null);
    zorel_wire::runtime::spawn(async move {
        let sent = match method.as_str() {
            "GET" => http.get::<Value>(&path).await,
            "POST" => http.post::<_, Value>(&path, &body).await,
            "PATCH" => http.patch::<_, Value>(&path, &body).await,
            "PUT" => http.put::<_, Value>(&path, &body).await,
            "DELETE" => http.delete(&path).await.map(|()| Value::Null),
            other => return Err(format!("unsupported method: {other}")),
        };
        sent.map_err(|e| e.body_json().map_or_else(|| e.to_string(), |b| b.to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// An RPC request with one answer.
#[tauri::command]
pub async fn engine_rpc(engine: State<'_, Engine>, tag: String, payload: Option<Value>) -> Result<Value, String> {
    let (_, _, rpc) = engine.get()?;
    rpc.call::<Value>(known_tag(&tag)?, payload)
        .await
        .map_err(|e| e.to_string())
}

/// An RPC stream: each item goes to the page's channel until `engine_stop` (or the page's channel closes). Returns the
/// id to stop it with.
#[tauri::command]
pub fn engine_stream(
    engine: State<'_, Engine>,
    tag: String,
    payload: Option<Value>,
    on_item: Channel<Value>,
) -> Result<u64, String> {
    let (_, _, rpc) = engine.get()?;
    let mut items = rpc.stream::<Value>(known_tag(&tag)?, payload);
    let task = zorel_wire::runtime::spawn(async move {
        while let Some(item) = items.recv().await {
            if on_item.send(item).is_err() {
                break;
            }
        }
    });
    let id = engine.next.fetch_add(1, Ordering::Relaxed);
    engine.streams.lock().map_err(|e| e.to_string())?.insert(id, task);
    Ok(id)
}

/// Ends a stream the page opened: the task stops and, with its receiver, the engine is told to stop sending.
#[tauri::command]
pub fn engine_stop(engine: State<'_, Engine>, id: u64) {
    if let Some(task) = engine.streams.lock().ok().and_then(|mut streams| streams.remove(&id)) {
        task.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::TAGS;

    #[test]
    fn the_tags_are_the_contracts_rpc_group() {
        let events = include_str!("../../../../packages/contracts/src/events.ts");
        let declared: Vec<&str> = events
            .split("Rpc.make(\"")
            .skip(1)
            .filter_map(|rest| rest.split('"').next())
            .collect();
        assert_eq!(declared, TAGS, "update TAGS when ZorelRpc changes");
    }
}
