//! Tauri runtime for the Wholesale Manager desktop shell.
//!
//! The desktop application is a native window around the very same web
//! application the browser uses. It always talks to the local Express API
//! that the installer runs as a Windows service on the same machine, which
//! is what makes the product work without an internet connection.
//!
//! The window deliberately loads the *server* and not a copy of the web
//! bundle that is compiled into the executable:
//!
//!   - the session cookie is then a first-party cookie of the API origin, so
//!     sign-in works exactly like it does in a browser,
//!   - the service worker of the PWA caches the shell on the machine, so the
//!     application still opens when the network is gone,
//!   - there is only one build of the user interface to keep up to date.
//!
//! The address of the local server can be changed with the environment
//! variable `WHOLESALE_APP_URL`, which is handy for testing.

use tauri::{WebviewUrl, WebviewWindowBuilder};

/// The URL of the local server the desktop window opens.
///
/// The installer writes the real address into the shortcut of the
/// application, so this default only matters when the desktop application
/// is started by hand.
const DEFAULT_APP_URL: &str = "http://127.0.0.1:3000";

/// The address of the Vite development server, which is used while the
/// desktop application is developed.
const DEV_APP_URL: &str = "http://localhost:5173";

/// The URL of the local server the desktop window opens.
///
/// The installer writes the real address into the shortcut of the
/// application, so this default only matters when the desktop application
/// is started by hand.
fn app_url() -> String {
    if cfg!(debug_assertions) && std::env::var("WHOLESALE_APP_URL").is_err() {
        return DEV_APP_URL.to_string();
    }

    std::env::var("WHOLESALE_APP_URL")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_APP_URL.to_string())
}

/// Returns the API base URL the desktop shell should talk to.
///
/// The desktop app always uses the local server on the same machine, which
/// is what makes the product work with no internet connection.
#[tauri::command]
fn api_base_url() -> String {
    app_url()
}

/// Returns the host name of the local server.
#[tauri::command]
fn server_host() -> String {
    tauri::Url::parse(&app_url())
        .ok()
        .and_then(|url| url.host_str().map(|host| host.to_string()))
        .unwrap_or_else(|| "127.0.0.1".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            // The window is created here instead of in the configuration file,
            // because its address is only known at runtime.
            let url = app_url();
            let parsed = tauri::Url::parse(&url)
                .map_err(|error| format!("The address '{url}' is not valid: {error}"))?;

            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
                .title("Wholesale Manager")
                .inner_size(1280.0, 800.0)
                .min_inner_size(1024.0, 640.0)
                .resizable(true)
                .center()
                .build()?;

            // Open the developer console in debug builds only.
            #[cfg(debug_assertions)]
            window.open_devtools();

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![api_base_url, server_host])
        .run(tauri::generate_context!())
        .expect("error while running the Wholesale Manager desktop application");
}
