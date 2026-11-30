// The words of the system's menus and tray, as packages/i18n has them (desktop.menu.*, desktop.tray.*, nav.newChat,
// settings.title, nav.chats). Rust has no catalog: the two languages are tables here, picked by the system's language.
pub struct Labels {
    pub app: &'static str,
    pub settings: &'static str,
    pub chats: &'static str,
    pub new_chat: &'static str,
    pub services: &'static str,
    pub hide: &'static str,
    pub hide_others: &'static str,
    pub show_all: &'static str,
    pub quit: &'static str,
    pub edit: &'static str,
    pub undo: &'static str,
    pub redo: &'static str,
    pub cut: &'static str,
    pub copy: &'static str,
    pub paste: &'static str,
    pub select_all: &'static str,
    pub window: &'static str,
    pub minimize: &'static str,
    pub zoom: &'static str,
    pub open: &'static str,
}

const EN: Labels = Labels {
    app: "Zorel",
    settings: "Settings",
    chats: "Chats",
    new_chat: "New chat",
    services: "Services",
    hide: "Hide Zorel",
    hide_others: "Hide Others",
    show_all: "Show All",
    quit: "Quit Zorel",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    select_all: "Select All",
    window: "Window",
    minimize: "Minimize",
    zoom: "Zoom",
    open: "Open Zorel",
};

const PT: Labels = Labels {
    app: "Zorel",
    settings: "Ajustes",
    chats: "Conversas",
    new_chat: "Nova conversa",
    services: "Serviços",
    hide: "Ocultar o Zorel",
    hide_others: "Ocultar os outros",
    show_all: "Mostrar tudo",
    quit: "Sair do Zorel",
    edit: "Editar",
    undo: "Desfazer",
    redo: "Refazer",
    cut: "Recortar",
    copy: "Copiar",
    paste: "Colar",
    select_all: "Selecionar tudo",
    window: "Janela",
    minimize: "Minimizar",
    zoom: "Zoom",
    open: "Abrir o Zorel",
};

/// The table for a language tag ("pt_BR.UTF-8", "pt-BR", "en_US"): Portuguese for "pt", English otherwise.
pub fn for_language(tag: &str) -> &'static Labels {
    if tag.trim().to_ascii_lowercase().starts_with("pt") {
        &PT
    } else {
        &EN
    }
}

/// The system's language from the usual environment variables.
// ponytail: a macOS app started from the Dock has none of them, so it shows English; read AppleLanguages when that matters.
pub fn current() -> &'static Labels {
    let tag = ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .find_map(|key| std::env::var(key).ok().filter(|v| !v.is_empty()))
        .unwrap_or_default();
    for_language(&tag)
}

#[cfg(test)]
mod tests {
    use super::for_language;

    #[test]
    fn portuguese_for_pt_and_english_for_the_rest() {
        assert_eq!(for_language("pt_BR.UTF-8").quit, "Sair do Zorel");
        assert_eq!(for_language("PT-br").open, "Abrir o Zorel");
        assert_eq!(for_language("en_US").quit, "Quit Zorel");
        assert_eq!(for_language("").quit, "Quit Zorel");
    }
}
