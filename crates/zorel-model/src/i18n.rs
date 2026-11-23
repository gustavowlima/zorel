// Interface text (spec 019): the catalog is packages/i18n, exported to locales/<lang>.json by `bun run i18n:native`.
// t!("key") for a text, tn("key", n) for a plural; `bun run check:i18n` fails on a key the catalog lacks (rust-i18n
// would otherwise show the key itself).

/// The system's language when Zorel has it, else English (packages/i18n: a Portuguese system gets pt-BR).
pub fn init() {
    set(&crate::prefs::Prefs::load().language);
}

/// Sets the interface language: "en", "pt-BR", or the system's ("system", empty). Texts change on the next paint.
pub fn set(pref: &str) {
    let lang = match pref {
        "en" | "pt-BR" => pref.to_string(),
        _ => {
            let system = sys_locale::get_locale().unwrap_or_default().to_lowercase();
            if system.starts_with("pt") {
                "pt-BR".into()
            } else {
                "en".into()
            }
        }
    };
    rust_i18n::set_locale(&lang);
}

/// A phrase the server sent (its catalog key and values): the text in the current language, with each `%{name}` filled.
pub fn phrase(key: &str, params: &[(String, String)]) -> String {
    let mut text = rust_i18n::t!(key).into_owned();
    for (name, value) in params {
        text = text.replace(&format!("%{{{name}}}"), value);
    }
    text
}

/// A plural message: `{one, other}` in the catalog, picked by the current language's rules, `%{count}` filled.
pub fn tn(key: &str, count: i64) -> String {
    let locale = rust_i18n::locale();
    let one = if &*locale == "pt-BR" {
        count.unsigned_abs() <= 1
    } else {
        count.unsigned_abs() == 1
    };
    let text = rust_i18n::t!(format!("{key}.{}", if one { "one" } else { "other" }), count = count);
    text.into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plurals_follow_the_language() {
        rust_i18n::set_locale("en");
        assert_eq!(tn("inbox.waiting", 1), "1 waiting · the rest goes on by itself");
        assert_eq!(tn("inbox.waiting", 3), "3 waiting · the rest goes on by itself");
        rust_i18n::set_locale("pt-BR");
        assert_eq!(tn("inbox.waiting", 2), "2 esperando · o resto segue sozinho");
        assert_eq!(rust_i18n::t!("app.starting"), "Iniciando o Zorel…");
        rust_i18n::set_locale("en");
    }
}
