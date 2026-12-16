use super::*;

// A channel owns its video catalogue and import cursor. Assets are immutable
// revision rows, including the ordered segments for transcript revisions.
pub fn migrate(db: &mut Connection, demo: bool) -> Result<()> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: i64 = tx.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if matches!(version, 2 | 3) {
        let expected = if demo { "demo" } else { "local" };
        let profile: String = tx.query_row("SELECT id FROM workspace", [], |row| row.get(0))?;
        if profile != expected {
            return Err("Profile mismatch".into());
        }
        if version == 2 {
            replies::migrate(&tx)?;
            tx.commit()?;
        }
        return Ok(());
    }
    if !matches!(version, 0 | 1) {
        return Err("Unsupported workspace version".into());
    }
    if version == 0 {
        tx.execute_batch(
            "CREATE TABLE workspace(id TEXT PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE messages(id TEXT PRIMARY KEY,chat TEXT NOT NULL,body TEXT NOT NULL);
            CREATE INDEX by_chat ON messages(chat);",
        )?;
    }
    tx.execute_batch(
        "CREATE TABLE channels(id TEXT PRIMARY KEY,body TEXT NOT NULL);
        CREATE TABLE assets(id TEXT PRIMARY KEY,body TEXT NOT NULL);
        PRAGMA user_version=2;",
    )?;
    let mut data = initial(demo)?;
    if version == 1 {
        let previous = load(&tx)?;
        if previous.id != data.id {
            return Err("Profile mismatch".into());
        }
        data = upgrade(previous, data);
    } else {
        tx.execute("INSERT INTO workspace VALUES(?1,'{}')", [&data.id])?;
    }
    for chat in &data.chats {
        for message in &chat.messages {
            tx.execute(
                "INSERT INTO messages VALUES(?1,?2,?3)",
                params![message["id"].as_str(), chat.id, message.to_string()],
            )?;
        }
    }
    for channel in &data.channels {
        tx.execute(
            "INSERT INTO channels VALUES(?1,?2)",
            params![channel.id, serde_json::to_string(channel)?],
        )?;
    }
    for asset in data.assets.iter().rev() {
        asset.insert(&tx)?;
    }
    write_index(&tx, &data)?;
    replies::migrate(&tx)?;
    tx.commit()?;
    Ok(())
}

fn upgrade(mut previous: Workspace, seed: Workspace) -> Workspace {
    if previous.preferences.group == "By connection" {
        previous.preferences.group = "By channel".into();
    }
    previous.preferences.hidden.retain(|name| {
        matches!(
            name.as_str(),
            "Pinned" | "Projects" | "Project chats" | "Other files"
        )
    });
    // v1 demo records can contain user-authored turns. Keep those IDs, names
    // and messages verbatim, and append the disjoint creator sample IDs.
    let mut position = previous
        .chats
        .iter()
        .map(|c| c.position)
        .max()
        .unwrap_or(-1);
    for mut chat in seed.chats {
        if !previous.chats.iter().any(|c| c.id == chat.id) {
            position += 1;
            chat.position = position;
            previous.chats.push(chat);
        }
    }
    for project in seed.projects {
        if !previous
            .projects
            .iter()
            .any(|p| p.id == project.id || (p.name == "Locked chats" && p.name == project.name))
        {
            previous.projects.push(project);
        }
    }
    previous.channels = seed.channels;
    previous.assets = seed.assets;
    previous
}

pub(super) fn write_index(db: &Connection, data: &Workspace) -> Result<()> {
    let mut index = serde_json::to_value(data)?;
    if let Some(map) = index.as_object_mut() {
        map.remove("assets");
        map.remove("channels");
    }
    if db.execute(
        "UPDATE workspace SET data=?1 WHERE id=?2",
        params![index.to_string(), data.id],
    )? != 1
    {
        return Err("Profile mismatch".into());
    }
    Ok(())
}
pub fn load(db: &Connection) -> Result<Workspace> {
    let (id, index): (String, String) =
        db.query_row("SELECT id, data FROM workspace", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
    let mut data: Workspace = serde_json::from_str(&index)?;
    if data.id != id {
        return Err("Profile mismatch".into());
    }
    data.channels = records(db, "SELECT body FROM channels ORDER BY rowid")?;
    data.assets = records(db, "SELECT body FROM assets ORDER BY rowid DESC")?;
    Ok(data)
}
fn records<T: serde::de::DeserializeOwned>(db: &Connection, sql: &str) -> Result<Vec<T>> {
    let mut statement = db.prepare(sql)?;
    let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
    rows.map(|r| Ok(serde_json::from_str(&r?)?)).collect()
}
