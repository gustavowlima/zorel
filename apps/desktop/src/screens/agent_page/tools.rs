// Agent page › Tools: what the agent may reach and how (files and commands, the web, its browser, each connector, what was
// allowed for good). The editor is the shared one (powers.rs), which the Builder's proposal editor draws too.
use super::*;

impl AgentPage {
    pub(super) fn tools(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let powers = self.powers.clone();
        // The meter wears the agent's hue, and the connectors' link opens Settings › Connectors.
        let tone = self.store.read(cx).tone(self.id.as_deref());
        let view = cx.entity().downgrade();
        powers.update(cx, |p, _| {
            p.tone = Some(tone);
            p.open_settings = Some(Rc::new(move |_, cx| {
                let _ = view.update(cx, |_, cx| {
                    cx.emit(AgentPageEvent::Navigate(crate::route::Route::Settings {
                        section: crate::screens::settings::Section::Connectors,
                        provider: None,
                        skill: None,
                    }))
                });
            }));
        });
        powers::view(&powers, window, cx)
    }
}
