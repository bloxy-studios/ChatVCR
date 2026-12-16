use super::store::*;
use rusqlite::Connection;
use serde_json::{Value, json};

#[test]
fn upgrades_edited_v1_workspace_once_without_seeding_a_local_profile() {
    for demo in [true, false] {
        let mut db = Connection::open_in_memory().unwrap();
        let id = if demo { "demo" } else { "local" };
        db.execute_batch(
            "CREATE TABLE workspace(id TEXT PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE messages(id TEXT PRIMARY KEY,chat TEXT NOT NULL,body TEXT NOT NULL);
            PRAGMA user_version = 1;",
        )
        .unwrap();
        let old = json!({
            "id":id, "name":"Existing", "tier":"Local", "suggestions":[],
            "projects":[{"id":"project-1","name":"Veyra"}],
            "sections":[{"id":"s-452","name":"研究"}],
            "chats":[{"id":"demo-01","title":"My title","placement":"s-452","position":0,
                "project":"project-1","connection":"ChatVCR","updated":201,"tags":[],
                "outputs":[{"id":"old","name":"User file","type":"File"}],"sources":[]}],
            "preferences":{"group":"By connection","sort":"Manual order","hidden":["Codex","Projects","Other files"]},
            "drafts":{"demo-01":"untouched"}
        });
        db.execute("INSERT INTO workspace VALUES(?1,?2)", (id, old.to_string()))
            .unwrap();
        let body = json!({"role":"user","id":"custom","text":"Plan Shorts Studio App · Veyra"});
        db.execute(
            "INSERT INTO messages VALUES('custom','demo-01',?1)",
            [body.to_string()],
        )
        .unwrap();
        migrate(&mut db, demo).unwrap();
        let saved = serde_json::to_value(load(&db).unwrap()).unwrap();
        assert_eq!(saved["drafts"], old["drafts"]);
        assert_eq!(saved["chats"][0]["outputs"], old["chats"][0]["outputs"]);
        assert_eq!(saved["chats"][0]["placement"], "s-452");
        assert_eq!(saved["projects"][0], old["projects"][0]);
        assert_eq!(saved["preferences"]["group"], "By channel");
        assert_eq!(
            saved["preferences"]["hidden"],
            json!(["Projects", "Other files"])
        );
        assert_eq!(thread(&db, id, "demo-01").unwrap(), vec![body]);
        assert_eq!(
            saved["assets"].as_array().unwrap().len(),
            if demo { 8 } else { 0 }
        );
        assert_eq!(
            saved["channels"].as_array().unwrap().len(),
            if demo { 4 } else { 0 }
        );
        migrate(&mut db, demo).unwrap();
        assert_eq!(saved, serde_json::to_value(load(&db).unwrap()).unwrap());
    }
}

#[test]
fn rejects_an_existing_database_from_the_other_profile() {
    for demo in [false, true] {
        let mut db = Connection::open_in_memory().unwrap();
        migrate(&mut db, demo).unwrap();
        assert!(migrate(&mut db, !demo).is_err());
        migrate(&mut db, demo).unwrap();
        assert_eq!(load(&db).unwrap().chats.is_empty(), !demo);
    }
}

