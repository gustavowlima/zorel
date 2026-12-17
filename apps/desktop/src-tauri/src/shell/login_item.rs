// Opening at login, without a window (the copy: "It starts without a window, so routines and agents keep running after
// a restart. Open it from the Dock or the tray."). Each system keeps the item its own way: a LaunchAgent on macOS, an XDG
// autostart entry on Linux, the Run key on Windows. What is written is built by pure functions (tested below); `enabled`
// and `set` are the only parts that touch the system, and tests never call them for real.
use super::HIDDEN;

/// The item's name on macOS: the LaunchAgent's label and file name.
#[cfg(any(target_os = "macos", test))]
const ID: &str = "dev.zorel.desktop";
/// The Run key Windows reads at every login (per person, no administrator rights).
#[cfg(windows)]
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// The Run value's name.
#[cfg(windows)]
const RUN_VALUE: &str = "Zorel";

/// The LaunchAgent that starts the app at login with `--hidden` (the executable as `ProgramArguments`).
#[cfg(any(target_os = "macos", test))]
pub fn launch_agent(exe: &str) -> String {
    format!(
        concat!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n",
            "<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n",
            "<plist version=\"1.0\">\n<dict>\n",
            "\t<key>Label</key>\n\t<string>{id}</string>\n",
            "\t<key>ProgramArguments</key>\n\t<array>\n",
            "\t\t<string>{exe}</string>\n\t\t<string>{hidden}</string>\n",
            "\t</array>\n",
            "\t<key>RunAtLoad</key>\n\t<true/>\n",
            "</dict>\n</plist>\n"
        ),
        id = ID,
        exe = xml_escape(exe),
        hidden = HIDDEN
    )
}

/// Where the LaunchAgent lives: the person's own `~/Library/LaunchAgents`.
#[cfg(any(target_os = "macos", test))]
pub fn launch_agent_path(home: &std::path::Path) -> std::path::PathBuf {
    home.join("Library").join("LaunchAgents").join(format!("{ID}.plist"))
}

#[cfg(any(target_os = "macos", test))]
fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// The XDG autostart entry (`~/.config/autostart`): `Exec` runs the executable with `--hidden`.
#[cfg(any(target_os = "linux", test))]
pub fn autostart_entry(exe: &str) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nName=Zorel\nComment=Starts Zorel without a window\nExec={} {HIDDEN}\nTerminal=false\nX-GNOME-Autostart-enabled=true\n",
        exec_arg(exe)
    )
}

/// Where the autostart entry lives, under the person's config folder.
#[cfg(any(target_os = "linux", test))]
pub fn autostart_path(config_home: &std::path::Path) -> std::path::PathBuf {
    config_home.join("autostart").join("zorel.desktop")
}

/// One word of an `Exec` line as the desktop entry spec reads it: a plain word stays as it is; anything else is quoted,
/// with `"`, `` ` ``, `$` and `\` escaped inside the quotes, and `%` doubled (it starts a field code otherwise).
#[cfg(any(target_os = "linux", test))]
fn exec_arg(arg: &str) -> String {
    if arg.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.:,+@".contains(c)) {
        return arg.to_string();
    }
    let escaped: String = arg
        .chars()
        .flat_map(|c| match c {
            '"' | '`' | '$' | '\\' => vec!['\\', c],
            '%' => vec!['%', '%'],
            c => vec![c],
        })
        .collect();
    format!("\"{escaped}\"")
}

/// The Run value: the executable in quotes (its path may hold spaces), then `--hidden`.
#[cfg(any(windows, test))]
pub fn run_value(exe: &str) -> String {
    format!("\"{exe}\" {HIDDEN}")
}

/// Whether Zorel is set to open when the person logs in.
pub fn enabled() -> bool {
    // Tests never read or change the person's login items (AGENTS.md › Testing).
    if cfg!(test) {
        return false;
    }
    imp::enabled()
}

/// Turns opening at login on or off; false when the system refused (the switch then shows what the system has).
pub fn set(on: bool) -> bool {
    if cfg!(test) {
        return false;
    }
    imp::set(on)
}

/// The running executable, as the login item should start it.
#[cfg(any(target_os = "macos", target_os = "linux", windows))]
fn exe() -> Option<String> {
    std::env::current_exe()
        .ok()
        .map(|path| path.to_string_lossy().into_owned())
}

/// A login item that is a file (a LaunchAgent, an autostart entry): written, or removed when `content` is None.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn write_or_remove(path: &std::path::Path, content: Option<String>) -> bool {
    let done = match content {
        Some(text) => path
            .parent()
            .map_or(Ok(()), std::fs::create_dir_all)
            .and_then(|()| std::fs::write(path, text)),
        None => match std::fs::remove_file(path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            other => other,
        },
    };
    if let Err(e) = &done {
        eprintln!("open at login: {e}");
    }
    done.is_ok()
}

#[cfg(target_os = "macos")]
mod imp {
    use super::{exe, launch_agent, launch_agent_path, write_or_remove};

