// The first run's rules (spec 015, the approved "first time in Zorel" prototype): which first agent the person's own
// words make (a keyword table, no model call), and what each trust level lets that agent do without asking. Both are
// pure so the first run can assemble the agent live as the person types, and the tests pin them.
use crate::search::fold;

/// A first agent the first run can make: its name, the hue it is drawn in, the words that call it, and what it is told.
/// The role and the three "what it does" lines are interface text (`firstRun.agents.<key>.*`); the instructions are
/// model-facing, so they are English and never force a reply language.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Template {
    pub key: &'static str,
    pub name: &'static str,
    /// The agent hue it is drawn in during the first run (ui/face `hue`).
    pub tone: usize,
    /// Word starts (accent- and case-folded) that pick it.
    pub keywords: &'static [&'static str],
    pub instructions: &'static str,
}

impl Template {
    /// Its role, in the interface's language.
    pub fn role(&self) -> String {
        rust_i18n::t!(format!("firstRun.agents.{}.role", self.key)).into_owned()
    }

    /// The three things it does, in the interface's language.
    pub fn does(&self) -> [String; 3] {
        [1, 2, 3].map(|n| rust_i18n::t!(format!("firstRun.agents.{}.does{n}", self.key)).into_owned())
    }
}

/// In order: the first template with a matching word wins.
pub const TEMPLATES: [Template; 6] = [
    Template {
        key: "support",
        name: "Duda",
        tone: 5,
        keywords: &[
            "client", "suporte", "atend", "respond", "customer", "support", "answer", "reply", "repl",
        ],
        instructions: "You look after my customers. Draft replies that are ready to send, in the voice of my business. When a reply needs a fact you don't have, ask me instead of guessing. Learn how we talk to customers from what I correct.",
    },
    Template {
        key: "week",
        name: "Lia",
        tone: 0,
        keywords: &[
            "seman", "agenda", "tarefa", "organiz", "week", "schedul", "calendar", "task",
        ],
        instructions: "You organise my week. Build the week from what I tell you, keep track of what can't slip and remind me before it does. Ask when a priority or a date is unclear.",
    },
    Template {
        key: "research",
        name: "Iris",
        tone: 1,
        keywords: &[
            "pesquis", "resum", "noticia", "estud", "research", "summar", "news", "study", "read",
        ],
        instructions: "You research and summarise for me. Read the sources yourself, summarise in short points with links to where each point came from, and say plainly when you found nothing reliable.",
    },
    Template {
        key: "writing",
        name: "Nina",
        tone: 2,
        keywords: &[
            "escrev", "email", "mail", "post", "texto", "redac", "write", "writing", "text", "copy",
        ],
        instructions: "You write in my voice. Deliver drafts that are ready to use and adjust the tone to what I ask. Ask who a text is for when it isn't clear.",
    },
    Template {
        key: "numbers",
        name: "Téo",
        tone: 3,
        keywords: &[
            "planilh",
            "numer",
            "financ",
            "dados",
            "spreadsheet",
            "sheet",
            "number",
            "data",
            "budget",
        ],
        instructions: "You look after my numbers. Build formulas and tables, explain what the numbers say in plain words, and check with me before changing anything that already exists.",
    },
    Template {
        key: "code",
        name: "Leo",
        tone: 1,
        keywords: &["codig", "program", "bug", "app", "site", "code", "coding", "develop"],
        instructions: "You program with me. Read the project before changing it, write and run the tests, and ask before publishing, deploying or pushing anything.",
    },
];

/// The template for words that call none of the others.
pub const GENERAL: Template = Template {
    key: "general",
    name: "Bia",
    tone: 4,
    keywords: &[],
    instructions: "You help me with whatever I ask. Understand the request first, ask when something important is unclear, keep answers short, and tell me what you did.",
};

/// The first agent the person's words make: the first template one of whose keywords starts a word of theirs; any
/// other words longer than three letters make the general assistant; fewer make none yet.
pub fn template_for(text: &str) -> Option<Template> {
    let folded = fold(text);
    let words: Vec<&str> = folded
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();
    TEMPLATES
        .into_iter()
        .find(|t| t.keywords.iter().any(|k| words.iter().any(|w| w.starts_with(k))))
        .or_else(|| (text.trim().chars().count() > 3).then_some(GENERAL))
}

/// The suggestion pills under the question, in order: each picks its own template (`firstRun.suggestions.<key>`).
pub const SUGGESTIONS: [&str; 6] = ["support", "week", "research", "writing", "numbers", "code"];

