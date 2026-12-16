use super::store::*;
use rusqlite::Connection;
use serde_json::{Value, json};
fn change(db: &mut Connection, action: Value) -> Result<Workspace> {
    update(db, "demo", serde_json::from_value(action).unwrap())
}
#[test]
fn reopen_after_move_and_send() {
    let file = std::env::temp_dir().join(format!("chatvcr-{}-test.sqlite", std::process::id()));
    {
        let mut db = Connection::open(&file).unwrap();
        migrate(&mut db, true).unwrap();
        change(
            &mut db,
            json!({"kind":"section","id":"s-1","name":" Video ideas "}),
        )
        .unwrap();
        assert!(
            change(
                &mut db,
                json!({"kind":"section","id":"s-2","name":"video IDEAS"})
            )
            .is_err()
        );
        change(&mut db, json!({"kind":"move","id":"demo-01","to":"s-1"})).unwrap();
        assert!(change(&mut db, json!({"kind":"move","id":"demo-01","to":"s-2"})).is_err());
        let send =
            json!({"kind":"send","id":"demo-01","messageId":"m1","role":"user","text":"hello"});
        change(&mut db, send.clone()).unwrap();
        change(&mut db, send).unwrap();
    }
    let mut db = Connection::open(&file).unwrap();
    migrate(&mut db, true).unwrap();
    let data = load(&db).unwrap();
    assert_eq!(data.chats.len(), 12);
    assert_eq!(data.chats[0].placement, "s-1");
    assert_eq!(thread(&db, "demo", "demo-01").unwrap().len(), 7);
    assert!(thread(&db, "local", "demo-01").is_err());
    drop(db);
    std::fs::remove_file(file).unwrap();
}
#[test]
fn local_is_empty_and_invalid_sends_roll_back() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, false).unwrap();
    assert!(load(&db).unwrap().chats.is_empty());
    let send = serde_json::from_value(
        json!({"kind":"send","id":"c1","messageId":"m1","role":"user","text":"  "}),
    )
    .unwrap();
    assert!(update(&mut db, "local", send).is_err());
    assert!(load(&db).unwrap().chats.is_empty());
    assert!(change(&mut db, json!({"kind":"section","id":"s","name":"Test"})).is_err());
}

#[test]
fn manual_order_filters_and_pin_visibility_survive_reload() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    let prefs =
        json!({"group":"By connection","sort":"Manual order","hidden":["Pinned","Codex","Pages"]});
    change(&mut db, json!({"kind":"preferences","value":prefs})).unwrap();
    change(
        &mut db,
        json!({"kind":"swap","id":"demo-01","other":"demo-02"}),
    )
    .unwrap();
    change(&mut db, json!({"kind":"move","id":"demo-01","to":"pinned"})).unwrap();
    assert!(
        change(
            &mut db,
            json!({"kind":"swap","id":"demo-01","other":"demo-02"})
        )
        .is_err()
    );
    migrate(&mut db, true).unwrap();
    let saved = serde_json::to_value(load(&db).unwrap()).unwrap();
    assert_eq!(saved["preferences"]["hidden"], json!(["Codex"]));
    assert_eq!(saved["preferences"]["sort"], "Manual order");
    assert_eq!(saved["chats"][0]["position"], 1);
    assert_eq!(saved["chats"][1]["position"], 0);
    assert_eq!(saved["chats"][0]["placement"], "pinned");
    for destination in ["archived", "recents"] {
        change(
            &mut db,
            json!({"kind":"move","id":"demo-01","to":destination}),
        )
        .unwrap();
        assert_eq!(thread(&db, "demo", "demo-01").unwrap().len(), 6);
    }
}

#[test]
fn first_send_is_atomic_and_checks_project_and_message_identity() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    let mut send = json!({"kind":"send","id":"new","messageId":"msg-new","role":"user","text":"研究\nNotes","project":"missing"});
    assert!(change(&mut db, send.clone()).is_err());
    send["project"] = json!("project-1");
    db.execute_batch("CREATE TRIGGER reject_workspace_update BEFORE UPDATE ON workspace BEGIN SELECT RAISE(ABORT, 'write failed'); END;").unwrap();
    assert!(change(&mut db, send.clone()).is_err());
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM messages WHERE chat='new'",
            [],
            |row| row.get::<_, i64>(0)
        )
        .unwrap(),
        0
    );
    db.execute_batch("DROP TRIGGER reject_workspace_update")
        .unwrap();
    let saved = serde_json::to_value(change(&mut db, send.clone()).unwrap()).unwrap();
    assert_eq!(saved["chats"][12]["title"], "研究");
    assert_eq!(saved["chats"][12]["project"], "project-1");
    send["text"] = json!("different");
    assert!(change(&mut db, send).is_err());
    assert_eq!(thread(&db, "demo", "new").unwrap().len(), 1);
}

#[test]
fn migration_rejects_unknown_versions_and_invalid_preferences() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    assert!(change(&mut db,json!({"kind":"preferences","value":{"group":"missing","sort":"Manual order","hidden":[]}})).is_err());
    assert!(
        change(
            &mut db,
            json!({"kind":"section","id":"s-1","name":"x".repeat(25)})
        )
        .is_err()
    );
    db.pragma_update(None, "user_version", 2).unwrap();
    assert!(migrate(&mut db, true).is_err());
    assert_eq!(load(&db).unwrap().chats.len(), 12);
}
