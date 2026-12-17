// Thin desktop shell: all app logic lives in the web frontend (../src).
// Only the native dialog and file-system plugins are registered.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("error while running Lamina Lite");
}
