// What a file is, from its name (as Zed's file icons and language picker): the icon its row and tab show, the
// language the editor highlights it as. Lookup tables, one per question; a special file name wins over the extension.
// The icon is the format's own coloured mark (assets/filetypes, from Symbols, MIT) when the kind has one,
// else Lucide's file glyph, monochrome, in the muted tone.
use gpui_kit::{assets::IconName, prelude::*, *};

use crate::ui::icon::icon as glyph;

/// A name or extension, its Lucide fallback icon, its coloured mark (a file stem in assets/filetypes), and the
/// highlighter's language with its name (None: plain text).
type Kind = (
    &'static str,
    IconName,
    Option<&'static str>,
    Option<(&'static str, &'static str)>,
);

/// Whole file names that say more than their extension.
const NAMES: &[Kind] = &[
    ("dockerfile", IconName::FileBox, Some("docker"), None),
    ("makefile", IconName::FileTerminal, None, Some(("make", "Makefile"))),
    ("license", IconName::FileBadge, Some("license"), None),
    (
        "license.md",
        IconName::FileBadge,
        Some("license"),
        Some(("markdown", "Markdown")),
    ),
    (
        "readme.md",
        IconName::FileText,
        Some("readme"),
        Some(("markdown", "Markdown")),
    ),
    (".gitignore", IconName::FileCog, Some("git"), None),
    (".gitattributes", IconName::FileCog, Some("git"), None),
    (".editorconfig", IconName::FileCog, Some("editorconfig"), None),
    (".env", IconName::FileKey, Some("gear"), None),
    (
        "package.json",
        IconName::FileBraces,
        Some("node"),
        Some(("json", "JSON")),
    ),
    (
        "tsconfig.json",
        IconName::FileCog,
        Some("tsconfig"),
        Some(("json", "JSON")),
    ),
    ("cargo.toml", IconName::FileCog, Some("gear"), Some(("toml", "TOML"))),
    ("cargo.lock", IconName::FileLock, Some("lock"), Some(("toml", "TOML"))),
    ("bun.lock", IconName::FileLock, Some("bun"), None),
    (
        "package-lock.json",
        IconName::FileLock,
        Some("lock"),
        Some(("json", "JSON")),
    ),
    ("yarn.lock", IconName::FileLock, Some("lock"), None),
    (
        "pnpm-lock.yaml",
        IconName::FileLock,
        Some("lock"),
        Some(("yaml", "YAML")),
    ),
];