#[test]
fn turn_evidence_and_asset_revisions_are_owned_and_immutable() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    let refs = json!([{"id":"asset-5","version":1}]);
    let mut send = json!({"kind":"send","id":"question","messageId":"q","role":"user",
        "text":"compare","mode":"chat","references":[{"id":"asset-5","version":2}]});
    assert!(change(&mut db, send.clone()).is_err());
    send["references"] = refs.clone();
    change(&mut db, send).unwrap();
    let mut answer = json!({"kind":"send","id":"question","messageId":"a","role":"assistant",
        "text":"Look here","mode":"chat","references":refs,
        "citations":[{"id":"asset-5","version":1,"startSeconds":1}]});
    assert!(change(&mut db, answer.clone()).is_err());
    answer["citations"][0]["startSeconds"] = json!(0);
    change(&mut db, answer.clone()).unwrap();
    change(&mut db, answer).unwrap();
    let messages = thread(&db, "demo", "question").unwrap();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[1]["citations"][0]["startSeconds"], 0);
    let mut revision = json!({"kind":"saveAsset","id":"my-voice","title":"New voice",
        "content":"Try a longer pause","assetKind":"Voice","parentId":"unknown"});
    assert!(change(&mut db, revision.clone()).is_err());
    revision["parentId"] = json!("asset-3");
    let saved = serde_json::to_value(change(&mut db, revision.clone()).unwrap()).unwrap();
    let assets = saved["assets"].as_array().unwrap();
    assert_eq!(assets.len(), 9);
    assert_eq!(assets[0]["version"], 2);
    assert_eq!(assets[0]["chatId"], "chat-5");
    assert!(
        assets.iter().find(|a| a["id"] == "asset-3").unwrap()["content"]
            .as_str()
            .unwrap()
            .starts_with("Warm")
    );
    assert!(change(&mut db, revision).is_err());
}

#[test]
fn saved_storyboard_keeps_structured_shots_and_origin() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    change(
        &mut db,
        json!({
            "kind":"saveAsset","id":"edited-board","title":"Revised storyboard",
            "content":"Updated storyboard notes","assetKind":"Storyboard",
            "chatId":"chat-1","outputId":"output-4"
        }),
    )
    .unwrap();
    let saved = serde_json::to_value(load(&db).unwrap()).unwrap();
    let asset = &saved["assets"][0];
    assert_eq!(asset["chatId"], "chat-1");
    assert_eq!(asset["outputId"], "output-4");
    assert_eq!(asset["shots"].as_array().map(Vec::len), Some(5));

    let mut revised = asset["shots"].clone();
    revised[0]["action"] = json!("A red crab crosses the frame.");
    let mut edit = json!({
        "kind":"saveAsset","id":"crab-board","title":"Crab revision",
        "content":"Revised shot list","assetKind":"Storyboard",
        "parentId":"edited-board","shots":revised
    });
    change(&mut db, edit.clone()).unwrap();
    let reopened = serde_json::to_value(load(&db).unwrap()).unwrap();
    assert_eq!(reopened["assets"][0]["shots"], revised);
    assert_eq!(reopened["assets"][1]["shots"], asset["shots"]);
    edit["id"] = json!("gap");
    edit["shots"][1]["start"] = json!(4);
    assert!(change(&mut db, edit).is_err());
}

#[test]
fn sync_jobs_resume_and_reject_late_or_foreign_results() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    let link = json!({"kind":"link","id":"channel-4","token":"run1"});
    change(&mut db, link.clone()).unwrap();
    assert!(change(&mut db, link).is_err());
    let tick = json!({"kind":"advance","id":"channel-4","token":"run1","cursor":0});
    assert!(
        update(
            &mut db,
            "local",
            serde_json::from_value(tick.clone()).unwrap()
        )
        .is_err()
    );
    change(&mut db, tick.clone()).unwrap();
    migrate(&mut db, true).unwrap();
    let resumed = serde_json::to_value(load(&db).unwrap()).unwrap();
    assert_eq!(resumed["channels"][3]["job"]["cursor"], 1);
    change(&mut db, json!({"kind":"unlink","id":"channel-4"})).unwrap();
    change(
        &mut db,
        json!({"kind":"link","id":"channel-4","token":"run2"}),
    )
    .unwrap();
    assert!(change(&mut db, tick).is_err());
    let saved = serde_json::to_value(load(&db).unwrap()).unwrap();
    assert_eq!(saved["channels"][3]["job"]["token"], "run2");
}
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
        change(&mut db, json!({"kind":"move","id":"chat-1","to":"s-1"})).unwrap();
        assert!(change(&mut db, json!({"kind":"move","id":"chat-1","to":"s-2"})).is_err());
        let send =
            json!({"kind":"send","id":"chat-1","messageId":"m1","role":"user","text":"hello"});
        change(&mut db, send.clone()).unwrap();
        change(&mut db, send).unwrap();
    }
    let mut db = Connection::open(&file).unwrap();
    migrate(&mut db, true).unwrap();
    let data = load(&db).unwrap();
    assert_eq!(data.chats.len(), 12);
    assert_eq!(data.chats[0].placement, "s-1");
    assert_eq!(thread(&db, "demo", "chat-1").unwrap().len(), 7);
    assert!(thread(&db, "local", "chat-1").is_err());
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
fn moving_a_chat_reveals_its_saved_draft_kind() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    change(
        &mut db,
        json!({
            "kind":"send","id":"new-chat","messageId":"msg","role":"user","text":"Narrator notes"
        }),
    )
    .unwrap();
    change(
        &mut db,
        json!({
            "kind":"saveAsset","id":"notes","chatId":"new-chat","assetKind":"Voice",
            "title":"Voice notes","content":"Read softly."
        }),
    )
    .unwrap();
    change(&mut db, json!({"kind":"preferences","value":{
        "group":"In one list","sort":"Last updated","hidden":["Voiceovers","Saved drafts","Scripts"]
    }})).unwrap();
    change(
        &mut db,
        json!({"kind":"move","id":"new-chat","to":"pinned"}),
    )
    .unwrap();
    let saved = serde_json::to_value(load(&db).unwrap()).unwrap();
    assert_eq!(saved["preferences"]["hidden"], json!(["Scripts"]));
}

