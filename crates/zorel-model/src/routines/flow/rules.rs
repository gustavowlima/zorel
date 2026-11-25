// What's wrong with a tool's arguments written as JSON (the args' JSON mode), by the tool's input schema: the same
// checks as the web's form (schema-rules.ts argProblems), so both modes refuse the same things before the engine does.
// A value taken from an earlier step ({"$from": …}) is checked by the engine, not here.
use std::ops::Range;

use rust_i18n::t;
use serde_json::Value;

use super::model::ref_of;

#[derive(Debug, PartialEq)]
pub enum Problem {
    NotObject,
    Missing(String),
    Unknown(String),
    OneOf(String, String),
    WrongType(String, String),
    Whole(String),
    Min(String, f64),
    Max(String, f64),
    /// Under a field of the form: a required one left empty.
    Required,
}

impl Problem {
    /// The field it's about, when it's on one.
    pub fn key(&self) -> Option<&str> {
        match self {
            Self::NotObject | Self::Missing(_) | Self::Required => None,
            Self::Unknown(k)
            | Self::OneOf(k, _)
            | Self::WrongType(k, _)
            | Self::Whole(k)
            | Self::Min(k, _)
            | Self::Max(k, _) => Some(k),
        }
    }

    pub fn text(&self) -> String {
        match self.key() {
            Some(k) if !matches!(self, Self::Unknown(_)) => format!("{k}: {}", self.said()),
            _ => self.said(),
        }
    }

    /// What's wrong without the field's name (shown under that field).
    pub fn said(&self) -> String {
        let said = match self {
            Self::NotObject => t!("flows.form.notObject"),
            Self::Missing(f) => t!("flows.form.missing", field = f),
            Self::Unknown(f) => t!("flows.form.unknown", field = f),
            Self::OneOf(_, values) => t!("flows.form.oneOf", values = values),
            Self::WrongType(_, ty) => t!("flows.form.wrongType", "type" = ty),
            Self::Whole(_) => t!("flows.form.whole"),
            Self::Min(_, n) => t!("flows.form.min", n = n),
            Self::Max(_, n) => t!("flows.form.max", n = n),
            Self::Required => t!("flows.form.required"),
        };
        said.into_owned()
    }
}

