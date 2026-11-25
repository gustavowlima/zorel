// A routine's steps as a graph (packages/contracts/src/flow.ts + the web app's src/features/flow-model.ts): a trigger,
// up to 30 steps, paths between them (a condition or an "Ask me" splits into yes and no). Every edit returns a new
// graph; `validate` is the contract's validateFlow, so what the server would refuse shows (on its step) before Save.
// HACK: hand-written instead of the wire types: typify folds the seven step configs into one (the tool's), so a
// FlowNode wouldn't round-trip. Configs stay JSON here and go back to the server exactly as they came.
use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

const MAX_STEPS: usize = 30;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Trigger,
    Tool,
    Agent,
    Check,
    Condition,
    Approval,
    End,
}

/// What a kind hands on, whether its paths split into yes and no, and whether a path can lead into it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Gives {
    Data,
    Text,
    Decision,
    Nothing,
}

impl Kind {
    /// The kinds a person can add, in the menu's order.
    pub const ADDABLE: [Kind; 6] = [
        Kind::Agent,
        Kind::Tool,
        Kind::Check,
        Kind::Condition,
        Kind::Approval,
        Kind::End,
    ];

    pub fn key(self) -> &'static str {
        match self {
            Kind::Trigger => "trigger",
            Kind::Tool => "tool",
            Kind::Agent => "agent",
            Kind::Check => "check",
            Kind::Condition => "condition",
            Kind::Approval => "approval",
            Kind::End => "end",
        }
    }

    pub fn gives(self) -> Gives {
        match self {
            Kind::Trigger | Kind::Tool => Gives::Data,
            Kind::Agent => Gives::Text,
            Kind::Check | Kind::Condition | Kind::Approval => Gives::Decision,
            Kind::End => Gives::Nothing,
        }
    }

    pub fn splits(self) -> bool {
        matches!(self, Kind::Condition | Kind::Approval)
    }

    fn takes(self) -> bool {
        self != Kind::Trigger
    }

    /// A new step's settings.
    fn default_config(self) -> Value {
        match self {
            Kind::Trigger => json!({ "on": "manual" }),
            Kind::Tool => json!({ "serverId": "", "tool": "", "args": {} }),
            Kind::Agent => json!({ "prompt": "" }),
            Kind::Check => json!({ "onlyWhen": "" }),
            Kind::Condition => json!({ "rule": "hasItems", "defaultBranch": "yes" }),
            Kind::Approval => json!({ "summary": "" }),
            Kind::End => json!({}),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Branch {
    Yes,
    No,
}

impl Branch {
    pub fn key(self) -> &'static str {
        match self {
            Branch::Yes => "yes",
            Branch::No => "no",
        }
    }
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Node {
    pub id: String,
    pub kind: Kind,
    pub x: f64,
    pub y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub config: Value,
}

impl Node {
    /// A text setting ("" when unset).
    pub fn text(&self, field: &str) -> &str {
        self.config.get(field).and_then(Value::as_str).unwrap_or("")
    }
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Edge {
    pub id: String,
    pub from: String,
    pub to: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<Branch>,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
pub struct Graph {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
}

/// A step in the list's order: how deep (a split's paths one level in), and which path it starts, under which split.
#[derive(Clone, Debug)]
pub struct Item {
    pub node: Node,
    pub depth: usize,
    pub branch: Option<Branch>,
}

/// What's wrong, and where: the step and the field (the field names a required one left empty).
#[derive(Clone, PartialEq, Debug)]
pub struct Problem {
    pub node: Option<String>,
    pub field: Option<String>,
    pub message: String,
}

fn fail(message: &str, node: Option<&str>, field: Option<&str>) -> Problem {
    Problem {
        node: node.map(str::to_string),
        field: field.map(str::to_string),
        message: message.to_string(),
    }
}

/// A field's value from an earlier step: { "$from": "tool1", "path": "items.0.id" }.
pub fn ref_of(v: &Value) -> Option<(&str, Option<&str>)> {
    let from = v.get("$from")?.as_str()?;
    Some((from, v.get("path").and_then(Value::as_str)))
}

impl Graph {
    /// A new routine's first steps (the web's FIRST): what starts it, an agent with nothing to do yet, the end.
    pub fn first(trigger: Value) -> Graph {
        serde_json::from_value(serde_json::json!({
            "nodes": [
                { "id": "trigger", "kind": "trigger", "x": 0, "y": 0, "config": trigger },
                { "id": "agent1", "kind": "agent", "x": 0, "y": 160, "config": { "prompt": "" } },
                { "id": "end1", "kind": "end", "x": 0, "y": 320, "config": {} },
            ],
            "edges": [
                { "id": "e1", "from": "trigger", "to": "agent1" },
                { "id": "e2", "from": "agent1", "to": "end1" },
            ],
        }))
        .expect("the first steps are a graph")
    }

    pub fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }

    pub fn trigger(&self) -> Option<&Node> {
        self.nodes.iter().find(|n| n.kind == Kind::Trigger)
    }

    fn out_of(&self, id: &str) -> Vec<&Edge> {
        self.edges.iter().filter(|e| e.from == id).collect()
    }

    fn entering(&self, id: &str) -> Vec<&Edge> {
        self.edges.iter().filter(|e| e.to == id).collect()
    }

    fn fresh(taken: impl Iterator<Item = String>, prefix: &str) -> String {
        let taken: HashSet<String> = taken.collect();
        (1..)
            .map(|i| format!("{prefix}{i}"))
            .find(|id| !taken.contains(id))
            .expect("an id is free")
    }

    fn with_edge(mut self, from: &str, to: &str, branch: Option<Branch>) -> Self {
        let id = Self::fresh(self.edges.iter().map(|e| e.id.clone()), "e");
        self.edges.push(Edge {
            id,
            from: from.into(),
            to: to.into(),
            branch,
        });
        self
    }

    /// The steps in the list's order: depth first from the trigger, the yes path before the no one; a step two paths
    /// share shows once, at the first.
    pub fn order(&self) -> Vec<Item> {
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        if let Some(t) = self.trigger() {
            self.visit(&t.id, 0, None, &mut seen, &mut out);
        }
        out
    }

    fn visit(&self, id: &str, depth: usize, branch: Option<Branch>, seen: &mut HashSet<String>, out: &mut Vec<Item>) {
        let Some(node) = self.node(id) else { return };
        if !seen.insert(id.to_string()) {
            return;
        }
        out.push(Item {
            node: node.clone(),
            depth,
            branch,
        });
        let mut edges = self.out_of(id);
        edges.sort_by_key(|e| e.branch == Some(Branch::No));
        for e in edges {
            let deeper = if e.branch.is_some() { depth + 1 } else { depth };
            self.visit(&e.to, deeper, e.branch, seen, out);
        }
    }

    /// A new step right after `from` (on its `branch` path): what came next now follows the new one (on its yes path
    /// when it splits). An end closes the path, so what followed goes. Returns the graph and the new step's id.
    pub fn insert_after(&self, from: &str, kind: Kind, branch: Option<Branch>) -> (Graph, String) {
        let id = Self::fresh(self.nodes.iter().map(|n| n.id.clone()), kind.key());
        let old = self
            .edges
            .iter()
            .find(|e| e.from == from && e.branch == branch)
            .cloned();
        let mut g = self.clone();
        g.nodes.push(Node {
            id: id.clone(),
            kind,
            x: 0.,
            y: 0.,
            label: None,
            config: kind.default_config(),
        });
        g.edges.retain(|e| Some(e) != old.as_ref());
        g = g.with_edge(from, &id, branch);
        if let Some(old) = old
            && kind != Kind::End
        {
            g = g.with_edge(&id, &old.to, kind.splits().then_some(Branch::Yes));
        }
        (g.drop_unreached().layout(), id)
    }

    /// The steps at the positions given (moved on the canvas); nothing else changes.
    pub fn placed(&self, at: &[(String, f64, f64)]) -> Graph {
        let mut g = self.clone();
        for n in &mut g.nodes {
            if let Some((_, x, y)) = at.iter().find(|a| a.0 == n.id) {
                (n.x, n.y) = (*x, *y);
            }
        }
        g
    }

    /// `from` leads (on `branch`, for a split) to `to` instead of where it led: a connection drawn on the canvas.
    /// Steps no path reaches any more drop out, as on removal; positions stay where the person put them.
    pub fn rewired(&self, from: &str, branch: Option<Branch>, to: &str) -> Graph {
        let mut g = self.clone();
        g.edges.retain(|e| !(e.from == from && e.branch == branch));
        g.with_edge(from, to, branch).drop_unreached()
    }

    /// Removes a step; the step before then leads to the one after (when there was exactly one way on).
    pub fn remove(&self, id: &str) -> Graph {
        let Some(node) = self.node(id) else { return self.clone() };
        if node.kind == Kind::Trigger {
            return self.clone();
        }
        let after = self.out_of(id);
        let next = (after.len() == 1).then(|| after[0].to.clone());
        let before: Vec<Edge> = self.entering(id).into_iter().cloned().collect();
        let mut g = Graph {
            nodes: self.nodes.iter().filter(|n| n.id != id).cloned().collect(),
            edges: self
                .edges
                .iter()
                .filter(|e| e.from != id && e.to != id)
                .cloned()
                .collect(),
        };
        if let Some(next) = next {
            for e in before {
                g = g.with_edge(&e.from, &next, e.branch);
            }
        }
        g.drop_unreached().layout()
    }

    /// Steps no path reaches any more (the rest of a branch whose start went) go with it.
    fn drop_unreached(self) -> Graph {
        let Some(t) = self.trigger() else { return self };
        let mut seen = HashSet::from([t.id.clone()]);
        let mut queue = vec![t.id.clone()];
        while let Some(id) = queue.pop() {
            for e in self.out_of(&id) {
                if seen.insert(e.to.clone()) {
                    queue.push(e.to.clone());
                }
            }
        }
        Graph {
            nodes: self.nodes.iter().filter(|n| seen.contains(&n.id)).cloned().collect(),
            edges: self
                .edges
                .iter()
                .filter(|e| seen.contains(&e.from) && seen.contains(&e.to))
                .cloned()
                .collect(),
        }
    }

    /// The pair a move swaps: the step and the one after it (down), or the one before and it (up). Only plain steps
    /// on a straight path move: the trigger, an end, a split and what joins two paths keep their place.
    fn pair(&self, id: &str, down: bool) -> Option<(String, String)> {
        let a = if down {
            id.to_string()
        } else {
            let into = self.entering(id);
            (into.len() == 1).then(|| into[0].from.clone())?
        };
        let a_out = self.out_of(&a);
        let b = (a_out.len() == 1).then(|| a_out[0].to.clone())?;
        let plain = |x: &str| {
            self.node(x)
                .is_some_and(|n| !matches!(n.kind, Kind::Trigger | Kind::End) && !n.kind.splits())
        };
        (plain(&a) && plain(&b) && self.entering(&b).len() == 1 && self.out_of(&b).len() <= 1).then_some((a, b))
    }

    pub fn can_move(&self, id: &str, down: bool) -> bool {
        self.pair(id, down).is_some()
    }

    /// X → a → b → next becomes X → b → a → next.
    pub fn moved(&self, id: &str, down: bool) -> Graph {
        let Some((a, b)) = self.pair(id, down) else {
            return self.clone();
        };
        let mut g = self.clone();
        for e in &mut g.edges {
            if e.from == a && e.to == b {
                (e.from, e.to) = (b.clone(), a.clone());
            } else if e.to == a {
                e.to = b.clone();
            } else if e.from == b {
                e.from = a.clone();
            }
        }
        g.layout()
    }

    /// Positions kept in the saved graph (nothing draws them: one row per level, a split's no path one lane right).
    fn layout(mut self) -> Graph {
        const ROW: f64 = 120.;
        const LANE: f64 = 300.;
        let mut at: Vec<(String, f64, f64)> = Vec::new();
        let parent_of: HashMap<String, String> = self
            .edges
            .iter()
            .filter(|e| e.branch.is_some())
            .map(|e| (e.to.clone(), e.from.clone()))
            .collect();
        for item in self.order() {
            let parent = item
                .branch
                .and(parent_of.get(&item.node.id))
                .and_then(|p| at.iter().find(|a| &a.0 == p));
            let before = at.last();
            let (x, y) = match (parent, before) {
                (Some(p), _) => (p.1 + if item.branch == Some(Branch::No) { LANE } else { 0. }, p.2 + ROW),
                (None, Some(b)) => (b.1, b.2 + ROW),
                (None, None) => (0., 0.),
            };
            let lowest = at.iter().filter(|a| a.1 == x).map(|a| a.2 + ROW).fold(y, f64::max);
            at.push((item.node.id.clone(), x, lowest));
        }
        for n in &mut self.nodes {
            if let Some((_, x, y)) = at.iter().find(|a| a.0 == n.id) {
                (n.x, n.y) = (*x, *y);
            }
        }
        self
    }

    /// The steps before a node whose value a field can take (they give text or data, and lead to it).
    pub fn earlier_values(&self, id: &str) -> Vec<Node> {
        let mut before = HashSet::new();
        let mut queue = vec![id.to_string()];
        while let Some(x) = queue.pop() {
            for e in self.entering(&x) {
                if before.insert(e.from.clone()) {
                    queue.push(e.from.clone());
                }
            }
        }
        self.order()
            .into_iter()
            .map(|i| i.node)
            .filter(|n| before.contains(&n.id) && matches!(n.kind.gives(), Gives::Text | Gives::Data))
            .collect()
    }

    /// Changes one step's settings (`edit` gets its config object).
    pub fn with_config(&self, id: &str, edit: impl FnOnce(&mut Map<String, Value>)) -> Graph {
        let mut g = self.clone();
        if let Some(n) = g.nodes.iter_mut().find(|n| n.id == id) {
            if !n.config.is_object() {
                n.config = json!({});
            }
            edit(n.config.as_object_mut().expect("an object"));
        }
        g
    }

    pub fn with_label(&self, id: &str, label: Option<String>) -> Graph {
        let mut g = self.clone();
        if let Some(n) = g.nodes.iter_mut().find(|n| n.id == id) {
            n.label = label.filter(|l| !l.trim().is_empty());
        }
        g
    }

    /// The contract's validateFlow: the first thing the server would refuse, on its step and field.
    pub fn validate(&self) -> Result<(), Problem> {
        let mut by_id: HashMap<&str, &Node> = HashMap::new();
        for n in &self.nodes {
            if by_id.insert(&n.id, n).is_some() {
                return Err(fail("Two steps share this id.", Some(&n.id), None));
            }
        }
        let triggers: Vec<&Node> = self.nodes.iter().filter(|n| n.kind == Kind::Trigger).collect();
        if triggers.len() != 1 {
            return Err(fail("A routine has exactly one trigger.", None, None));
        }
        if self.nodes.len() - 1 > MAX_STEPS {
            return Err(fail("A routine has at most 30 steps.", None, None));
        }
        let mut out: HashMap<&str, Vec<&Edge>> = HashMap::new();
        for e in &self.edges {
            let (Some(from), Some(to)) = (by_id.get(e.from.as_str()), by_id.get(e.to.as_str())) else {
                return Err(fail("A path leads to a step that isn't there.", Some(&e.to), None));
            };
            if let Some(problem) = connection_problem(from.kind, to.kind, e.branch) {
                return Err(fail(problem, Some(&e.to), None));
            }
            let list = out.entry(&e.from).or_default();
            if list.iter().any(|x| x.branch == e.branch) {
                return Err(fail("A step can lead to only one next step.", Some(&e.from), None));
            }
            list.push(e);
        }
        // Reachable from the trigger, without a loop; each step knows every step before it.
        let mut ancestors: HashMap<String, HashSet<String>> = HashMap::new();
        let mut open: HashSet<String> = HashSet::new();
        let mut done: HashSet<String> = HashSet::new();
        fn walk(
            id: &str,
            before: HashSet<String>,
            out: &HashMap<&str, Vec<&Edge>>,
            ancestors: &mut HashMap<String, HashSet<String>>,
            open: &mut HashSet<String>,
            done: &mut HashSet<String>,
        ) -> Option<String> {
            if open.contains(id) {
                return Some(id.to_string());
            }
            let seen = ancestors.entry(id.to_string()).or_default();
            seen.extend(before);
            let mut next = seen.clone();
            next.insert(id.to_string());
            open.insert(id.to_string());
            for e in out.get(id).into_iter().flatten() {
                if let Some(l) = walk(&e.to, next.clone(), out, ancestors, open, done) {
                    return Some(l);
                }
            }
            open.remove(id);
            done.insert(id.to_string());
            None
        }
        if let Some(l) = walk(
            &triggers[0].id,
            HashSet::new(),
            &out,
            &mut ancestors,
            &mut open,
            &mut done,
        ) {
            return Err(fail(
                "This path loops back; repeat work by running the routine again.",
                Some(&l),
                None,
            ));
        }
        for n in &self.nodes {
            if !done.contains(&n.id) {
                return Err(fail("No path reaches this step.", Some(&n.id), None));
            }
            if let Some(field) = required(n) {
                return Err(fail("This field is required.", Some(&n.id), Some(field)));
            }
            for (field, from, path) in refs_of(n) {
                if !ancestors.get(&n.id).is_some_and(|a| a.contains(from)) {
                    return Err(fail(
                        "A value can only come from a step before this one.",
                        Some(&n.id),
                        Some(&field),
                    ));
                }
                let gives = by_id.get(from).map(|s| s.kind.gives());
                let problem = match gives {
                    None => Some("That step isn't there."),
                    Some(Gives::Decision | Gives::Nothing) => Some("That step gives a decision, not a value."),
                    Some(Gives::Text) if path.is_some() => Some("Only data can be read by a path."),
                    _ => None,
                };
                if let Some(p) = problem {
                    return Err(fail(p, Some(&n.id), Some(&field)));
                }
            }
        }
        Ok(())
    }
}

/// Why a path from one kind to another can't be drawn.
fn connection_problem(from: Kind, to: Kind, branch: Option<Branch>) -> Option<&'static str> {
    match () {
        _ if !to.takes() => Some("Nothing can lead into the trigger."),
        _ if from == Kind::End => Some("An end step closes its path."),
        _ if from.splits() && branch.is_none() => Some("Choose yes or no for this path."),
        _ if !from.splits() && branch.is_some() => Some("Only a condition or Ask me splits into yes and no."),
        _ => None,
    }
}

fn blank(n: &Node, field: &str) -> bool {
    n.text(field).trim().is_empty()
}

/// The field a step can't be saved without (the trigger's depend on what starts it).
fn required(n: &Node) -> Option<&'static str> {
    let c = &n.config;
    match n.kind {
        Kind::Trigger => {
            let on = n.text("on");
            let watching = matches!(on, "watch" | "message");
            [
                (on == "schedule" && blank(n, "cron"), "cron"),
                (on == "once" && blank(n, "date"), "date"),
                (on == "monthly" && c.get("day").and_then(Value::as_f64).is_none(), "day"),
                (matches!(on, "once" | "monthly") && blank(n, "time"), "time"),
                (watching && blank(n, "serverId"), "serverId"),
                (watching && blank(n, "tool"), "tool"),
            ]
            .into_iter()
            .find_map(|(missing, field)| missing.then_some(field))
        }
        Kind::Tool => [(blank(n, "serverId"), "serverId"), (blank(n, "tool"), "tool")]
            .into_iter()
            .find_map(|(missing, field)| missing.then_some(field)),
        Kind::Agent => blank(n, "prompt").then_some("prompt"),
        Kind::Check => blank(n, "onlyWhen").then_some("onlyWhen"),
        Kind::Condition => {
            let rule = n.text("rule");
            if rule != "ask" && c.get("input").and_then(ref_of).is_none() {
                Some("input")
            } else if matches!(rule, "contains" | "equals" | "ask") && blank(n, "arg") {
                Some("arg")
            } else {
                None
            }
        }
        Kind::Approval => blank(n, "summary").then_some("summary"),
        Kind::End => None,
    }
}

/// The references a step's settings hold: (field, from, path).
fn refs_of(n: &Node) -> Vec<(String, &str, Option<&str>)> {
    match n.kind {
        Kind::Tool => n
            .config
            .get("args")
            .and_then(Value::as_object)
            .map(|args| {
                args.iter()
                    .filter_map(|(k, v)| ref_of(v).map(|(f, p)| (k.clone(), f, p)))
                    .collect()
            })
            .unwrap_or_default(),
        Kind::Condition => n
            .config
            .get("input")
            .and_then(ref_of)
            .map(|(f, p)| vec![("input".to_string(), f, p)])
            .unwrap_or_default(),
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::{Branch, Graph, Kind};
    use serde_json::json;

    fn first() -> Graph {
        serde_json::from_value(json!({
            "nodes": [
                { "id": "trigger", "kind": "trigger", "x": 0, "y": 0, "config": { "on": "manual" } },
                { "id": "agent1", "kind": "agent", "x": 0, "y": 0, "config": { "prompt": "Summarize" } },
                { "id": "end1", "kind": "end", "x": 0, "y": 0, "config": {} }
            ],
            "edges": [
                { "id": "e1", "from": "trigger", "to": "agent1" },
                { "id": "e2", "from": "agent1", "to": "end1" }
            ]
        }))
        .expect("a graph")
    }

    #[test]
    fn a_new_routine_starts_with_an_agent_still_to_be_told() {
        let g = Graph::first(json!({ "on": "manual" }));
        assert_eq!(ids(&g), ["trigger", "agent1", "end1"]);
        let missing = g.validate().expect_err("the prompt is empty");
        assert_eq!(missing.node.as_deref(), Some("agent1"));
        let told = g.with_config("agent1", |c| {
            c.insert("prompt".into(), json!("Summarize"));
        });
        assert_eq!(told.validate(), Ok(()));
    }

    #[test]
    fn the_canvas_moves_steps_and_rewires_a_path() {
        let g = first();
        let moved = g.placed(&[("agent1".into(), 40., 300.)]);
        let agent = moved.node("agent1").unwrap();
        assert_eq!((agent.x, agent.y), (40., 300.));
        assert_eq!(moved.edges, g.edges);
        // trigger → end directly: the agent is no longer reached and drops out.
        let short = g.rewired("trigger", None, "end1");
        assert!(short.node("agent1").is_none());
        assert_eq!(short.edges.len(), 1);
        assert_eq!(
            (short.edges[0].from.as_str(), short.edges[0].to.as_str()),
            ("trigger", "end1")
        );
    }

    fn ids(g: &Graph) -> Vec<String> {
        g.order().into_iter().map(|i| i.node.id).collect()
    }

    #[test]
    fn inserting_puts_the_step_between_and_a_split_keeps_the_rest_on_yes() {
        let (g, id) = first().insert_after("agent1", Kind::Condition, None);
        assert_eq!(id, "condition1");
        assert_eq!(ids(&g), ["trigger", "agent1", "condition1", "end1"]);
        let order = g.order();
        assert_eq!(order[3].branch, Some(Branch::Yes));
        assert_eq!(order[3].depth, 1);
        let (g, _) = g.insert_after("condition1", Kind::Agent, Some(Branch::No));
        assert_eq!(ids(&g), ["trigger", "agent1", "condition1", "end1", "agent2"]);
    }

    #[test]
    fn removing_joins_the_neighbours_and_drops_what_no_path_reaches() {
        let (g, _) = first().insert_after("agent1", Kind::Tool, None);
        assert_eq!(ids(&g.remove("tool1")), ["trigger", "agent1", "end1"]);
        let (g, _) = first().insert_after("agent1", Kind::Condition, None);
        let (g, _) = g.insert_after("condition1", Kind::Agent, Some(Branch::No));
        assert_eq!(ids(&g.remove("condition1")), ["trigger", "agent1"]);
        assert_eq!(first().remove("trigger"), first());
    }

    #[test]
    fn only_plain_steps_on_a_straight_path_move() {
        let (g, _) = first().insert_after("agent1", Kind::Check, None);
        assert!(g.can_move("agent1", true));
        assert!(!g.can_move("agent1", false));
        assert_eq!(ids(&g.moved("agent1", true)), ["trigger", "check1", "agent1", "end1"]);
        assert!(!g.can_move("end1", false));
    }

    #[test]
    fn validation_names_the_step_and_the_field_left_empty() {
        assert_eq!(first().validate(), Ok(()));
        let (g, _) = first().insert_after("agent1", Kind::Tool, None);
        let p = g.validate().unwrap_err();
        assert_eq!(
            (p.node.as_deref(), p.field.as_deref()),
            (Some("tool1"), Some("serverId"))
        );
        let g = first().with_config("trigger", |c| {
            c.insert("on".into(), json!("schedule"));
        });
        assert_eq!(g.validate().unwrap_err().field.as_deref(), Some("cron"));
    }

    #[test]
    fn a_value_comes_only_from_an_earlier_step_that_gives_one() {
        let (g, _) = first().insert_after("agent1", Kind::Condition, None);
        let g = g.with_config("condition1", |c| {
            c.insert("input".into(), json!({ "$from": "agent1" }));
        });
        assert_eq!(g.validate(), Ok(()));
        let earlier: Vec<String> = g.earlier_values("condition1").into_iter().map(|n| n.id).collect();
        assert_eq!(earlier, ["trigger", "agent1"]);
        let bad = g.with_config("condition1", |c| {
            c.insert("input".into(), json!({ "$from": "end1" }));
        });
        assert_eq!(bad.validate().unwrap_err().field.as_deref(), Some("input"));
    }
}
