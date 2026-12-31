//! Tauri runtime for the Wholesale Manager desktop shell.
//!
//! The desktop app is a thin wrapper around the same web application that runs
//! in the browser. It talks to the local Express API running on the same
//! machine, so the desktop and mobile clients stay in sync automatically.

use tauri::Manager;

/// Returns the API base URL the desktop shell should talk to.
///
/// The desktop app always uses the local server on the same machine, which is
/// what makes the product work with no internet connection.
#[tauri::command]
fn api_base_url() -> String {
    std::env::var("WHOLESALE_API_URL").unwrap_or_else(|_| "http://127.0.0.1:3000".to_string())
}

#[tauri::command]
fn server_host() -> String {
    std::env::var("WHOLESALE_SERVER_HOST").unwrap_or_else(|_| "127.0.0.1".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            // Open the developer console in debug builds only.
            #[cfg(debug_assertions)]
            if let Some(window) = app.get_webview_window("main") {
                window.open_devtools();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![api_base_url, server_host])
        .run(tauri::generate_context!())
        .expect("error while running the Wholesale Manager desktop application");
}
