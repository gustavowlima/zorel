// The app's assets: Zorel's own (the mark), the Lucide icons Zorel's screens use beyond the kit's defaults (embedded
// one by one: add a name here when a screen needs a new icon), then gpui-kit's default icons.
use std::borrow::Cow;

use gpui_kit::{AssetSource, Result, SharedString, assets::icon_assets};

pub const LOGO: &str = "zorel/logo.svg";

/// The Designer's device icons (assets/devices: grid 24, Lucide's stroke, so they thin to Zorel's as the rest).
pub const PHONE: &str = "icons/zorel-phone.svg";
pub const COMPUTER: &str = "icons/zorel-computer.svg";
/// A pin drawn filled (Lucide's pin with its head filled): a fact that is always in context (Memory's facts).
pub const PIN_FILLED: &str = "icons/zorel-pin-filled.svg";
const DEVICES: [(&str, &[u8]); 3] = [
    (PHONE, include_bytes!("../assets/devices/phone.svg")),
    (COMPUTER, include_bytes!("../assets/devices/computer.svg")),
    (PIN_FILLED, include_bytes!("../assets/icons/pin-filled.svg")),
];

/// The providers' marks (assets/providers, single colour), by asset path.
const PROVIDERS: [(&str, &[u8]); 8] = [
    ("providers/claude.svg", include_bytes!("../assets/providers/claude.svg")),
    ("providers/codex.svg", include_bytes!("../assets/providers/codex.svg")),
    ("providers/gemini.svg", include_bytes!("../assets/providers/gemini.svg")),
    (
        "providers/opencode.svg",
        include_bytes!("../assets/providers/opencode.svg"),
    ),
    (
        "providers/openrouter.svg",
        include_bytes!("../assets/providers/openrouter.svg"),
    ),
    ("providers/ollama.svg", include_bytes!("../assets/providers/ollama.svg")),
    (
        "providers/antigravity.svg",
        include_bytes!("../assets/providers/antigravity.svg"),
    ),
    (
        "providers/lmstudio.svg",
        include_bytes!("../assets/providers/lmstudio.svg"),
    ),
];

