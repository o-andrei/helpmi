mod account;
mod sign_in;
mod vault;

use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Never edit a migration that has shipped; add a new numbered file instead.
    let migrations = [
        (1, "init", include_str!("../migrations/0001_init.sql")),
        (2, "study", include_str!("../migrations/0002_study.sql")),
        (3, "drop terms", include_str!("../migrations/0003_drop_terms.sql")),
        (4, "skipped dates", include_str!("../migrations/0004_skipped_dates.sql")),
        (5, "event notes", include_str!("../migrations/0005_event_notes.sql")),
        (6, "reviews", include_str!("../migrations/0006_reviews.sql")),
        (7, "sync", include_str!("../migrations/0007_sync.sql")),
    ]
    .into_iter()
    .map(|(version, description, sql)| Migration {
        version,
        description,
        sql,
        kind: MigrationKind::Up,
    })
    .collect();

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:helpmi.db", migrations)
                .build(),
        )
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .manage(sign_in::SignIns::default())
        .manage(vault::Vault::default())
        .invoke_handler(tauri::generate_handler![
            sign_in::browser_sign_in,
            sign_in::cancel_sign_in,
            account::account_login,
            account::account_new_key,
            account::account_open,
            account::account_recover,
            account::account_password_keys,
            account::account_recovery,
            account::lock_items,
            account::open_items,
            vault::seal,
            vault::unseal
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