/// JSON's own name for a value's type, integers apart (a schema says "integer" or "number").
fn type_of(v: &Value) -> &'static str {
    match v {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(n) if n.is_i64() || n.is_u64() || n.as_f64().is_some_and(|f| f.fract() == 0.) => "integer",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

fn field_problem(key: &str, prop: &Value, v: &Value) -> Option<Problem> {
    if let Some(choices) = prop["enum"].as_array().filter(|c| !c.is_empty()) {
        return (!choices.contains(v)).then(|| {
            let values = choices.iter().map(Value::to_string).collect::<Vec<_>>().join(", ");
            Problem::OneOf(key.into(), values)
        });
    }
    if let Some(want) = prop["type"].as_str() {
        let got = type_of(v);
        if got != want && !(want == "number" && got == "integer") {
            return Some(Problem::WrongType(key.into(), want.into()));
        }
    }
    let n = v.as_f64()?;
    if prop["type"] == "integer" && n.fract() != 0. {
        return Some(Problem::Whole(key.into()));
    }
    if let Some(min) = prop["minimum"].as_f64().filter(|m| n < *m) {
        return Some(Problem::Min(key.into(), min));
    }
    prop["maximum"]
        .as_f64()
        .filter(|m| n > *m)
        .map(|max| Problem::Max(key.into(), max))
}

/// What's wrong with one field of the form as it stands (None: nothing, or a value from an earlier step).
pub fn field_problem_of(key: &str, prop: &Value, required: bool, v: Option<&Value>) -> Option<Problem> {
    match v {
        None | Some(Value::Null) => required.then_some(Problem::Required),
        Some(Value::String(s)) if s.is_empty() => required.then_some(Problem::Required),
        Some(v) if ref_of(v).is_some() => None,
        Some(v) => field_problem(key, prop, v),
    }
}

/// Every problem with `args` under `schema`: the required fields missing first, then each field that's wrong.
pub fn arg_problems(schema: &Value, args: &Value) -> Vec<Problem> {
    let Some(args) = args.as_object() else {
        return vec![Problem::NotObject];
    };
    let empty = serde_json::Map::new();
    let props = schema["properties"].as_object().unwrap_or(&empty);
    let mut out: Vec<Problem> = schema["required"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|k| props.contains_key(*k) && !args.contains_key(*k))
        .map(|k| Problem::Missing(k.into()))
        .collect();
    for (k, v) in args {
        match props.get(k) {
            None => out.push(Problem::Unknown(k.clone())),
            Some(_) if ref_of(v).is_some() => {}
            Some(prop) => out.extend(field_problem(k, prop, v)),
        }
    }
    out
}

/// The read tool of the same connector that lists what a field holds the id of ("channel_id" → "list_channels"), the
/// best first: a list, then a search, then a get (the contract's listToolFor, flow.ts).
pub fn list_tool_for<'a>(field: &str, tools: impl IntoIterator<Item = (&'a str, &'a str)>) -> Option<&'a str> {
    let stem = ["id", "Id", "ID"].iter().find_map(|s| field.strip_suffix(s))?;
    let stem = stem.strip_suffix(['_', '-']).unwrap_or(stem);
    let thing: String = stem
        .chars()
        .filter(|c| *c != '_' && *c != '-')
        .collect::<String>()
        .to_lowercase();
    if thing.is_empty() {
        return None;
    }
    let forms = [
        thing.clone(),
        format!("{thing}s"),
        format!("{thing}es"),
        thing.strip_suffix('y').map_or_else(String::new, |t| format!("{t}ies")),
    ];
    let rank = |verb: &str| match verb {
        "list" => Some(0),
        "search" => Some(1),
        "get" => Some(2),
        _ => None,
    };
    tools
        .into_iter()
        .filter(|(_, cls)| *cls == "read")
        .filter_map(|(name, _)| {
            let words = words_of(name);
            let verb = words.iter().find_map(|w| rank(w))?;
            words.iter().any(|w| forms.contains(w)).then_some((verb, name))
        })
        .min_by_key(|(verb, _)| *verb)
        .map(|(_, name)| name)
}

/// A tool name's words, camelCase split, lower case ("listChannels" → ["list", "channels"]).
fn words_of(name: &str) -> Vec<String> {
    let mut spaced = String::new();
    let mut prev: Option<char> = None;
    for c in name.chars() {
        if c.is_ascii_uppercase() && prev.is_some_and(|p| p.is_ascii_lowercase() || p.is_ascii_digit()) {
            spaced.push('_');
        }
        spaced.push(c);
        prev = Some(c);
    }
    spaced
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect()
}

/// How deep and how many: a step's output fields offered to the steps after (three levels, sixty at most).
const PATH_DEPTH: usize = 3;
const PATHS_MAX: usize = 60;

/// The fields an output schema declares ("items.0.id": a list reads its first item).
pub fn paths_from_schema(schema: &Value) -> Vec<String> {
    let mut out = Vec::new();
    schema_paths(schema, "", 0, &mut out);
    out.truncate(PATHS_MAX);
    out
}

fn schema_paths(s: &Value, prefix: &str, depth: usize, out: &mut Vec<String>) {
    if depth >= PATH_DEPTH || out.len() >= PATHS_MAX {
        return;
    }
    if s["type"] == "array" && s.get("items").is_some() {
        out.push(format!("{prefix}0"));
        return schema_paths(&s["items"], &format!("{prefix}0."), depth + 1, out);
    }
    for (k, p) in s["properties"].as_object().into_iter().flatten() {
        out.push(format!("{prefix}{k}"));
        schema_paths(p, &format!("{prefix}{k}."), depth + 1, out);
    }
}

/// The fields a step's last test gave, read the same way.
pub fn paths_from_sample(value: &Value) -> Vec<String> {
    let mut out = Vec::new();
    sample_paths(value, "", 0, &mut out);
    out.truncate(PATHS_MAX);
    out
}

fn sample_paths(v: &Value, prefix: &str, depth: usize, out: &mut Vec<String>) {
    if depth >= PATH_DEPTH || out.len() >= PATHS_MAX {
        return;
    }
    match v {
        Value::Array(items) if !items.is_empty() => {
            out.push(format!("{prefix}0"));
            sample_paths(&items[0], &format!("{prefix}0."), depth + 1, out);
        }
        Value::Object(o) => {
            for (k, x) in o {
                out.push(format!("{prefix}{k}"));
                sample_paths(x, &format!("{prefix}{k}."), depth + 1, out);
            }
        }
        _ => {}
    }
}

/// Where the caret sits in a tool's arguments as JSON text (parity 5.19): in a key, or in the value of a key, with what
/// is typed of it so far.
#[derive(Debug, PartialEq)]
pub enum Spot {
    Key { typed: String },
    Value { key: String, typed: String },
    Outside,
}

/// A completion the person can take: the label it is listed by, and the text that completes what is typed.
#[derive(Debug, PartialEq)]
pub struct Completion {
    pub label: String,
    pub insert: String,
}

/// Where `caret` (a byte offset into `text`) is: inside a string that is a key (after `{` or `,`), or inside a value
/// string (after `"key":`). Read up to the caret only, so a text that is not finished yet still says where it is.
pub fn spot_at(text: &str, caret: usize) -> Spot {
    scan(text, caret).0
}

/// The caret's spot, and the keys the object has before the caret (each key whose colon comes before it).
fn scan(text: &str, caret: usize) -> (Spot, Vec<String>) {
    let Some(head) = text.get(..caret) else {
        return (Spot::Outside, Vec::new());
    };
    let mut keys: Vec<String> = Vec::new();
    let mut prev: Option<char> = None; // the last character outside a string, which decides what a string is
    let mut pending_key: Option<String> = None; // a key string that closed, until its colon
    let mut key_of_value: Option<String> = None; // the key whose value comes next
    let mut open: Option<(bool, String)> = None; // a string open at the caret: whether it is a key, and its text
    let mut escaped = false;
    for c in head.chars() {
        if let Some((is_key, typed)) = open.as_mut() {
            if escaped {
                escaped = false;
                typed.push(c);
                continue;
            }
            if c == '\\' {
                escaped = true;
                typed.push(c);
                continue;
            }
            if c != '"' {
                typed.push(c);
                continue;
            }
            // A quote closes the string: a key waits for its colon.
            if *is_key {
                pending_key = Some(typed.clone());
            }
            open = None;
            prev = Some('"');
            continue;
        }
        match c {
            '"' => {
                let is_key = matches!(prev, None | Some('{') | Some(','));
                open = Some((is_key, String::new()));
            }
            ':' => {
                key_of_value = pending_key.take();
                if let Some(key) = &key_of_value {
                    keys.push(key.clone());
                }
                prev = Some(':');
            }
            '{' | ',' => {
                pending_key = None;
                key_of_value = None;
                prev = Some(c);
            }
            c if c.is_whitespace() => {}
            c => prev = Some(c),
        }
    }
    let spot = match open {
        Some((true, typed)) => Spot::Key { typed },
        Some((false, typed)) if prev == Some(':') => match key_of_value {
            Some(key) => Spot::Value { key, typed },
            None => Spot::Outside,
        },
        _ => Spot::Outside,
    };
    (spot, keys)
}

/// What can be completed at the caret (parity 5.19, the web's json-args completion): in a key, the schema's fields this
/// object doesn't use yet; in a value, the choices its field's schema lists. `insert` finishes what is typed, quotes
/// included.
pub fn completions(schema: &Value, text: &str, caret: usize) -> Vec<Completion> {
    let properties = schema.get("properties").and_then(Value::as_object);
    let finish = |label: &str, typed: &str, closing: &str| Completion {
        label: label.to_string(),
        insert: format!("{}{closing}", &label[typed.len().min(label.len())..]),
    };
    match spot_at(text, caret) {
        Spot::Key { typed } => {
            let used = scan(text, caret).1;
            properties
                .into_iter()
                .flat_map(|props| props.keys())
                .filter(|name| name.starts_with(&typed) && !used.contains(name))
                .map(|name| finish(name, &typed, "\": "))
                .collect()
        }
        Spot::Value { key, typed } => properties
            .and_then(|props| props.get(&key))
            .and_then(|prop| prop.get("enum"))
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .filter(|choice| choice.starts_with(&typed))
            .map(|choice| finish(choice, &typed, "\""))
            .collect(),
        Spot::Outside => Vec::new(),
    }
}

/// Where each top-level key of a JSON object is written: its name, and the byte range of the key with its quotes (the
/// hover and the underline of parity 5.19 sit on it). Read as far as the text goes, so a key still being typed (its
/// string not closed, or no colon after it yet) is not named.
pub fn key_spans(text: &str) -> Vec<(String, Range<usize>)> {
    let mut out = Vec::new();
    let mut depth = 0usize;
    let mut prev: Option<char> = None; // the last character outside a string
    let mut open: Option<(usize, bool)> = None; // a string open: where it starts, and whether it is a top-level key
    let mut escaped = false;
    for (i, c) in text.char_indices() {
        if let Some((start, is_key)) = open {
            if escaped {
                escaped = false;
            } else if c == '\\' {
                escaped = true;
            } else if c == '"' {
                open = None;
                prev = Some('"');
                let end = i + 1;
                if is_key
                    && text[end..].trim_start().starts_with(':')
                    && let Ok(name) = serde_json::from_str::<String>(&text[start..end])
                {
                    out.push((name, start..end));
                }
            }
            continue;
        }
        match c {
            '"' => open = Some((i, depth == 1 && matches!(prev, Some('{' | ',')))),
            '{' | '[' => {
                depth += 1;
                prev = Some(c);
            }
            '}' | ']' => {
                depth = depth.saturating_sub(1);
                prev = Some(c);
            }
            c if c.is_whitespace() => {}
            c => prev = Some(c),
        }
    }
    out
}

/// The line a JSON text breaks on, as a byte range without its line break (parity 5.19: the error is underlined there).
/// None when the text reads as JSON.
pub fn parse_error_line(text: &str) -> Option<Range<usize>> {
    let error = serde_json::from_str::<Value>(text).err()?;
    let start: usize = text
        .split_inclusive('\n')
        .take(error.line().saturating_sub(1))
        .map(str::len)
        .sum();
    let end = text[start..].find('\n').map_or(text.len(), |n| start + n);
    Some(start..end)
}

/// The field a caret is on, said in a line: its type, whether it is required, and its description (the web's hover
/// card, shown under the arguments while the caret is in the field).
pub fn field_hint(schema: &Value, field: &str) -> Option<String> {
    let prop = schema.get("properties")?.get(field)?;
    let kind = prop.get("type").and_then(Value::as_str).unwrap_or("any");
    let required = schema
        .get("required")
        .and_then(Value::as_array)
        .is_some_and(|names| names.iter().any(|n| n.as_str() == Some(field)));
    let mut parts = vec![kind.to_string()];
    if required {
        parts.push(t!("flows.form.requiredShort").into_owned());
    }
    if let Some(description) = prop.get("description").and_then(Value::as_str) {
        parts.push(description.to_string());
    }
    Some(parts.join(" · "))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{
        Completion, Problem, Spot, arg_problems, completions, field_hint, key_spans, list_tool_for, parse_error_line,
        spot_at,
    };

    #[test]
    fn a_steps_fields_come_from_its_schema_or_its_last_test() {
        let schema = json!({ "type": "object", "properties": {
            "items": { "type": "array", "items": { "type": "object", "properties": { "id": {}, "title": {} } } },
            "next": { "type": "string" },
        }});
        assert_eq!(
            super::paths_from_schema(&schema),
            ["items", "items.0", "items.0.id", "items.0.title", "next"]
        );
        let sample = json!([{ "id": "ISS-1", "author": { "name": "Ana", "team": { "id": 3 } } }]);
        assert_eq!(
            super::paths_from_sample(&sample),
            ["0", "0.id", "0.author", "0.author.name", "0.author.team"] // in its order, three levels deep
        );
        assert!(super::paths_from_sample(&json!("text")).is_empty());
    }

    #[test]
    fn an_id_field_finds_the_tool_that_lists_its_things() {
        let tools = [
            ("get_channel", "read"),
            ("listChannels", "read"),
            ("post_message", "write"),
            ("search_users", "read"),
            ("list_categories", "read"),
        ];
        assert_eq!(list_tool_for("channel_id", tools), Some("listChannels")); // a list beats a get
        assert_eq!(list_tool_for("userId", tools), Some("search_users"));
        assert_eq!(list_tool_for("category-ID", tools), Some("list_categories"));
        assert_eq!(list_tool_for("message_id", tools), None); // only a write tool names messages
        assert_eq!(list_tool_for("id", tools), None);
        assert_eq!(list_tool_for("channel", tools), None);
    }

    #[test]
    fn json_args_are_checked_as_the_form_checks_them() {
        let schema = json!({
            "type": "object",
            "required": ["project"],
            "properties": {
                "project": { "type": "string" },
                "state": { "type": "string", "enum": ["todo", "done"] },
                "limit": { "type": "integer", "minimum": 1, "maximum": 50 },
                "ratio": { "type": "number" },
            }
        });
        assert_eq!(arg_problems(&schema, &json!([])), vec![Problem::NotObject]);
        assert_eq!(
            arg_problems(&schema, &json!({ "project": "Z", "ratio": 2 })),
            vec![],
            "an integer is a number"
        );
        assert_eq!(
            arg_problems(&schema, &json!({})),
            vec![Problem::Missing("project".into())]
        );
        let wrong = arg_problems(
            &schema,
            &json!({ "project": 1, "state": "x", "limit": 0, "nope": true }),
        );
        assert!(wrong.contains(&Problem::WrongType("project".into(), "string".into())));
        assert!(wrong.contains(&Problem::OneOf("state".into(), "\"todo\", \"done\"".into())));
        assert!(wrong.contains(&Problem::Min("limit".into(), 1.)));
        assert!(wrong.contains(&Problem::Unknown("nope".into())));
        assert_eq!(
            arg_problems(&schema, &json!({ "project": "Z", "limit": 2.5 })),
            vec![Problem::WrongType("limit".into(), "integer".into())]
        );
        let limit = &schema["properties"]["limit"];
        assert_eq!(
            super::field_problem_of("limit", limit, true, None),
            Some(Problem::Required)
        );
        assert_eq!(super::field_problem_of("limit", limit, false, None), None);
        assert_eq!(
            super::field_problem_of("limit", limit, false, Some(&json!(51))),
            Some(Problem::Max("limit".into(), 50.))
        );
        // A value from an earlier step is the engine's to check.
        assert_eq!(
            arg_problems(&schema, &json!({ "project": { "$from": "trigger" } })),
            vec![]
        );
    }

    fn args_schema() -> serde_json::Value {
        json!({
            "properties": {
                "channel": { "type": "string", "enum": ["alpha", "beta"] },
                "count": { "type": "integer", "description": "How many" }
            },
            "required": ["channel"]
        })
    }

    #[test]
    fn the_caret_is_in_a_key_or_a_value_as_it_is_typed() {
        let typed = |text: &str| spot_at(text, text.len());
        assert_eq!(typed(r#"{"ch"#), Spot::Key { typed: "ch".into() });
        assert_eq!(
            typed(r#"{"channel": "al"#),
            Spot::Value {
                key: "channel".into(),
                typed: "al".into()
            }
        );
        assert_eq!(
            typed(r#"{"channel": "alpha", ""#),
            Spot::Key { typed: String::new() },
            "after a value, a key"
        );
        assert_eq!(
            typed(r#"{"count": 3"#),
            Spot::Outside,
            "a number is nothing to complete"
        );
        assert_eq!(
            typed(r#"{"channel""#),
            Spot::Outside,
            "a closed key waits for its colon"
        );
        assert_eq!(
            spot_at(r#"{"ch""#, 4),
            Spot::Key { typed: "ch".into() },
            "the caret, not the end, decides"
        );
    }

    #[test]
    fn a_key_completes_to_a_field_the_object_does_not_use_yet() {
        let schema = args_schema();
        let keys = |text: &str| completions(&schema, text, text.len());
        assert_eq!(
            keys(r#"{""#),
            vec![
                Completion {
                    label: "channel".into(),
                    insert: r#"channel": "#.into()
                },
                Completion {
                    label: "count".into(),
                    insert: r#"count": "#.into()
                },
            ]
        );
        assert_eq!(
            keys(r#"{"ch"#),
            vec![Completion {
                label: "channel".into(),
                insert: r#"annel": "#.into()
            }],
            "what is typed is not typed again"
        );
        assert_eq!(
            keys(r#"{"count": 1, ""#),
            vec![Completion {
                label: "channel".into(),
                insert: r#"channel": "#.into()
            }],
            "a field already in the object is not offered again"
        );
    }

    #[test]
    fn a_value_completes_to_its_fields_choices() {
        let schema = args_schema();
        let text = r#"{"channel": "al"#;
        assert_eq!(
            completions(&schema, text, text.len()),
            vec![Completion {
                label: "alpha".into(),
                insert: r#"pha""#.into()
            }]
        );
        assert!(
            completions(&schema, r#"{"count": 1"#, 11).is_empty(),
            "a field without choices offers none"
        );
    }

    #[test]
    fn the_top_level_keys_are_named_where_they_are_written() {
        let text = "{\n  \"path\": \"a\",\n  \"nested\": {\"path\": 1},\n  \"tags\": [\"x\"]\n}";
        let keys = key_spans(text);
        let names: Vec<&str> = keys.iter().map(|(k, _)| k.as_str()).collect();
        assert_eq!(
            names,
            ["path", "nested", "tags"],
            "the nested path is not a top-level key"
        );
        assert_eq!(&text[keys[1].1.clone()], "\"nested\"", "a key's range takes its quotes");
        // A key still being typed is not named yet: its string is open, or no colon follows it.
        let named = |text: &str| key_spans(text).into_iter().map(|(k, _)| k).collect::<Vec<_>>();
        assert_eq!(named("{\"done\": 1, \"ch"), ["done"]);
        assert_eq!(named("{\"done\": 1, \"half\""), ["done"]);
    }

    #[test]
    fn a_parse_error_is_on_the_line_it_breaks_on() {
        let text = "{\n  \"a\": 1,\n  \"b\": oops\n}";
        let line = parse_error_line(text).expect("a broken line");
        assert_eq!(&text[line], "  \"b\": oops");
        assert_eq!(
            parse_error_line("{\"a\": 1}"),
            None,
            "a text that reads as JSON has no error line"
        );
    }

    #[test]
    fn the_field_at_the_caret_says_its_type_whether_it_is_required_and_its_description() {
        let schema = args_schema();
        assert_eq!(
            field_hint(&schema, "channel"),
            Some(format!("string · {}", rust_i18n::t!("flows.form.requiredShort")))
        );
        assert_eq!(field_hint(&schema, "count"), Some("integer · How many".to_string()));
        assert_eq!(field_hint(&schema, "missing"), None);
    }
}
