// What a select's search finds (apps/desktop ui/select.rs): a typed query against an option's label and its extra keys
// (a time zone's region and UTC offset, an agent's provider), ignoring case and accents, so "sao" finds "São Paulo" and
// "bogota" finds "Bogotá". The match's place in the label comes back, so the view can mark the part that matched.
// Settings' search (apps/desktop screens/settings/search.rs) ranks a setting's title and description with `rank`, and
// shows a late match in a description with `snippet`.
use std::ops::Range;

use icu_normalizer::DecomposingNormalizerBorrowed;

/// Lowercase with the accents taken off: "São Paulo" → "sao paulo".
pub fn fold(text: &str) -> String {
    folded(text).0
}

/// The folded text, and for each of its bytes the byte in `text` it came from (so a range found in the folded text maps
/// back to the original).
fn folded(text: &str) -> (String, Vec<usize>) {
    let nfd = DecomposingNormalizerBorrowed::new_nfd();
    let (mut out, mut from) = (String::with_capacity(text.len()), Vec::with_capacity(text.len()));
    for (at, c) in text.char_indices() {
        if c.is_ascii() {
            out.push(c.to_ascii_lowercase());
            from.push(at);
            continue;
        }
        for base in nfd.normalize_iter(std::iter::once(c)).filter(|d| !is_mark(*d)) {
            for lower in base.to_lowercase() {
                let len = out.len();
                out.push(lower);
                from.extend(std::iter::repeat_n(at, out.len() - len));
            }
        }
    }
    (out, from)
}

/// A combining mark (the accents NFD splits off a letter).
fn is_mark(c: char) -> bool {
    matches!(c, '\u{0300}'..='\u{036F}' | '\u{1AB0}'..='\u{1AFF}' | '\u{1DC0}'..='\u{1DFF}' | '\u{20D0}'..='\u{20FF}' | '\u{FE20}'..='\u{FE2F}')
}

/// Whether an option matches what is typed, and where in its label (a byte range of `label`) when the label holds it.
/// An empty query matches everything, marking nothing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Hit {
    pub in_label: Option<Range<usize>>,
}

/// The option with `label` and extra `keys` against `query`: None when neither holds it.
pub fn hit<K: AsRef<str>>(label: &str, keys: &[K], query: &str) -> Option<Hit> {
    let q = fold(query.trim());
    if q.is_empty() {
        return Some(Hit { in_label: None });
    }
    if let Some((range, _)) = locate(label, &q) {
        return Some(Hit { in_label: Some(range) });
    }
    keys.iter()
        .any(|k| fold(k.as_ref()).contains(&q))
        .then_some(Hit { in_label: None })
}

/// Where the folded query `q` sits in `text` (a byte range of `text`), and whether it starts a word there. A match at a
/// word's start wins over an earlier one inside a word ("tom" in "atom, tomada" marks "tomada").
fn locate(text: &str, q: &str) -> Option<(Range<usize>, bool)> {
    let (folded, from) = folded(text);
    let mut inside = None;
    for (start, _) in folded.match_indices(q) {
        let end = start + q.len();
        // The original bytes from the first matched one to the end of the last matched character.
        let last = from[end - 1];
        let last_len = text[last..].chars().next().map_or(0, char::len_utf8);
        let range = from[start]..last + last_len;
        if folded[..start].chars().next_back().is_none_or(|c| !c.is_alphanumeric()) {
            return Some((range, true));
        }
        inside.get_or_insert((range, false));
    }
    inside
}

/// A setting (or anything with a title and a line under it) found by what is typed: where in each the match is, and its
/// rank, higher first: a title above a description, and a word's start above its middle.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Found {
    pub in_title: Option<Range<usize>>,
    pub in_hint: Option<Range<usize>>,
    pub rank: u8,
}

/// `title` and `hint` against `query`, ignoring case and accents: None when neither holds it, or nothing is typed.
pub fn rank(title: &str, hint: &str, query: &str) -> Option<Found> {
    let q = fold(query.trim());
    if q.is_empty() {
        return None;
    }
    let in_title = locate(title, &q);
    let in_hint = locate(hint, &q);
    let rank = match (&in_title, &in_hint) {
        (Some((_, true)), _) => 4,
        (Some(_), _) => 3,
        (None, Some((_, true))) => 2,
        (None, Some(_)) => 1,
        (None, None) => return None,
    };
    Some(Found {
        in_title: in_title.map(|(r, _)| r),
        in_hint: in_hint.map(|(r, _)| r),
        rank,
    })
}