#[test]
fn manual_order_filters_and_pin_visibility_survive_reload() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    let prefs =
        json!({"group":"By channel","sort":"Manual order","hidden":["Pinned","Chat","Scripts"]});
    change(&mut db, json!({"kind":"preferences","value":prefs})).unwrap();
    change(
        &mut db,
        json!({"kind":"swap","id":"chat-1","other":"chat-2"}),
    )
    .unwrap();
    change(&mut db, json!({"kind":"move","id":"chat-1","to":"pinned"})).unwrap();
    assert!(
        change(
            &mut db,
            json!({"kind":"swap","id":"chat-1","other":"chat-2"})
        )
        .is_err()
    );
    migrate(&mut db, true).unwrap();
    let saved = serde_json::to_value(load(&db).unwrap()).unwrap();
    assert_eq!(saved["preferences"]["hidden"], json!(["Chat"]));
    assert_eq!(saved["preferences"]["sort"], "Manual order");
    assert_eq!(saved["chats"][0]["position"], 1);
    assert_eq!(saved["chats"][1]["position"], 0);
    assert_eq!(saved["chats"][0]["placement"], "pinned");
    for destination in ["archived", "recents"] {
        change(
            &mut db,
            json!({"kind":"move","id":"chat-1","to":destination}),
        )
        .unwrap();
        assert_eq!(thread(&db, "demo", "chat-1").unwrap().len(), 6);
    }
}

#[test]
fn first_send_is_atomic_and_checks_project_and_message_identity() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    let mut send = json!({"kind":"send","id":"new","messageId":"msg-new","role":"user","text":"研究\nNotes","project":"missing"});
    assert!(change(&mut db, send.clone()).is_err());
    send["project"] = json!("creator-1");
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
    assert_eq!(saved["chats"][12]["project"], "creator-1");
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
    db.pragma_update(None, "user_version", 4).unwrap();
    assert!(migrate(&mut db, true).is_err());
    assert_eq!(load(&db).unwrap().chats.len(), 12);
}

#[test]
fn retry_keeps_the_brief_of_the_latest_work_prompt() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    for (prompt, revision, topic, expected) in [
        ("a", 1, "fireflies", "fireflies"),
        ("b", 1, "fossils", "fossils"),
        ("a", 2, "lanterns", "fossils"),
        ("b", 2, "bones", "bones"),
    ] {
        if revision == 1 {
            change(
                &mut db,
                json!({
                    "kind":"send", "id":"work-a", "messageId":prompt,
                    "role":"user", "mode":"work", "text":topic
                }),
            )
            .unwrap();
        }
        let id = format!("answer-{prompt}-{revision}");
        change(&mut db, json!({
            "kind":"send", "id":"work-a", "messageId":id,
            "role":"assistant", "mode":"work", "text":topic, "brief":{"topic":topic},
            "reply":{"runId":id, "revision":revision, "promptId":prompt, "status":"done", "files":[],
                "response":{"version":1, "id":id, "role":"assistant",
                    "blocks":[{"id":"lead","type":"markdown","text":topic}]}}
        })).unwrap();
        let index = serde_json::to_value(load(&db).unwrap()).unwrap();
        let current = index["chats"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == "work-a")
            .unwrap();
        assert_eq!(current["brief"]["topic"], expected);
        let turns = thread(&db, "demo", "work-a").unwrap();
        assert_eq!(turns.last().unwrap()["brief"]["topic"], topic);
    }
}