/// By extension: the icon, and the highlighter's language with its name (None: plain text).
const EXTENSIONS: &[Kind] = &[
    ("rs", IconName::FileCode, Some("rust"), Some(("rust", "Rust"))),
    ("ts", IconName::FileCode, Some("ts"), Some(("typescript", "TypeScript"))),
    (
        "mts",
        IconName::FileCode,
        Some("ts"),
        Some(("typescript", "TypeScript")),
    ),
    (
        "cts",
        IconName::FileCode,
        Some("ts"),
        Some(("typescript", "TypeScript")),
    ),
    ("tsx", IconName::FileCode, Some("react-ts"), Some(("tsx", "TSX"))),
    ("js", IconName::FileCode, Some("js"), Some(("javascript", "JavaScript"))),
    (
        "mjs",
        IconName::FileCode,
        Some("js"),
        Some(("javascript", "JavaScript")),
    ),
    (
        "cjs",
        IconName::FileCode,
        Some("js"),
        Some(("javascript", "JavaScript")),
    ),
    (
        "jsx",
        IconName::FileCode,
        Some("react"),
        Some(("javascript", "JavaScript")),
    ),
    ("py", IconName::FileCode, Some("python"), Some(("python", "Python"))),
    ("pyi", IconName::FileCode, Some("python"), Some(("python", "Python"))),
    ("go", IconName::FileCode, Some("go"), Some(("go", "Go"))),
    ("java", IconName::FileCode, Some("java"), Some(("java", "Java"))),
    ("c", IconName::FileCode, Some("c"), Some(("c", "C"))),
    ("h", IconName::FileCode, Some("h"), Some(("c", "C"))),
    ("cc", IconName::FileCode, Some("cplus"), Some(("cpp", "C++"))),
    ("cpp", IconName::FileCode, Some("cplus"), Some(("cpp", "C++"))),
    ("hpp", IconName::FileCode, Some("cplus"), Some(("cpp", "C++"))),
    ("html", IconName::FileCode, Some("code-orange"), Some(("html", "HTML"))),
    ("htm", IconName::FileCode, Some("code-orange"), Some(("html", "HTML"))),
    ("css", IconName::FileCode, Some("brackets-purple"), Some(("css", "CSS"))),
    ("scss", IconName::FileCode, Some("sass"), Some(("css", "SCSS"))),
    ("sql", IconName::FileCode, Some("database"), Some(("sql", "SQL"))),
    ("rb", IconName::FileCode, Some("ruby"), None),
    ("php", IconName::FileCode, Some("php"), None),
    ("swift", IconName::FileCode, Some("swift"), None),
    ("kt", IconName::FileCode, Some("kotlin"), None),
    ("cs", IconName::FileCode, Some("csharp"), None),
    ("lua", IconName::FileCode, Some("lua"), None),
    ("zig", IconName::FileCode, Some("zig"), None),
    ("ex", IconName::FileCode, Some("elixir"), None),
    ("exs", IconName::FileCode, Some("elixir"), None),
    ("vue", IconName::FileCode, Some("vue"), None),
    ("svelte", IconName::FileCode, Some("svelte"), None),
    (
        "json",
        IconName::FileBraces,
        Some("brackets-yellow"),
        Some(("json", "JSON")),
    ),
    (
        "jsonc",
        IconName::FileBraces,
        Some("brackets-yellow"),
        Some(("json", "JSON")),
    ),
    (
        "md",
        IconName::FileText,
        Some("markdown"),
        Some(("markdown", "Markdown")),
    ),
    (
        "mdx",
        IconName::FileText,
        Some("markdown"),
        Some(("markdown", "Markdown")),
    ),
    ("txt", IconName::FileText, Some("text"), None),
    ("rst", IconName::FileText, Some("text"), None),
    ("toml", IconName::FileCog, Some("gear"), Some(("toml", "TOML"))),
    ("yaml", IconName::FileCog, Some("yaml"), Some(("yaml", "YAML"))),
    ("yml", IconName::FileCog, Some("yaml"), Some(("yaml", "YAML"))),
    ("ini", IconName::FileCog, Some("gear"), None),
    ("conf", IconName::FileCog, Some("gear"), None),
    ("sh", IconName::FileTerminal, Some("shell"), Some(("bash", "Shell"))),
    ("bash", IconName::FileTerminal, Some("shell"), Some(("bash", "Shell"))),
    ("zsh", IconName::FileTerminal, Some("shell"), Some(("bash", "Shell"))),
    ("fish", IconName::FileTerminal, Some("shell"), None),
    ("ps1", IconName::FileTerminal, Some("shell"), None),
    ("diff", IconName::FileDiff, Some("patch"), Some(("diff", "Diff"))),
    ("patch", IconName::FileDiff, Some("patch"), Some(("diff", "Diff"))),
    ("lock", IconName::FileLock, Some("lock"), None),
    ("pem", IconName::FileKey, None, None),
    ("key", IconName::FileKey, None, None),
    ("crt", IconName::FileKey, Some("license"), None),
    ("csv", IconName::FileSpreadsheet, Some("csv"), None),
    ("tsv", IconName::FileSpreadsheet, Some("csv"), None),
    ("xlsx", IconName::FileSpreadsheet, Some("csv"), None),
    ("png", IconName::FileImage, Some("image"), None),
    ("jpg", IconName::FileImage, Some("image"), None),
    ("jpeg", IconName::FileImage, Some("image"), None),
    ("gif", IconName::FileImage, Some("image"), None),
    ("webp", IconName::FileImage, Some("image"), None),
    ("svg", IconName::FileImage, Some("svg"), None),
    ("ico", IconName::FileImage, Some("image"), None),
    ("mp4", IconName::FileVideoCamera, Some("video"), None),
    ("mov", IconName::FileVideoCamera, Some("video"), None),
    ("mp3", IconName::FileMusic, Some("audio"), None),
    ("wav", IconName::FileMusic, Some("audio"), None),
    ("zip", IconName::FileArchive, Some("compressed"), None),
    ("gz", IconName::FileArchive, Some("compressed"), None),
    ("tar", IconName::FileArchive, Some("compressed"), None),
    ("7z", IconName::FileArchive, Some("compressed"), None),
    ("pdf", IconName::FileText, Some("pdf"), None),
];

