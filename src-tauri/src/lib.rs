use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Never edit a migration that has shipped; add a new numbered file instead.
    let migrations = [
        (1, "init", include_str!("../migrations/0001_init.sql")),
        (2, "study", include_str!("../migrations/0002_study.sql")),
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