/// The file kinds' coloured marks (assets/filetypes, from Symbols, MIT), by asset path; file_kind picks one.
const FILETYPES: [(&str, &[u8]); 48] = [
    ("filetypes/audio.svg", include_bytes!("../assets/filetypes/audio.svg")),
    (
        "filetypes/brackets-purple.svg",
        include_bytes!("../assets/filetypes/brackets-purple.svg"),
    ),
    (
        "filetypes/brackets-yellow.svg",
        include_bytes!("../assets/filetypes/brackets-yellow.svg"),
    ),
    ("filetypes/bun.svg", include_bytes!("../assets/filetypes/bun.svg")),
    ("filetypes/c.svg", include_bytes!("../assets/filetypes/c.svg")),
    (
        "filetypes/code-orange.svg",
        include_bytes!("../assets/filetypes/code-orange.svg"),
    ),
    (
        "filetypes/compressed.svg",
        include_bytes!("../assets/filetypes/compressed.svg"),
    ),
    ("filetypes/cplus.svg", include_bytes!("../assets/filetypes/cplus.svg")),
    ("filetypes/csharp.svg", include_bytes!("../assets/filetypes/csharp.svg")),
    ("filetypes/csv.svg", include_bytes!("../assets/filetypes/csv.svg")),
    (
        "filetypes/database.svg",
        include_bytes!("../assets/filetypes/database.svg"),
    ),
    ("filetypes/docker.svg", include_bytes!("../assets/filetypes/docker.svg")),
    (
        "filetypes/editorconfig.svg",
        include_bytes!("../assets/filetypes/editorconfig.svg"),
    ),
    ("filetypes/elixir.svg", include_bytes!("../assets/filetypes/elixir.svg")),
    ("filetypes/gear.svg", include_bytes!("../assets/filetypes/gear.svg")),
    ("filetypes/git.svg", include_bytes!("../assets/filetypes/git.svg")),
    ("filetypes/go.svg", include_bytes!("../assets/filetypes/go.svg")),
    ("filetypes/h.svg", include_bytes!("../assets/filetypes/h.svg")),
    ("filetypes/image.svg", include_bytes!("../assets/filetypes/image.svg")),
    ("filetypes/java.svg", include_bytes!("../assets/filetypes/java.svg")),
    ("filetypes/js.svg", include_bytes!("../assets/filetypes/js.svg")),
    ("filetypes/kotlin.svg", include_bytes!("../assets/filetypes/kotlin.svg")),
    (
        "filetypes/license.svg",
        include_bytes!("../assets/filetypes/license.svg"),
    ),
    ("filetypes/lock.svg", include_bytes!("../assets/filetypes/lock.svg")),
    ("filetypes/lua.svg", include_bytes!("../assets/filetypes/lua.svg")),
    (
        "filetypes/markdown.svg",
        include_bytes!("../assets/filetypes/markdown.svg"),
    ),
    ("filetypes/node.svg", include_bytes!("../assets/filetypes/node.svg")),
    ("filetypes/patch.svg", include_bytes!("../assets/filetypes/patch.svg")),
    ("filetypes/pdf.svg", include_bytes!("../assets/filetypes/pdf.svg")),
    ("filetypes/php.svg", include_bytes!("../assets/filetypes/php.svg")),
    ("filetypes/python.svg", include_bytes!("../assets/filetypes/python.svg")),
    ("filetypes/react.svg", include_bytes!("../assets/filetypes/react.svg")),
    (
        "filetypes/react-ts.svg",
        include_bytes!("../assets/filetypes/react-ts.svg"),
    ),
    ("filetypes/readme.svg", include_bytes!("../assets/filetypes/readme.svg")),
    ("filetypes/ruby.svg", include_bytes!("../assets/filetypes/ruby.svg")),
    ("filetypes/rust.svg", include_bytes!("../assets/filetypes/rust.svg")),
    ("filetypes/sass.svg", include_bytes!("../assets/filetypes/sass.svg")),
    ("filetypes/shell.svg", include_bytes!("../assets/filetypes/shell.svg")),
    ("filetypes/svelte.svg", include_bytes!("../assets/filetypes/svelte.svg")),
    ("filetypes/svg.svg", include_bytes!("../assets/filetypes/svg.svg")),
    ("filetypes/swift.svg", include_bytes!("../assets/filetypes/swift.svg")),
    ("filetypes/text.svg", include_bytes!("../assets/filetypes/text.svg")),
    ("filetypes/ts.svg", include_bytes!("../assets/filetypes/ts.svg")),
    (
        "filetypes/tsconfig.svg",
        include_bytes!("../assets/filetypes/tsconfig.svg"),
    ),
    ("filetypes/video.svg", include_bytes!("../assets/filetypes/video.svg")),
    ("filetypes/vue.svg", include_bytes!("../assets/filetypes/vue.svg")),
    ("filetypes/yaml.svg", include_bytes!("../assets/filetypes/yaml.svg")),
    ("filetypes/zig.svg", include_bytes!("../assets/filetypes/zig.svg")),
];

