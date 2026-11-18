// Agent page › Tools: what the agent may reach and how (files and commands, the web, its browser, each connector, what was
// allowed for good). The editor is the shared one (powers.rs), which the Builder's proposal editor draws too.
use super::*;

impl AgentPage {
    pub(super) fn tools(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let powers = self.powers.clone();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(powers::view(&powers, window, cx))
            .child(powers::guard(window))
            .into_any_element()
    }
}
