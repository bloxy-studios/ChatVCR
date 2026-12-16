mod exports;
mod store;
#[cfg(test)]
mod tests;

use rusqlite::Connection;
use store::{Action, Workspace};
use tauri::Manager;

async fn database<T: Send + 'static>(
    app: tauri::AppHandle,
    operation: impl FnOnce(&mut Connection) -> store::Result<T> + Send + 'static,
) -> Result<T, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Workspace folder unavailable")?;
    let demo = cfg!(debug_assertions) && std::env::var("CHATVCR_PROFILE").as_deref() == Ok("demo");
    tauri::async_runtime::spawn_blocking(move || {
        let run = || -> store::Result<T> {
            std::fs::create_dir_all(&dir)?;
            let mut db = Connection::open(dir.join(if demo {
                "demo.sqlite3"
            } else {
                "local.sqlite3"
            }))?;
            store::migrate(&mut db, demo)?;
            operation(&mut db)
        };
        run().map_err(|_| "Could not access your local workspace. Please retry.".to_string())
    })
    .await
    .map_err(|_| "Workspace task interrupted")?
}

#[tauri::command]
async fn load_workspace(app: tauri::AppHandle) -> Result<Workspace, String> {
    database(app, |db| store::load(db)).await
}
#[tauri::command]
async fn fetch_thread(
    app: tauri::AppHandle,
    workspace: String,
    id: String,
) -> Result<Vec<serde_json::Value>, String> {
    database(app, move |db| store::thread(db, &workspace, &id)).await
}
#[tauri::command]
async fn change_workspace(
    app: tauri::AppHandle,
    workspace: String,
    action: Action,
) -> Result<Workspace, String> {
    database(app, move |db| store::update(db, &workspace, action)).await
}
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            exports::download_text,
            exports::copy_text,
            exports::open_web_link,
            load_workspace,
            fetch_thread,
            change_workspace
        ])
        .run(tauri::generate_context!())
        .expect("Unable to launch ChatVCR");
}