/// The connectors' logos (assets/connectors, single colour, from Simple Icons, CC0), by asset path; a connector
/// without one shows its initial.
const CONNECTORS: [(&str, &[u8]); 19] = [
    (
        "connectors/github.svg",
        include_bytes!("../assets/connectors/github.svg"),
    ),
    (
        "connectors/notion.svg",
        include_bytes!("../assets/connectors/notion.svg"),
    ),
    (
        "connectors/linear.svg",
        include_bytes!("../assets/connectors/linear.svg"),
    ),
    (
        "connectors/atlassian.svg",
        include_bytes!("../assets/connectors/atlassian.svg"),
    ),
    (
        "connectors/sentry.svg",
        include_bytes!("../assets/connectors/sentry.svg"),
    ),
    (
        "connectors/vercel.svg",
        include_bytes!("../assets/connectors/vercel.svg"),
    ),
    (
        "connectors/supabase.svg",
        include_bytes!("../assets/connectors/supabase.svg"),
    ),
    (
        "connectors/stripe.svg",
        include_bytes!("../assets/connectors/stripe.svg"),
    ),
    (
        "connectors/todoist.svg",
        include_bytes!("../assets/connectors/todoist.svg"),
    ),
    (
        "connectors/clickup.svg",
        include_bytes!("../assets/connectors/clickup.svg"),
    ),
    (
        "connectors/airtable.svg",
        include_bytes!("../assets/connectors/airtable.svg"),
    ),
    (
        "connectors/intercom.svg",
        include_bytes!("../assets/connectors/intercom.svg"),
    ),
    ("connectors/canva.svg", include_bytes!("../assets/connectors/canva.svg")),
    (
        "connectors/webflow.svg",
        include_bytes!("../assets/connectors/webflow.svg"),
    ),
    ("connectors/wix.svg", include_bytes!("../assets/connectors/wix.svg")),
    (
        "connectors/paypal.svg",
        include_bytes!("../assets/connectors/paypal.svg"),
    ),
    (
        "connectors/square.svg",
        include_bytes!("../assets/connectors/square.svg"),
    ),
    (
        "connectors/huggingface.svg",
        include_bytes!("../assets/connectors/huggingface.svg"),
    ),
    ("connectors/figma.svg", include_bytes!("../assets/connectors/figma.svg")),
];

/// A connector's logo, if it has one.
pub fn connector_mark(id: &str) -> Option<&'static str> {
    CONNECTORS
        .iter()
        .map(|(path, _)| *path)
        .find(|path| path.strip_prefix("connectors/").and_then(|p| p.strip_suffix(".svg")) == Some(id))
}

/// A provider's tile colour (its brand's; a black brand on a dark graphite so it shows on the canvas).
pub fn provider_tint(path: &str) -> u32 {
    const TINTS: [(&str, u32); 8] = [
        ("providers/claude.svg", 0xD97757),
        ("providers/codex.svg", 0x10A37F),
        ("providers/gemini.svg", 0x3186FF),
        ("providers/opencode.svg", GRAPHITE),
        ("providers/openrouter.svg", 0x6467F2),
        ("providers/ollama.svg", GRAPHITE),
        ("providers/antigravity.svg", 0x4285F4),
        ("providers/lmstudio.svg", 0x4F46E5),
    ];
    TINTS.iter().find(|(p, _)| *p == path).map_or(GRAPHITE, |(_, c)| *c)
}

/// A black brand's tile: dark enough to read as black, light enough to stand out from the canvas.
pub const GRAPHITE: u32 = 0x2A2A30;

/// A provider's mark for a provider or a model id's prefix ("claude-cli" → claude); None for one without a mark.
pub fn provider_mark(provider: &str) -> Option<&'static str> {
    const ALIASES: [(&str, &str); 5] = [
        ("claude-cli", "claude"),
        ("anthropic", "claude"),
        ("codex-cli", "codex"),
        ("openai", "codex"),
        ("gemini-cli", "gemini"),
    ];
    let key = ALIASES
        .iter()
        .find(|(a, _)| *a == provider)
        .map_or(provider, |(_, k)| k);
    PROVIDERS
        .iter()
        .map(|(path, _)| *path)
        .find(|path| path.strip_prefix("providers/").and_then(|p| p.strip_suffix(".svg")) == Some(key))
}