/// One line of `text` that shows `range`: when the match starts past `lead` bytes, the line starts at a word a little
/// before it, after "…". The range comes back moved to the line.
pub fn snippet(text: &str, range: Range<usize>, lead: usize) -> (String, Range<usize>) {
    if range.start <= lead {
        return (text.to_string(), range);
    }
    let back = text.floor_char_boundary(range.start.saturating_sub(lead / 2));
    // From the start of the first word after `back` (the match's own start when there is none).
    let from = text[back..range.start]
        .find(char::is_whitespace)
        .map_or(range.start, |i| {
            let at = back + i;
            at + text[at..].chars().next().map_or(1, char::len_utf8)
        });
    let shown = format!("…{}", &text[from..]);
    let shift = "…".len();
    (shown, range.start - from + shift..range.end - from + shift)
}

/// The next highlight among `count` rows when the arrows move it (`down`), wrapping; the first (or last) when none is lit.
pub fn step(at: Option<usize>, count: usize, down: bool) -> Option<usize> {
    let last = count.checked_sub(1)?;
    Some(match (at, down) {
        (None, true) => 0,
        (None, false) => last,
        (Some(i), true) => (i + 1) % count,
        (Some(i), false) => (i + last) % count,
    })
}

#[cfg(test)]
mod tests {
    use super::{Found, Hit, fold, hit, rank, snippet, step};

    const NONE: [&str; 0] = [];

    #[test]
    fn folding_drops_case_and_accents() {
        assert_eq!(fold("São Paulo"), "sao paulo");
        assert_eq!(fold("Bogotá"), "bogota");
        assert_eq!(fold("ÇÉÏÕ"), "ceio");
    }

    #[test]
    fn an_unaccented_query_finds_the_accented_label_and_marks_it() {
        let label = "São Paulo";
        let found = hit(label, &NONE, "sao").expect("a match");
        assert_eq!(&label[found.in_label.expect("in the label")], "São");
        let found = hit("Bogotá", &NONE, "  BOGOTA ").expect("a match");
        assert_eq!(found.in_label, Some(0.."Bogotá".len()));
    }

    #[test]
    fn the_keys_match_too_without_marking_the_label() {
        let keys = ["America", "UTC-03:00"];
        assert_eq!(hit("Fortaleza", &keys, "utc-03"), Some(Hit { in_label: None }));
        assert_eq!(hit("Fortaleza", &keys, "améri"), Some(Hit { in_label: None }));
        assert_eq!(hit("Fortaleza", &keys, "europe"), None);
    }

    #[test]
    fn an_empty_query_matches_all() {
        assert_eq!(hit("Anything", &NONE, "   "), Some(Hit { in_label: None }));
    }

    #[test]
    fn the_arrows_wrap() {
        assert_eq!(step(None, 3, true), Some(0));
        assert_eq!(step(None, 3, false), Some(2));
        assert_eq!(step(Some(2), 3, true), Some(0));
        assert_eq!(step(Some(0), 3, false), Some(2));
        assert_eq!(step(Some(0), 0, true), None);
    }

    #[test]
    fn a_title_ranks_above_a_description_and_a_word_start_above_its_middle() {
        let title = rank(
            "Manter este computador ativo",
            "Enquanto estiver na tomada, ele não entra em repouso",
            "TOMADA",
        )
        .expect("the description holds it");
        assert_eq!(title.rank, 2, "a word start in the description");
        assert_eq!(title.in_title, None);
        assert!(title.in_hint.is_some());
        assert_eq!(rank("Notificações", "", "notifica").map(|f| f.rank), Some(4));
        assert_eq!(rank("Desktop notifications", "", "otif").map(|f| f.rank), Some(3));
        assert_eq!(rank("Language", "Pick one", "ick").map(|f| f.rank), Some(1));
        assert_eq!(rank("Language", "", "zzz"), None);
        assert_eq!(rank("Language", "", "  "), None, "nothing typed finds nothing");
    }

    #[test]
    fn a_word_start_is_marked_before_an_earlier_match_inside_a_word() {
        let hint = "atom, tomada";
        let found: Found = rank("", hint, "tom").expect("found");
        assert_eq!(&hint[found.in_hint.clone().expect("in the hint")], "tom");
        assert_eq!(found.in_hint, Some(6..9));
        let accented = "Ação rápida";
        let found = rank(accented, "", "rapida").expect("found");
        assert_eq!(&accented[found.in_title.expect("in the title")], "rápida");
    }

    #[test]
    fn a_snippet_starts_near_a_late_match() {
        let text = "Enquanto estiver ligado na energia, ele não entra em repouso quando ocioso";
        let at = text.find("repouso").expect("in the text");
        let (line, range) = snippet(text, at..at + "repouso".len(), 24);
        assert!(line.starts_with('…'));
        assert_eq!(&line[range], "repouso");
        let (line, range) = snippet("short text", 0..5, 24);
        assert_eq!((line.as_str(), range), ("short text", 0..5));
    }
}