fn entry(path: &str) -> Option<&'static Kind> {
    let name = path.rsplit('/').next().unwrap_or(path).to_lowercase();
    if let Some(e) = NAMES.iter().find(|(n, _, _, _)| *n == name) {
        return Some(e);
    }
    // ".env.local" and ".env.production" are env files too.
    if name.starts_with(".env.") {
        return NAMES.iter().find(|(n, _, _, _)| *n == ".env");
    }
    let ext = name.rsplit_once('.').map(|(_, e)| e)?;
    EXTENSIONS.iter().find(|(e, _, _, _)| *e == ext)
}

/// Every icon a file or folder row can show (the assets test checks each is bundled).
#[cfg(test)]
pub fn all_icons() -> impl Iterator<Item = IconName> {
    NAMES.iter().chain(EXTENSIONS).map(|(_, icon, _, _)| *icon).chain([
        IconName::File,
        IconName::Folder,
        IconName::FolderOpen,
    ])
}

/// The icon a file shows (a plain page when nothing is known about it).
pub fn icon(path: &str) -> IconName {
    entry(path).map_or(IconName::File, |(_, icon, _, _)| *icon)
}

/// The asset path of a file's coloured mark, when its kind has one.
pub fn mark(path: &str) -> Option<String> {
    entry(path)
        .and_then(|(_, _, m, _)| *m)
        .map(|m| format!("filetypes/{m}.svg"))
}

/// Every mark a file kind names (the assets test checks each is bundled).
#[cfg(test)]
pub fn all_marks() -> impl Iterator<Item = &'static str> {
    NAMES.iter().chain(EXTENSIONS).filter_map(|(_, _, m, _)| *m)
}

/// A file's icon, `size` px: its coloured mark, or the Lucide glyph in `muted` for a kind without one.
pub fn element(path: &str, size: f32, muted: Rgba) -> AnyElement {
    match mark(path) {
        Some(m) => crate::ui::icon::mark(m, size).into_any_element(),
        None => glyph(icon(path), size).text_color(muted).into_any_element(),
    }
}

/// The editor's language for it ("rust"), and its name ("Rust"); plain text when there is none.
pub fn language(path: &str) -> (&'static str, &'static str) {
    entry(path).and_then(|(_, _, _, l)| *l).unwrap_or(("text", "Text"))
}

#[cfg(test)]
mod tests {
    use super::{icon, language};
    use gpui_kit::assets::IconName;

    #[test]
    fn names_win_over_extensions_and_unknown_is_plain() {
        assert_eq!(language("src/main.rs"), ("rust", "Rust"));
        assert_eq!(language("web/App.TSX"), ("tsx", "TSX"));
        assert_eq!(icon("package.json"), IconName::FileBraces);
        assert_eq!(icon("Cargo.lock"), IconName::FileLock);
        assert_eq!(icon("apps/.env.local"), IconName::FileKey);
        assert_eq!(language("notes.xyz"), ("text", "Text"));
        assert_eq!(icon("Dockerfile"), IconName::FileBox);
    }

    #[test]
    fn marks_follow_the_format() {
        let m = |p| super::mark(p).unwrap();
        assert_eq!(m("src/a.ts"), "filetypes/ts.svg");
        assert_eq!(m("a.json"), "filetypes/brackets-yellow.svg");
        assert_eq!(m("README.md"), "filetypes/readme.svg");
        assert_eq!(m("notes.md"), "filetypes/markdown.svg");
        assert_eq!(m("lib.rs"), "filetypes/rust.svg");
        assert_eq!(m(".env.local"), "filetypes/gear.svg");
        assert_eq!(m("Cargo.lock"), "filetypes/lock.svg");
        assert_eq!(super::mark("notes.xyz"), None);
    }
}
