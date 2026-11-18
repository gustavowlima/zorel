// Links in a shell's output (the web app's src/features/shell.tsx): a URL opens in the browser; a path a tool printed
// ("src/a.ts", "./x.md:12", "/abs/file.json:3:4") opens the file in its app, without its line and column. The rules
// are the web's path pattern, matched by hand (no regex dependency): a path starts where no path character comes
// before it, its last dot-extension is 1 to 8 letters or digits, and no word character or slash follows it.
use std::ops::Range;

/// Where a link goes.
#[derive(Clone, Debug, PartialEq)]
pub enum Target {
    /// An http or https address, as printed.
    Url(String),
    /// A path relative to the chat's folder, or absolute; the engine opens it in the computer's app.
    File(String),
}

/// A link in one line: the character range it covers, and its target.
#[derive(Clone, Debug, PartialEq)]
pub struct Link {
    pub at: Range<usize>,
    pub target: Target,
}

/// Characters a URL may not contain (the web's link addon stops at them).
const URL_STOPS: &[char] = &['"', '\'', '!', '*', '(', ')', '{', '}', '|', '\\', '^', '<', '>', '`'];
/// Characters a URL does not end with (punctuation after it in a sentence).
const URL_TRIM: &[char] = &[
    '"', '\'', ':', ',', '.', '!', '?', '{', '}', '|', '\\', '^', '~', '[', ']', '`', '(', ')', '<', '>', '*',
];

fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// The path pattern's `[\w@.-]`.
fn is_path_char(c: char) -> bool {
    is_word(c) || matches!(c, '@' | '.' | '-')
}

/// The length of the scheme prefix ("http://", "https://") when a URL starts at `i`.
fn scheme_at(chars: &[char], i: usize) -> Option<usize> {
    let head: String = chars[i..chars.len().min(i + 8)]
        .iter()
        .collect::<String>()
        .to_ascii_lowercase();
    if head.starts_with("https://") {
        Some(8)
    } else if head.starts_with("http://") {
        Some(7)
    } else {
        None
    }
}

/// Where a URL starting at `i` ends (exclusive), trailing punctuation left out; None when nothing follows its scheme.
fn url_end(chars: &[char], i: usize, scheme: usize) -> Option<usize> {
    let mut end = i;
    while end < chars.len() && !chars[end].is_whitespace() && !URL_STOPS.contains(&chars[end]) {
        end += 1;
    }
    while end > i && URL_TRIM.contains(&chars[end - 1]) {
        end -= 1;
    }
    (end > i + scheme).then_some(end)
}

/// The end of a run of digits starting at `i` (None: no digit there).
fn digits_at(chars: &[char], i: usize) -> Option<usize> {
    let mut end = i;
    while end < chars.len() && chars[end].is_ascii_digit() {
        end += 1;
    }
    (end > i).then_some(end)
}

/// A path starting at `i`: (the path's end without its line and column, the link's end with them), when one matches.
fn path_at(chars: &[char], i: usize) -> Option<(usize, usize)> {
    let n = chars.len();
    // (?<![\w@./-]): no path character or slash right before the start.
    if i > 0 && (is_path_char(chars[i - 1]) || chars[i - 1] == '/') {
        return None;
    }
    let mut p = i;
    // The optional prefix: "./", "../" or "/".
    if p + 1 < n && chars[p] == '.' && chars[p + 1] == '/' {
        p += 2;
    } else if p + 2 < n && chars[p] == '.' && chars[p + 1] == '.' && chars[p + 2] == '/' {
        p += 3;
    } else if p < n && chars[p] == '/' {
        p += 1;
    }
    // The folders: runs of path characters, each closed by a slash.
    loop {
        let mut run = p;
        while run < n && is_path_char(chars[run]) {
            run += 1;
        }
        if run > p && run < n && chars[run] == '/' {
            p = run + 1;
        } else {
            break;
        }
    }
    // The name starts with a word character, "@" or "-".
    if p >= n || !(is_word(chars[p]) || matches!(chars[p], '@' | '-')) {
        return None;
    }
    let mut run_end = p;
    while run_end < n && is_path_char(chars[run_end]) {
        run_end += 1;
    }
    // The last dot that fits wins, as the greedy pattern backtracks to it.
    for dot in (p + 1..run_end).rev().filter(|&d| chars[d] == '.') {
        let ext_start = dot + 1;
        let mut ext_end = ext_start;
        while ext_end < n && chars[ext_end].is_ascii_alphanumeric() {
            ext_end += 1;
        }
        let len = ext_end - ext_start;
        if len == 0 || len > 8 {
            continue;
        }
        // The optional ":line" and ":line:column", the longest first, then the shorter ends, then none.
        let mut ends = Vec::new();
        if ext_end < n
            && chars[ext_end] == ':'
            && let Some(line_end) = digits_at(chars, ext_end + 1)
        {
            if line_end < n
                && chars[line_end] == ':'
                && let Some(column_end) = digits_at(chars, line_end + 1)
            {
                ends.push(column_end);
            }
            ends.push(line_end);
        }
        ends.push(ext_end);
        // (?![\w/]): the link ends where no word character or slash follows.
        let fits = |end: usize| !(end < n && (is_word(chars[end]) || chars[end] == '/'));
        if let Some(&end) = ends.iter().find(|&&end| fits(end)) {
            return Some((ext_end, end));
        }
    }
    None
}

