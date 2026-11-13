// What a file is, from its name (as Zed's file icons and language picker): the icon its row and tab show, the
// language the editor highlights it as, and the language's name for the editor's head. Lookup tables, one per question;
// a special file name wins over the extension. Icons are Lucide's file glyphs, monochrome, in the muted tone.
use gpui_kit::assets::IconName;

/// A name or extension, its icon, and the highlighter's language with its name (None: plain text).
type Kind = (&'static str, IconName, Option<(&'static str, &'static str)>);

/// Whole file names that say more than their extension.
const NAMES: &[Kind] = &[
    ("dockerfile", IconName::FileBox, None),
    ("makefile", IconName::FileTerminal, Some(("make", "Makefile"))),
    ("license", IconName::FileBadge, None),
    ("license.md", IconName::FileBadge, Some(("markdown", "Markdown"))),
    ("readme.md", IconName::FileText, Some(("markdown", "Markdown"))),
    (".gitignore", IconName::FileCog, None),
    (".gitattributes", IconName::FileCog, None),
    (".editorconfig", IconName::FileCog, None),
    (".env", IconName::FileKey, None),
    ("package.json", IconName::FileBraces, Some(("json", "JSON"))),
    ("tsconfig.json", IconName::FileCog, Some(("json", "JSON"))),
    ("cargo.toml", IconName::FileCog, Some(("toml", "TOML"))),
    ("cargo.lock", IconName::FileLock, Some(("toml", "TOML"))),
    ("bun.lock", IconName::FileLock, None),
    ("package-lock.json", IconName::FileLock, Some(("json", "JSON"))),
    ("yarn.lock", IconName::FileLock, None),
    ("pnpm-lock.yaml", IconName::FileLock, Some(("yaml", "YAML"))),
];

/// By extension: the icon, and the highlighter's language with its name (None: plain text).
const EXTENSIONS: &[Kind] = &[
    ("rs", IconName::FileCode, Some(("rust", "Rust"))),
    ("ts", IconName::FileCode, Some(("typescript", "TypeScript"))),
    ("mts", IconName::FileCode, Some(("typescript", "TypeScript"))),
    ("cts", IconName::FileCode, Some(("typescript", "TypeScript"))),
    ("tsx", IconName::FileCode, Some(("tsx", "TSX"))),
    ("js", IconName::FileCode, Some(("javascript", "JavaScript"))),
    ("mjs", IconName::FileCode, Some(("javascript", "JavaScript"))),
    ("cjs", IconName::FileCode, Some(("javascript", "JavaScript"))),
    ("jsx", IconName::FileCode, Some(("javascript", "JavaScript"))),
    ("py", IconName::FileCode, Some(("python", "Python"))),
    ("pyi", IconName::FileCode, Some(("python", "Python"))),
    ("go", IconName::FileCode, Some(("go", "Go"))),
    ("java", IconName::FileCode, Some(("java", "Java"))),
    ("c", IconName::FileCode, Some(("c", "C"))),
    ("h", IconName::FileCode, Some(("c", "C"))),
    ("cc", IconName::FileCode, Some(("cpp", "C++"))),
    ("cpp", IconName::FileCode, Some(("cpp", "C++"))),
    ("hpp", IconName::FileCode, Some(("cpp", "C++"))),
    ("html", IconName::FileCode, Some(("html", "HTML"))),
    ("htm", IconName::FileCode, Some(("html", "HTML"))),
    ("css", IconName::FileCode, Some(("css", "CSS"))),
    ("scss", IconName::FileCode, Some(("css", "SCSS"))),
    ("sql", IconName::FileCode, Some(("sql", "SQL"))),
    ("rb", IconName::FileCode, None),
    ("php", IconName::FileCode, None),
    ("swift", IconName::FileCode, None),
    ("kt", IconName::FileCode, None),
    ("cs", IconName::FileCode, None),
    ("lua", IconName::FileCode, None),
    ("zig", IconName::FileCode, None),
    ("ex", IconName::FileCode, None),
    ("exs", IconName::FileCode, None),
    ("vue", IconName::FileCode, None),
    ("svelte", IconName::FileCode, None),
    ("json", IconName::FileBraces, Some(("json", "JSON"))),
    ("jsonc", IconName::FileBraces, Some(("json", "JSON"))),
    ("md", IconName::FileText, Some(("markdown", "Markdown"))),
    ("mdx", IconName::FileText, Some(("markdown", "Markdown"))),
    ("txt", IconName::FileText, None),
    ("rst", IconName::FileText, None),
    ("toml", IconName::FileCog, Some(("toml", "TOML"))),
    ("yaml", IconName::FileCog, Some(("yaml", "YAML"))),
    ("yml", IconName::FileCog, Some(("yaml", "YAML"))),
    ("ini", IconName::FileCog, None),
    ("conf", IconName::FileCog, None),
    ("sh", IconName::FileTerminal, Some(("bash", "Shell"))),
    ("bash", IconName::FileTerminal, Some(("bash", "Shell"))),
    ("zsh", IconName::FileTerminal, Some(("bash", "Shell"))),
    ("fish", IconName::FileTerminal, None),
    ("ps1", IconName::FileTerminal, None),
    ("diff", IconName::FileDiff, Some(("diff", "Diff"))),
    ("patch", IconName::FileDiff, Some(("diff", "Diff"))),
    ("lock", IconName::FileLock, None),
    ("pem", IconName::FileKey, None),
    ("key", IconName::FileKey, None),
    ("crt", IconName::FileKey, None),
    ("csv", IconName::FileSpreadsheet, None),
    ("tsv", IconName::FileSpreadsheet, None),
    ("xlsx", IconName::FileSpreadsheet, None),
    ("png", IconName::FileImage, None),
    ("jpg", IconName::FileImage, None),
    ("jpeg", IconName::FileImage, None),
    ("gif", IconName::FileImage, None),
    ("webp", IconName::FileImage, None),
    ("svg", IconName::FileImage, None),
    ("ico", IconName::FileImage, None),
    ("mp4", IconName::FileVideoCamera, None),
    ("mov", IconName::FileVideoCamera, None),
    ("mp3", IconName::FileMusic, None),
    ("wav", IconName::FileMusic, None),
    ("zip", IconName::FileArchive, None),
    ("gz", IconName::FileArchive, None),
    ("tar", IconName::FileArchive, None),
    ("7z", IconName::FileArchive, None),
    ("pdf", IconName::FileText, None),
];

fn entry(path: &str) -> Option<&'static Kind> {
    let name = path.rsplit('/').next().unwrap_or(path).to_lowercase();
    if let Some(e) = NAMES.iter().find(|(n, _, _)| *n == name) {
        return Some(e);
    }
    // ".env.local" and ".env.production" are env files too.
    if name.starts_with(".env.") {
        return NAMES.iter().find(|(n, _, _)| *n == ".env");
    }
    let ext = name.rsplit_once('.').map(|(_, e)| e)?;
    EXTENSIONS.iter().find(|(e, _, _)| *e == ext)
}

/// Every icon a file or folder row can show (the assets test checks each is bundled).
#[cfg(test)]
pub fn all_icons() -> impl Iterator<Item = IconName> {
    NAMES.iter().chain(EXTENSIONS).map(|(_, icon, _)| *icon).chain([
        IconName::File,
        IconName::Folder,
        IconName::FolderOpen,
    ])
}

/// The icon a file shows (a plain page when nothing is known about it).
pub fn icon(path: &str) -> IconName {
    entry(path).map_or(IconName::File, |(_, icon, _)| *icon)
}

/// The editor's language for it ("rust"), and its name ("Rust"); plain text when there is none.
pub fn language(path: &str) -> (&'static str, &'static str) {
    entry(path).and_then(|(_, _, l)| *l).unwrap_or(("text", "Text"))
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
}