    fn path() -> Option<std::path::PathBuf> {
        dirs::home_dir().map(|home| launch_agent_path(&home))
    }

    pub fn enabled() -> bool {
        path().is_some_and(|p| p.exists())
    }

    pub fn set(on: bool) -> bool {
        match (path(), exe()) {
            (Some(path), Some(exe)) => write_or_remove(&path, on.then(|| launch_agent(&exe))),
            _ => false,
        }
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use super::{autostart_entry, autostart_path, exe, write_or_remove};

    fn path() -> Option<std::path::PathBuf> {
        dirs::config_dir().map(|config| autostart_path(&config))
    }

    pub fn enabled() -> bool {
        path().is_some_and(|p| p.exists())
    }

    pub fn set(on: bool) -> bool {
        match (path(), exe()) {
            (Some(path), Some(exe)) => write_or_remove(&path, on.then(|| autostart_entry(&exe))),
            _ => false,
        }
    }
}

#[cfg(windows)]
mod imp {
    use winreg::{
        RegKey,
        enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE},
    };

    use super::{RUN_KEY, RUN_VALUE, exe, run_value};

    pub fn enabled() -> bool {
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(RUN_KEY, KEY_READ)
            .and_then(|key| key.get_value::<String, _>(RUN_VALUE))
            .is_ok()
    }

    pub fn set(on: bool) -> bool {
        let run = RegKey::predef(HKEY_CURRENT_USER);
        let done = if on {
            let Some(exe) = exe() else { return false };
            run.create_subkey(RUN_KEY)
                .and_then(|(key, _)| key.set_value(RUN_VALUE, &run_value(&exe)))
        } else {
            run.open_subkey_with_flags(RUN_KEY, KEY_SET_VALUE)
                .and_then(|key| key.delete_value(RUN_VALUE))
                .or_else(|e| match e.kind() {
                    std::io::ErrorKind::NotFound => Ok(()),
                    _ => Err(e),
                })
        };
        if let Err(e) = &done {
            eprintln!("open at login: {e}");
        }
        done.is_ok()
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::{autostart_entry, autostart_path, exec_arg, launch_agent, launch_agent_path, run_value};

    #[test]
    fn the_launch_agent_starts_the_app_at_login_with_hidden() {
        let plist = launch_agent("/Applications/Zorel.app/Contents/MacOS/zorel");
        assert!(plist.contains("<string>dev.zorel.desktop</string>"), "{plist}");
        assert!(
            plist.contains("<string>/Applications/Zorel.app/Contents/MacOS/zorel</string>"),
            "{plist}"
        );
        assert!(plist.contains("<string>--hidden</string>"), "{plist}");
        assert!(plist.contains("<key>RunAtLoad</key>\n\t<true/>"), "{plist}");
    }

    #[test]
    fn the_launch_agent_escapes_the_path_it_names() {
        let plist = launch_agent("/Users/Ana & Bo/<zorel>");
        assert!(
            plist.contains("<string>/Users/Ana &amp; Bo/&lt;zorel&gt;</string>"),
            "{plist}"
        );
    }

    #[test]
    fn the_launch_agent_is_the_persons_own_file() {
        assert_eq!(
            launch_agent_path(Path::new("/Users/ana")),
            PathBuf::from("/Users/ana/Library/LaunchAgents/dev.zorel.desktop.plist")
        );
    }

    #[test]
    fn the_autostart_entry_quotes_a_path_with_spaces_and_starts_hidden() {
        let entry = autostart_entry("/opt/My Apps/zorel");
        assert!(entry.starts_with("[Desktop Entry]\nType=Application\n"), "{entry}");
        assert!(entry.contains("\nExec=\"/opt/My Apps/zorel\" --hidden\n"), "{entry}");
    }

    #[test]
    fn a_plain_path_needs_no_quotes_in_the_exec_line() {
        assert!(autostart_entry("/opt/zorel/zorel").contains("\nExec=/opt/zorel/zorel --hidden\n"));
    }

    #[test]
    fn the_exec_line_escapes_what_the_desktop_spec_reads_inside_quotes() {
        assert_eq!(exec_arg(r#"/a$b"c`d\e%f"#), r#""/a\$b\"c\`d\\e%%f""#);
    }

    #[test]
    fn the_autostart_file_is_in_the_autostart_folder_of_the_config_home() {
        assert_eq!(
            autostart_path(Path::new("/home/ana/.config")),
            PathBuf::from("/home/ana/.config/autostart/zorel.desktop")
        );
    }

    #[test]
    fn the_run_value_quotes_the_executable_and_starts_hidden() {
        assert_eq!(
            run_value(r"C:\Program Files\Zorel\zorel.exe"),
            r#""C:\Program Files\Zorel\zorel.exe" --hidden"#
        );
    }

    #[test]
    fn tests_never_touch_the_login_item() {
        assert!(!super::enabled());
        assert!(!super::set(true));
    }
}
