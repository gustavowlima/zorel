pub mod draft;
pub mod flow;
pub mod keep;
pub mod week;

use zorel_wire::types::Routine;

/// The routines an agent runs, in the order the engine lists them (its page shows them).
pub fn of_agent<'a>(routines: &'a [Routine], agent_id: &str) -> Vec<&'a Routine> {
    routines.iter().filter(|r| r.agent_id == agent_id).collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use zorel_wire::types::Routine;

    use super::of_agent;

    fn routine(id: &str, agent: &str) -> Routine {
        serde_json::from_value(json!({
            "id": id, "agentId": agent, "chatId": "c1", "name": id, "prompt": "p", "cron": null, "token": null,
            "watch": null, "enabled": true, "nextRunAt": null, "lastRunAt": null, "lastStatus": null, "createdAt": 0,
            "onDayStart": false, "dayRanOn": null, "lookFirst": false, "delivery": { "channels": [] },
            "tell": "something", "urgent": false
        }))
        .expect("a routine")
    }

    #[test]
    fn an_agents_routines_are_its_own_in_the_order_listed() {
        let all = [routine("r1", "a1"), routine("r2", "a2"), routine("r3", "a1")];
        let mine: Vec<&str> = of_agent(&all, "a1").iter().map(|r| r.id.as_str()).collect();
        assert_eq!(mine, ["r1", "r3"]);
        assert!(of_agent(&all, "a3").is_empty(), "an agent with none has an empty list");
    }
}