/// Every link in one line of output, in order: the URLs, then the paths outside them.
pub fn find(line: &str) -> Vec<Link> {
    let chars: Vec<char> = line.chars().collect();
    let mut out: Vec<Link> = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        match scheme_at(&chars, i).and_then(|scheme| url_end(&chars, i, scheme)) {
            Some(end) => {
                out.push(Link {
                    at: i..end,
                    target: Target::Url(chars[i..end].iter().collect()),
                });
                i = end;
            }
            None => i += 1,
        }
    }
    let urls = out.clone();
    let mut i = 0;
    while i < chars.len() {
        match path_at(&chars, i) {
            Some((path_end, link_end)) if !urls.iter().any(|u| i < u.at.end && u.at.start < link_end) => {
                out.push(Link {
                    at: i..link_end,
                    target: Target::File(chars[i..path_end].iter().collect()),
                });
                i = link_end;
            }
            _ => i += 1,
        }
    }
    out.sort_by_key(|l| l.at.start);
    out
}

#[cfg(test)]
mod tests {
    use super::{Link, Target, find};

    fn text(line: &str, link: &Link) -> String {
        line.chars().skip(link.at.start).take(link.at.len()).collect()
    }

    #[test]
    fn a_path_with_its_line_opens_the_file_without_the_line() {
        let line = "error at src/a.ts:12 and ./x.md:3:4.";
        let links = find(line);
        assert_eq!(links.len(), 2);
        assert_eq!(text(line, &links[0]), "src/a.ts:12");
        assert_eq!(links[0].target, Target::File("src/a.ts".into()));
        assert_eq!(
            text(line, &links[1]),
            "./x.md:3:4",
            "the trailing dot is not part of it"
        );
        assert_eq!(links[1].target, Target::File("./x.md".into()));
    }

    #[test]
    fn a_url_is_a_link_and_the_paths_inside_it_are_not() {
        let links = find("open http://localhost:3000/src/app.ts now");
        assert_eq!(links.len(), 1, "one link: the address");
        assert_eq!(links[0].target, Target::Url("http://localhost:3000/src/app.ts".into()));
    }

    #[test]
    fn a_url_loses_the_punctuation_after_it() {
        let links = find("see (https://x.dev/docs).");
        assert_eq!(links[0].target, Target::Url("https://x.dev/docs".into()));
        assert_eq!(links[0].at, 5..23);
    }

    #[test]
    fn words_without_an_extension_and_odd_extensions_are_not_paths() {
        assert!(find("plain words, a_b and a.b_c here").is_empty());
        assert!(
            find("a.verylongextension").is_empty(),
            "an extension over eight letters is no path"
        );
        assert!(find("https://").is_empty(), "a scheme alone is no link");
    }

    #[test]
    fn an_absolute_path_keeps_its_slash_and_drops_the_column() {
        let line = "/abs/file.json:3:4";
        let links = find(line);
        assert_eq!(links[0].target, Target::File("/abs/file.json".into()));
        assert_eq!(text(line, &links[0]), line);
    }
}
