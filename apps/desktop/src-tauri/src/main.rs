// Spec 036: the Tauri shell. The page cannot talk to the engine itself: the engine accepts only its own secret in a
// header and an origin that matches its host, and a browser cannot put a header on a WebSocket. So the page asks this
// process (`engine_request`, `engine_rpc`, `engine_stream`) and this process speaks to the engine with zorel-wire.
// Tray, menus, notifications, the updater and starting the engine come in phase 3: for now the engine is one that is
// already running, named by ZOREL_ENGINE_URL and ZOREL_ENGINE_TOKEN.
mod engine;
mod engine_bridge;
mod engine_process;
mod os;
mod places;
mod shell;
mod team;

fn main() {
    tauri::Builder::default()
        // Single instance first: a second launch wakes the first (and its zorel:// link reaches the deep-link plugin).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            shell::show_window(app)
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(shell::awake::Awake::default())
        .manage(shell::tray::TrayState::default())
        .manage(shell::url_scheme::Pending::default())
        .manage(shell::updates::Ready::default())
        .setup(|app| {
            shell::start(app);
            Ok(())
        })
        // Closing the window never quits: the engine keeps working; the Dock, the tray or a second launch bring it back.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .manage(engine::Engine::start())
        .invoke_handler(tauri::generate_handler![
            engine::engine_status,
            engine::engine_request,
            engine::engine_rpc,
            engine::engine_stream,
            engine::engine_stop,
            engine_bridge::engine_base,
            engine_bridge::engine_upload,
            engine_bridge::engine_download,
            engine_bridge::open_attachment,
            engine_bridge::engine_socket_open,
            engine_bridge::engine_socket_send,
            engine_bridge::engine_socket_send_binary,
            engine_bridge::engine_socket_close,
            os::app_version,
            shell::updates::check_updates,
            shell::updates::update_ready,
            shell::updates::update_install,
            os::open_at_login_get,
            os::open_at_login_set,
            os::keep_awake_set,
            shell::notify::notify_prefs_get,
            shell::notify::notify_prefs_set,
            shell::notify::notify_test,
            shell::notify::notify_show,
            shell::notify::notify_chime,
            shell::notify::notify_system_settings_available,
            shell::notify::notify_system_settings_open,
            os::open_external,
            os::pick_folder,
            shell::app_icons::app_icon,
            shell::tray::unread_set,
            shell::url_scheme::link_take,
            os::quit_now,
            team::is_team_server,
            team::team_device,
            team::team_pairing,
            team::places_check_server,
            team::places_pair,
            team::read_skill_file,
            team::workspace_export,
            team::workspace_import
        ])
        .build(tauri::generate_context!())
        .expect("the Zorel desktop failed to start")
        .run(|app, event| {
            // Quit: the engine this shell started goes down with its agents.
            match event {
                tauri::RunEvent::Exit => tauri::Manager::state::<engine::Engine>(app).stop(),
                // The Dock icon clicked with no window showing (macOS): the window comes back.
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Reopen { .. } => shell::show_window(app),
                _ => {}
            }
        });
}
