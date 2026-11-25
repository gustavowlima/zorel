// An agent as a file (parity 7.3 and 7.4; the web app's src/features/agent.tsx exportAgent and importedAgent): the profile
// without the account, which belongs to this computer, as JSON of kind "zorel.agent". The engine checks every field when
// it creates the agent, so the import keeps what the file holds that the web keeps, with the web's defaults for the rest.
use serde_json::{Value, json};

/// The kind a file carries. The web's older files say "zero.agent" and import as well.
pub const KIND: &str = "zorel.agent";
const LEGACY_KIND: &str = "zero.agent";

/// Why a file is not an agent.
#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    /// Valid JSON that isn't an agent file: "That file isn't an agent exported from Zorel."
    NotAnAgent,
    /// Not JSON at all: "Couldn't import that file."
    Unreadable,
}

/// The file for an agent, from the engine's JSON for it: the fields the web writes, in its order.
pub fn export(agent: &Value) -> Value {
    let failover: Vec<Value> = agent["failover"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|target| target["model"].as_str())
        .map(|model| json!({ "model": model, "accountId": null }))
        .collect();
    json!({
        "kind": KIND,
        "version": 1,
        "name": agent["name"],
        "title": agent["title"],
        "description": agent["description"],
        "instructions": agent["instructions"],
        "model": agent["model"],
        "effort": agent["effort"],
        "failover": failover,
        "access": agent["access"],
        "memory": agent["memory"],
        "knowledge": agent["knowledge"],
    })
}

/// The create payload for a file's text, in the project the import started from (None: every project). Text fields the
/// file lacks are empty; a choice it doesn't hold takes the web's default.
pub fn import(text: &str, project_id: Option<&str>) -> Result<Value, Refusal> {
    let file: Value = serde_json::from_str(text).map_err(|_| Refusal::Unreadable)?;
    if !matches!(file["kind"].as_str(), Some(KIND | LEGACY_KIND)) {
        return Err(Refusal::NotAnAgent);
    }
    let text_of = |key: &str| file[key].as_str().unwrap_or_default().to_string();
    let failover: Vec<Value> = file["failover"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|target| target["model"].as_str())
        .map(|model| json!({ "model": model, "accountId": null }))
        .collect();
    Ok(json!({
        "projectId": project_id,
        "name": text_of("name"),
        "title": text_of("title"),
        "description": text_of("description"),
        "instructions": text_of("instructions"),
        "model": text_of("model"),
        "effort": choice(&file, "effort", &["low", "medium", "high", "max"], Value::Null),
        "failover": failover,
        "access": choice(&file, "access", &["ask", "workspace", "full"], json!("workspace")),
        "memory": choice(&file, "memory", &["auto", "ask", "read"], json!("ask")),
        "knowledge": choice(&file, "knowledge", &["read", "none"], json!("read")),
    }))
}

/// The file's value for `key` when it is one of `options`, else the default.
fn choice(file: &Value, key: &str, options: &[&str], default: Value) -> Value {
    file[key]
        .as_str()
        .filter(|value| options.contains(value))
        .map_or(default, |value| json!(value))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{Refusal, export, import};

    fn agent() -> serde_json::Value {
        json!({
            "id": "a1", "name": "Mira", "title": "Editor", "description": "Writes", "instructions": "Be brief.",
            "model": "claude-cli/sonnet", "effort": "high", "access": "full", "memory": "read", "knowledge": "none",
            "accountId": "this-computer", "archivedAt": null,
            "failover": [{ "model": "codex/gpt", "accountId": "acc-1" }]
        })
    }

    #[test]
    fn an_export_carries_the_profile_and_no_account() {
        let file = export(&agent());
        assert_eq!(file["kind"], "zorel.agent");
        assert_eq!(file["version"], 1);
        assert_eq!(file["name"], "Mira");
        assert_eq!(file["effort"], "high");
        assert_eq!(file["failover"], json!([{ "model": "codex/gpt", "accountId": null }]));
        assert!(
            file.get("accountId").is_none(),
            "the account belongs to this computer: not in the file"
        );
        assert!(file.get("id").is_none());
    }

    #[test]
    fn an_exported_file_imports_as_a_create_payload_in_its_project() {
        let text = export(&agent()).to_string();
        let payload = import(&text, Some("p1")).expect("an agent file");
        assert_eq!(payload["projectId"], "p1");
        assert_eq!(payload["name"], "Mira");
        assert_eq!(payload["access"], "full");
        assert_eq!(payload["memory"], "read");
        assert_eq!(
            payload["failover"],
            json!([{ "model": "codex/gpt", "accountId": null }])
        );
        assert_eq!(import(&text, None).expect("an agent file")["projectId"], json!(null));
    }

    #[test]
    fn the_older_kind_imports_and_other_kinds_are_not_agents() {
        let legacy = json!({ "kind": "zero.agent", "name": "Old" }).to_string();
        assert_eq!(import(&legacy, None).expect("the older kind")["name"], "Old");
        assert_eq!(
            import(&json!({ "kind": "zorel.workspace" }).to_string(), None),
            Err(Refusal::NotAnAgent)
        );
        assert_eq!(import("[1, 2]", None), Err(Refusal::NotAnAgent));
        assert_eq!(import("{not json", None), Err(Refusal::Unreadable));
    }

    #[test]
    fn a_choice_the_file_does_not_hold_takes_the_web_default() {
        let payload = import(
            &json!({ "kind": "zorel.agent", "access": "root", "effort": "ultra" }).to_string(),
            None,
        )
        .expect("an agent file");
        assert_eq!(payload["access"], "workspace");
        assert_eq!(payload["effort"], json!(null));
        assert_eq!(payload["memory"], "ask");
        assert_eq!(payload["knowledge"], "read");
        assert_eq!(payload["name"], "");
        assert_eq!(payload["failover"], json!([]));
    }
}
