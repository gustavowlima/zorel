// Zorel's native desktop client (spec 019).
fn main() {
    // Velopack's startup hook, first as it requires: the install, update and uninstall commands run this executable with
    // their own arguments, and it exits here before any window opens. Pending updates are not applied at start: a second
    // launch would apply one under the Zorel already running. The update card restarts into a downloaded release, and
    // quitting installs it (shell/updates.rs).
    let app = velopack::VelopackApp::build().set_auto_apply_on_startup(false);
    // Windows (the only system with these hooks): zorel:// links (invites) open this app; the scheme is per person, and
    // goes with the app.
    #[cfg(windows)]
    let app = app
        .on_after_install_fast_callback(|_| zorel_native::shell::url_scheme::windows_register())
        .on_after_update_fast_callback(|_| zorel_native::shell::url_scheme::windows_register())
        .on_before_uninstall_fast_callback(|_| zorel_native::shell::url_scheme::windows_unregister());
    let mut app = app;
    app.run();
    if std::env::args().any(|a| a == zorel_native::shell::updates::NOW) {
        return zorel_native::shell::updates::update_now();
    }
    zorel_native::app::run();
}
