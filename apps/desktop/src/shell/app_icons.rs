// The system's icon for an app (parity 6.38: Settings › Computer apps and the agent's Tools tab). The engine lists each
// installed app with the path its icon comes from (apps/server installed-apps.ts): a bundle on macOS, a Start-menu
// shortcut on Windows, an icon file on Linux. PNG and SVG files are drawn straight from disk by GPUI; bundles and
// shortcuts become png files in one batch per kind, by the system's own tool, run without a shell: osascript with
// NSWorkspace's icon on macOS, PowerShell's ExtractAssociatedIcon on Windows. Cached png files are named by the path
// and modification time, so a changed app is made again. No icon: the plain icon.
use std::{
    collections::{BTreeMap, hash_map::DefaultHasher},
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    process::Command,
    time::UNIX_EPOCH,
};

/// Makes one kind of icon: each pair is (the icon path, the png to write). A helper that fails writes nothing.
type Helper = fn(&[(PathBuf, PathBuf)]);

/// Each kind of icon path (by extension) that needs a cached png, and the helper that makes it.
const HELPERS: &[(&str, Helper)] = &[("app", bundles), ("lnk", shortcuts)];

/// The macOS helper: each pair's bundle icon, as the first bitmap NSWorkspace gives, written as png.
const JXA: &str = r#"ObjC.import('AppKit');
function run(argv) {
  var ws = $.NSWorkspace.sharedWorkspace;
  for (var i = 0; i + 1 < argv.length; i += 2) {
    try {
      var rep = $.NSBitmapImageRep.imageRepWithData(ws.iconForFile(argv[i]).TIFFRepresentation);
      rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically(argv[i + 1], true);
    } catch (e) {}
  }
}
"#;

/// The icon file the row draws for each icon path, in the same order: None where this system can't make one. PNG and
/// SVG files are handed back as they are; the kinds not yet in the cache are made here, one helper run per kind.
pub fn pngs_for(paths: &[PathBuf]) -> Vec<Option<PathBuf>> {
    // ponytail: a kind that failed is tried again on every load (no marker file for failures), and a helper that hangs
    // holds the batch (no timeout). Add both when a real system shows either one.
    let dir = cache_dir();
    let outs: Vec<Option<PathBuf>> = paths
        .iter()
        .map(|path| match extension(path).as_str() {
            "png" | "svg" => path.is_file().then(|| path.clone()),
            _ => png_name(path, &dir),
        })
        .collect();
    let mut todo: BTreeMap<String, Vec<(PathBuf, PathBuf)>> = BTreeMap::new();
    for (path, out) in paths.iter().zip(&outs) {
        if let Some(out) = out.as_ref().filter(|out| !out.is_file()) {
            todo.entry(extension(path))
                .or_default()
                .push((path.clone(), out.clone()));
        }
    }
    if !todo.is_empty() {
        let _ = std::fs::create_dir_all(&dir);
    }
    for (ext, pairs) in &todo {
        if let Some((_, helper)) = HELPERS.iter().find(|(e, _)| *e == ext.as_str()) {
            helper(pairs);
        }
    }
    outs.into_iter().map(|out| out.filter(|out| out.is_file())).collect()
}

/// The cache name for the icon of `path`: its path and modification time. None when no helper makes that kind, or the
/// path doesn't exist.
fn png_name(path: &Path, dir: &Path) -> Option<PathBuf> {
    let ext = extension(path);
    if !HELPERS.iter().any(|(e, _)| *e == ext) {
        return None;
    }
    let modified = std::fs::metadata(path)
        .ok()?
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_nanos();
    let mut hash = DefaultHasher::new();
    (path, modified).hash(&mut hash);
    Some(dir.join(format!("{:016x}.png", hash.finish())))
}

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
}

/// The system's cache folder for Zorel; the temp folder in tests, never the person's files.
fn cache_dir() -> PathBuf {
    if cfg!(test) {
        return std::env::temp_dir().join("zorel-test-app-icons");
    }
    dirs::cache_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("dev.zorel.app")
        .join("app-icons")
}

/// macOS: NSWorkspace's icon for each bundle, through osascript's JavaScript (no app is sent an event, so no Automation
/// permission is asked). One process for the batch; the pairs are its arguments.
fn bundles(pairs: &[(PathBuf, PathBuf)]) {
    let mut cmd = Command::new("osascript");
    cmd.args(["-l", "JavaScript", "-e", JXA]);
    for (src, out) in pairs {
        cmd.arg(src).arg(out);
    }
    let _ = cmd.output();
}

/// Windows: the icon the shell gives each shortcut, as png, in one PowerShell process. The pairs go in an environment
/// variable, one "icon|png" per line (Windows names can't hold a line break or a bar), so no quoting reaches PowerShell.
fn shortcuts(pairs: &[(PathBuf, PathBuf)]) {
    const SCRIPT: &str = "Add-Type -AssemblyName System.Drawing; foreach ($line in ($env:ZOREL_ICON_LIST -split [char]10)) { $i = $line.IndexOf([char]124); if ($i -gt 0) { try { [System.Drawing.Icon]::ExtractAssociatedIcon($line.Substring(0, $i)).ToBitmap().Save($line.Substring($i + 1), [System.Drawing.Imaging.ImageFormat]::Png) } catch { } } }";
    let list: String = pairs
        .iter()
        .map(|(src, out)| format!("{}|{}\n", src.display(), out.display()))
        .collect();
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT])
        .env("ZOREL_ICON_LIST", list);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console window flashes up
    }
    let _ = cmd.output();
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::{png_name, pngs_for};

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("zorel-icon-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("a scratch folder");
        dir.join(name)
    }

    #[test]
    fn png_and_svg_icons_are_used_directly() {
        let png = scratch("notes.png");
        let svg = scratch("notes.svg");
        std::fs::write(&png, b"\x89PNG\r\n\x1a\nnotes").expect("the png file");
        std::fs::write(&svg, b"<svg/>").expect("the svg file");
        assert_eq!(pngs_for(&[png.clone(), svg.clone()]), vec![Some(png), Some(svg)]);
    }

    #[test]
    fn a_kind_with_no_helper_or_a_missing_file_has_no_icon() {
        let text = scratch("readme.txt");
        std::fs::write(&text, b"not an icon").expect("a file");
        assert_eq!(pngs_for(&[text]), vec![None]);
        assert_eq!(pngs_for(&[scratch("gone.png"), scratch("gone.svg")]), vec![None, None]);
    }

    #[test]
    fn a_changed_bundle_or_shortcut_gets_a_new_cache_name() {
        let app = scratch("Notes.app");
        let lnk = scratch("Notes.lnk");
        std::fs::create_dir_all(&app).expect("the app bundle");
        std::fs::write(&lnk, b"lnk").expect("the shortcut");
        let dir = std::env::temp_dir();
        assert!(png_name(&app, &dir).is_some());
        let before = png_name(&lnk, &dir);
        let later = std::time::SystemTime::now() + std::time::Duration::from_secs(60);
        std::fs::File::options()
            .write(true)
            .open(&lnk)
            .and_then(|f| f.set_modified(later))
            .expect("a new modification time");
        assert_ne!(
            before,
            png_name(&lnk, &dir),
            "the cache follows the file's modification time"
        );
    }
}
