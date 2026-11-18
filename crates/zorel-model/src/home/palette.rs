// The palette's search (the web app's src/features/palette.tsx): what is typed narrows the places, chats, projects and agents
// by their names, and from two characters on the engine searches every message, once typing has paused.

/// Characters a message search needs before it runs.
pub const SEARCH_MIN_CHARS: usize = 2;

/// How long typing must pause before the messages are searched, in milliseconds.
pub const SEARCH_PAUSE_MS: u64 = 180;

/// What is typed, trimmed and lowercased: the form every match compares.
pub fn query(typed: &str) -> String {
    typed.trim().to_lowercase()
}

/// Whether `text` holds the query, ignoring case; an empty query holds everything.
pub fn holds(text: &str, query: &str) -> bool {
    query.is_empty() || text.to_lowercase().contains(query)
}

/// Whether the messages are searched for this query (a query of two characters or more).
pub fn searches_messages(query: &str) -> bool {
    query.chars().count() >= SEARCH_MIN_CHARS
}

#[cfg(test)]
mod tests {
    use super::{holds, query, searches_messages};

    #[test]
    fn the_query_ignores_case_and_surrounding_spaces() {
        let q = query("  Plano  ");
        assert_eq!(q, "plano");
        assert!(holds("Plano de viagem", &q));
        assert!(!holds("Agenda", &q));
        assert!(holds("Agenda", ""), "nothing typed holds every name");
    }

    #[test]
    fn messages_are_searched_from_two_characters() {
        assert!(!searches_messages(&query(" a ")));
        assert!(searches_messages(&query("ab")));
        assert!(searches_messages("çã"), "characters, not bytes");
    }
}