#[test]
fn v2_reply_state_is_separate_scoped_and_survives_reopening() {
    let mut db = Connection::open_in_memory().unwrap();
    migrate(&mut db, true).unwrap();
    let refs = json!([{"id":"asset-5","version":1}]);
    change(&mut db,json!({"kind":"send","id":"thread-a","role":"user","messageId":"user-a","text":"Hooks?","references":refs})).unwrap();
    // Simulate a v2 user's edited workspace with real messages.
    db.execute_batch("DROP TABLE IF EXISTS reply_state; PRAGMA user_version=2")
        .unwrap();
    let before = thread_before_upgrade(&db);
    migrate(&mut db, true).unwrap();
    assert_eq!(before, thread_before_upgrade(&db));
    let response: Value =
        serde_json::from_str(include_str!("../../fixtures/assistant/response.json")).unwrap();
    let mut send = json!({"kind":"send","id":"thread-a","role":"assistant","messageId":response["id"],"text":"**The opening**","references":refs,
        "reply":{"runId":"run-1","promptId":"user-a","revision":1,"status":"done","files":[],"response":response}});
    let mut wrong = send.clone();
    wrong["reply"]["promptId"] = json!("foreign");
    assert!(change(&mut db, wrong).is_err());
    change(&mut db, send.clone()).unwrap();
    let state = json!({"kind":"setReplyState","id":"thread-a","messageId":"reply-ocean-01","revision":1,"state":{"choices":{"hook":"wave"},"feedback":"helpful"}});
    change(&mut db, state.clone()).unwrap();
    change(&mut db, send.clone()).unwrap();
    for (field, bad) in [
        ("id", json!("other")),
        ("revision", json!(2)),
        ("messageId", json!("user-a")),
        ("state", json!({"choices":{"hook":"foreign"}})),
    ] {
        let mut action = state.clone();
        action[field] = bad;
        assert!(change(&mut db, action).is_err());
    }
    assert!(
        update(
            &mut db,
            "local",
            serde_json::from_value(state.clone()).unwrap()
        )
        .is_err()
    );
    send["messageId"] = json!("answer-2");
    send["reply"]["response"]["id"] = json!("answer-2");
    send["reply"]["runId"] = json!("second-run");
    assert!(change(&mut db, send.clone()).is_err());
    send["reply"]["revision"] = json!(2);
    send["reply"]["status"] = json!("interrupted");
    change(&mut db, send).unwrap();
    migrate(&mut db, true).unwrap();
    let turns = thread(&db, "demo", "thread-a").unwrap();
    assert_eq!(turns[1]["reply"]["response"], response);
    assert_eq!(turns[1]["replyState"], state["state"]);
    assert_eq!(turns[2]["replyState"], json!({"choices":{}}));
    assert_eq!(turns[2]["reply"]["status"], "interrupted");
    let workspace=change(&mut db,json!({"kind":"saveAsset","assetKind":"Script","id":"selected","chatId":"thread-a","messageId":"answer-2","title":"Opening","content":"The wave"})).unwrap();
    assert_eq!(
        serde_json::to_value(workspace).unwrap()["assets"][0]["references"],
        refs
    );
}
fn thread_before_upgrade(db: &Connection) -> String {
    db.query_row("SELECT body FROM messages WHERE id='user-a'", [], |r| {
        r.get(0)
    })
    .unwrap()
}