icon_assets!(
    ZorelIcons,
    [
        House,
        AlarmClock,
        Clock,
        Brain,
        MessageCircle,
        Plug,
        MousePointerClick,
        PanelLeftClose,
        PanelLeftOpen,
        Orbit,
        Pause,
        Play,
        Gauge,
        Folder,
        Users,
        ArrowUp,
        ChartColumn,
        RefreshCw,
        Settings,
        File,
        FileCode,
        FileBraces,
        FileText,
        FileCog,
        FileTerminal,
        FileDiff,
        FileLock,
        FileKey,
        FileSpreadsheet,
        FileImage,
        FileVideoCamera,
        FileMusic,
        FileArchive,
        FileBox,
        FileBadge,
        FolderOpen,
        Close,
        Box,
        Pencil,
        Wrench,
        Minimize2,
        Maximize2,
        Timer,
        NotebookPen,
        Unplug,
        Compass,
        ShieldCheck,
        Zap,
        SquarePen,
        GripVertical,
        Trash,
        CornerDownRight,
        Shield,
        GitBranch,
        LayoutGrid,
        Layers,
        Server,
        Monitor,
        LogIn,
        GitPullRequest,
        ShieldAlert,
        Funnel,
        Split,
        CircleStop,
        Workflow,
        ChevronUp,
        ChevronDown,
        CircleAlert,
        Link,
        Unlink,
        Send,
        Bell,
        Minus,
        Undo2,
        KeyRound,
        ArrowRight,
        Pin,
        PinOff,
        Save,
        ExternalLink,
        Diff,
        ListFilter,
        Search,
        Inbox,
        ChevronLeft,
        ChevronRight,
        Bold,
        Italic,
        Heading1,
        Heading2,
        Heading3,
        Code,
        SquareCode,
        List,
        ListOrdered,
        Quote,
        X,
        // Find in files' toggles (screens/chat/find.rs).
        CaseSensitive,
        WholeWord,
        Regex
    ]
);

/// Lucide draws at stroke 2; Zorel's icons are one stroke, 1.6 (prototype `.ic`, --z-icon-stroke), whoever ships them.
fn thin(svg: Cow<'static, [u8]>) -> Cow<'static, [u8]> {
    match std::str::from_utf8(&svg) {
        Ok(text) if text.contains(STROKE_2) => Cow::Owned(text.replace(STROKE_2, STROKE).into_bytes()),
        _ => svg,
    }
}
const STROKE_2: &str = "stroke-width=\"2\"";
const STROKE: &str = "stroke-width=\"1.6\"";

pub struct Assets;

impl AssetSource for Assets {
    fn load(&self, path: &str) -> Result<Option<Cow<'static, [u8]>>> {
        if path == LOGO {
            return Ok(Some(Cow::Borrowed(include_bytes!("../assets/logo.svg"))));
        }
        if let Some(mark) = PROVIDERS
            .iter()
            .chain(CONNECTORS.iter())
            .chain(FILETYPES.iter())
            .find(|(p, _)| *p == path)
            .map(|(_, bytes)| *bytes)
        {
            return Ok(Some(Cow::Borrowed(mark)));
        }
        let own = DEVICES.iter().find(|(p, _)| *p == path).map(|(_, b)| Cow::Borrowed(*b));
        let bytes = match own {
            Some(bytes) => Some(bytes),
            None => match ZorelIcons.load(path)? {
                Some(bytes) => Some(bytes),
                None => gpui_kit::assets::Assets.load(path)?,
            },
        };
        Ok(bytes.map(|b| if path.starts_with("icons/") { thin(b) } else { b }))
    }

    fn list(&self, path: &str) -> Result<Vec<SharedString>> {
        let mut all = ZorelIcons.list(path)?;
        all.extend(gpui_kit::assets::Assets.list(path)?);
        Ok(all)
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::AssetSource as _;

    #[test]
    fn every_file_icon_is_bundled() {
        for icon in crate::ui::file_kind::all_icons() {
            let path = icon.path();
            assert!(
                super::Assets.load(&path).unwrap().is_some(),
                "{path} isn't in ZorelIcons"
            );
        }
    }

    #[test]
    fn every_file_mark_is_bundled() {
        for mark in crate::ui::file_kind::all_marks() {
            let path = format!("filetypes/{mark}.svg");
            assert!(super::Assets.load(&path).unwrap().is_some(), "{path} isn't bundled");
        }
    }

    #[test]
    fn icons_are_drawn_at_zorels_stroke() {
        for path in ["icons/plus.svg", super::PHONE, super::COMPUTER, super::PIN_FILLED] {
            let svg = super::Assets.load(path).unwrap().unwrap();
            let text = std::str::from_utf8(&svg).unwrap();
            assert!(
                text.contains("stroke-width=\"1.6\"") && !text.contains("stroke-width=\"2\""),
                "{path}"
            );
        }
    }
}