/// How much the first agent may do without asking: the engine's access levels (apps/server/src/engines/policy.ts).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Trust {
    /// "ask": reads in its folder; every edit and command waits for the person.
    Ask,
    /// "workspace": edits in its folder and runs commands that don't destroy, publish or go online.
    #[default]
    Workspace,
    /// "full": everything.
    Full,
}

impl Trust {
    pub const ALL: [Trust; 3] = [Trust::Ask, Trust::Workspace, Trust::Full];

    /// The access the engine stores.
    pub fn access(self) -> &'static str {
        match self {
            Trust::Ask => "ask",
            Trust::Workspace => "workspace",
            Trust::Full => "full",
        }
    }

    /// The label's key under `firstRun.trust.*`.
    pub fn key(self) -> &'static str {
        match self {
            Trust::Ask => "ask",
            Trust::Workspace => "workspace",
            Trust::Full => "full",
        }
    }
}

/// What a level's grid lists, each true to policy.ts (`decideRead`, `decideEdit`, `decideCommand`).
pub const RULES: [&str; 6] = [
    "readFolder",
    "editFolder",
    "runCommands",
    "readOutside",
    "editOutside",
    "riskyCommands",
];

/// For each of `RULES`: done without asking (true) or asked first (false).
pub fn consequences(level: Trust) -> [(&'static str, bool); 6] {
    let allowed = |rule: &str| match (level, rule) {
        (Trust::Full, _) => true,
        // decideRead: inside the folder, any level reads without asking.
        (_, "readFolder") => true,
        // decideEdit / decideCommand: workspace edits inside and runs what isn't RISKY.
        (Trust::Workspace, "editFolder" | "runCommands") => true,
        _ => false,
    };
    RULES.map(|rule| (rule, allowed(rule)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_pick_the_first_matching_template_in_either_language() {
        let name = |text: &str| template_for(text).map(|t| t.name);
        assert_eq!(name("responder meus clientes mais rápido"), Some("Duda"));
        assert_eq!(name("Answer my customers"), Some("Duda"));
        assert_eq!(name("organizar a SEMANA"), Some("Lia"));
        assert_eq!(name("Pesquisar notícias"), Some("Iris"));
        assert_eq!(name("escrever e-mails"), Some("Nina"));
        assert_eq!(name("cuidar das finanças"), Some("Téo"));
        assert_eq!(name("consertar um bug no código"), Some("Leo"));
        assert_eq!(name("fix the app"), Some("Leo"));
    }

    #[test]
    fn a_keyword_must_start_a_word() {
        // "app" inside "whatsapp" is not the coder: the words are free text, so the general assistant.
        assert_eq!(template_for("meu whatsapp").map(|t| t.name), Some("Bia"));
    }

    #[test]
    fn free_text_makes_the_general_assistant_and_too_little_makes_none() {
        assert_eq!(template_for("cuidar do jardim"), Some(GENERAL));
        assert_eq!(template_for("  oi "), None);
        assert_eq!(template_for(""), None);
    }

    #[test]
    fn every_suggestion_picks_its_own_template_in_both_languages() {
        for lang in ["en", "pt-BR"] {
            for key in SUGGESTIONS {
                let label = rust_i18n::t!(format!("firstRun.suggestions.{key}"), locale = lang);
                assert_eq!(template_for(&label).map(|t| t.key), Some(key), "{lang}: {label}");
            }
        }
    }

    #[test]
    fn every_template_has_its_texts_and_english_instructions() {
        for t in TEMPLATES.iter().chain([&GENERAL]) {
            for part in ["role", "does1", "does2", "does3"] {
                let key = format!("firstRun.agents.{}.{part}", t.key);
                for lang in ["en", "pt-BR"] {
                    assert_ne!(rust_i18n::t!(key.as_str(), locale = lang), key, "{lang} lacks {key}");
                }
            }
            assert!(t.instructions.is_ascii(), "{} is told in English", t.name);
        }
    }

    #[test]
    fn the_levels_say_what_the_engine_policy_does() {
        let allowed = |level| {
            consequences(level)
                .iter()
                .filter(|(_, ok)| *ok)
                .map(|(r, _)| *r)
                .collect::<Vec<_>>()
        };
        assert_eq!(allowed(Trust::Ask), ["readFolder"]);
        assert_eq!(allowed(Trust::Workspace), ["readFolder", "editFolder", "runCommands"]);
        assert_eq!(allowed(Trust::Full).len(), RULES.len());
        assert_eq!(
            Trust::default(),
            Trust::Workspace,
            "day to day on its own is the suggested level"
        );
        assert_eq!(Trust::ALL.map(Trust::access), ["ask", "workspace", "full"]);
    }
}
