// The `zorel://` links (an invite: `zorel://pair?url=…&code=…&fp=…`, pairing.ts `pairingOffer`). A click on one opens
// Zorel with "Add a server…" filled in; it never connects by itself: the person reads the server and presses Connect.
// Registration per system:
// - macOS: the bundle's Info.plist names the scheme (CFBundleURLTypes, scripts/package.ts); the system hands the link
//   to the running app (`on_open_urls`, app.rs), or starts it with it.
// - Windows: Velopack's install and update hooks (main.rs) write the scheme under HKCU\Software\Classes\zorel, with
//   `winreg`; its uninstall hook removes it. The system starts the exe with the link as its argument.
// - Linux: the AppImage writes ~/.local/share/applications/zorel.desktop (MimeType x-scheme-handler/zorel) at start and
//   makes it the scheme's default with xdg-mime. Only a packaged run ($APPIMAGE): a dev build never takes the scheme.
// On Windows and Linux a click starts a second Zorel with the link: it hands it to the first (single_instance.rs).

/// The scheme, as an argument starts with it.
pub const SCHEME: &str = "zorel://";

/// A `zorel://` link this launch was started with (Windows and Linux hand it as an argument).
pub fn link_arg() -> Option<String> {
    link_in(std::env::args().skip(1))
}

pub fn link_in(args: impl Iterator<Item = String>) -> Option<String> {
    args.into_iter()
        .find(|a| a.get(..SCHEME.len()).is_some_and(|s| s.eq_ignore_ascii_case(SCHEME)))
}

/// The registry key of the scheme under `HKEY_CURRENT_USER` (per person: no administrator needed).
#[cfg(any(windows, test))]
const WINDOWS_KEY: &str = r"Software\Classes\zorel";

/// The registry values `(subkey, name, data)` that name `exe` as the handler of zorel:// links (`""` is the default value).
#[cfg(any(windows, test))]
fn windows_values(exe: &str) -> [(&'static str, &'static str, String); 4] {
    [
        (WINDOWS_KEY, "", "URL:Zorel".into()),
        (WINDOWS_KEY, "URL Protocol", String::new()),
        (r"Software\Classes\zorel\DefaultIcon", "", format!("\"{exe}\",0")),
        (
            r"Software\Classes\zorel\shell\open\command",
            "",
            format!("\"{exe}\" \"%1\""),
        ),
    ]
}

/// Velopack's install and update hooks: this exe handles zorel:// links.
#[cfg(windows)]
pub fn windows_register() {
    let Ok(exe) = std::env::current_exe() else {
        return eprintln!("url scheme: no path for this executable");
    };
    let hkcu = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER);
    for (subkey, name, data) in windows_values(&exe.to_string_lossy()) {
        if let Err(e) = hkcu
            .create_subkey(subkey)
            .and_then(|(key, _)| key.set_value(name, &data))
        {
            eprintln!("url scheme: {subkey}: {e}");
        }
    }
}

/// Velopack's uninstall hook: the scheme goes with the app.
#[cfg(windows)]
pub fn windows_unregister() {
    let hkcu = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER);
    if let Err(e) = hkcu.delete_subkey_all(WINDOWS_KEY)
        && e.kind() != std::io::ErrorKind::NotFound
    {
        eprintln!("url scheme: {e}");
    }
}

/// The .desktop entry that opens zorel:// links with `exe`.
pub fn desktop_entry(exe: &str) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nName=Zorel\nExec={} %u\nTerminal=false\nNoDisplay=true\nMimeType=x-scheme-handler/zorel;\n",
        super::login_item::exec_arg(exe)
    )
}

/// Linux, a packaged run: the AppImage's .desktop entry and the scheme's default, when they changed.
pub fn register() {
    if !cfg!(target_os = "linux") {
        return;
    }
    let (Some(appimage), Some(data)) = (std::env::var_os("APPIMAGE"), dirs::data_dir()) else {
        return;
    };
    let folder = data.join("applications");
    let file = folder.join("zorel.desktop");
    let entry = desktop_entry(&appimage.to_string_lossy());
    if std::fs::read_to_string(&file).is_ok_and(|now| now == entry) {
        return;
    }
    if let Err(e) = std::fs::create_dir_all(&folder).and_then(|()| std::fs::write(&file, entry)) {
        return eprintln!("url scheme: couldn't write {}: {e}", file.display());
    }
    run("xdg-mime", &["default", "zorel.desktop", "x-scheme-handler/zorel"]);
    run("update-desktop-database", &[&folder.to_string_lossy()]);
}

/// Runs a system tool; a failure is logged (the links then just don't open Zorel).
fn run(tool: &str, args: &[&str]) {
    match std::process::Command::new(tool).args(args).output() {
        Ok(out) if out.status.success() => {}
        Ok(out) => eprintln!(
            "url scheme: {tool} failed: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ),
        Err(e) => eprintln!("url scheme: couldn't run {tool}: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::{desktop_entry, link_in, windows_values};

    #[test]
    fn a_link_argument_is_found_among_the_others() {
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>().into_iter();
        assert_eq!(
            link_in(args(&["--hidden", "ZOREL://pair?code=x"])).as_deref(),
            Some("ZOREL://pair?code=x")
        );
        assert_eq!(link_in(args(&["--engine", "http://x"])), None);
        assert_eq!(link_in(args(&["zorel:"])), None);
    }

    #[test]
    fn windows_opens_links_with_this_exe_and_the_link_quoted() {
        let values = windows_values(r"C:\Users\Ana Silva\AppData\Local\Zorel\current\zorel-native.exe");
        assert_eq!(values[0], (r"Software\Classes\zorel", "", "URL:Zorel".to_string()));
        assert_eq!(
            values[1],
            (r"Software\Classes\zorel", "URL Protocol", String::new()),
            "marks the key as a URL scheme"
        );
        assert_eq!(
            values[3],
            (
                r"Software\Classes\zorel\shell\open\command",
                "",
                "\"C:\\Users\\Ana Silva\\AppData\\Local\\Zorel\\current\\zorel-native.exe\" \"%1\"".to_string()
            )
        );
    }

    #[test]
    fn the_desktop_entry_handles_the_scheme_and_quotes_the_path() {
        let entry = desktop_entry("/home/ana/my apps/$Zorel.AppImage");
        assert!(entry.contains("MimeType=x-scheme-handler/zorel;\n"));
        assert!(entry.contains("Exec=\"/home/ana/my apps/\\$Zorel.AppImage\" %u\n"));
    }
}
