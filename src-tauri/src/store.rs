// Each profile owns a separate database with one workspace index. Message
// bodies live in an append-only table so moves never rewrite transcripts.
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Serialize, Deserialize)]
pub struct Named {
    id: String,
    name: String,
}

#[derive(Serialize, Deserialize)]
pub struct Preferences {
    group: String,
    sort: String,
    hidden: Vec<String>,
}

#[derive(Serialize, Deserialize)]
pub struct Chat {
    id: String,
    title: String,
    pub placement: String,
    position: i64,
    updated: i64,
    connection: String,
    tags: Vec<String>,
    project: Option<String>,
    outputs: Vec<Value>,
    sources: Vec<Value>,
    #[serde(default, skip_serializing)]
    messages: Vec<Value>,
}

#[derive(Serialize, Deserialize)]
pub struct Workspace {
    id: String,
    name: String,
    tier: String,
    suggestions: Vec<String>,
    projects: Vec<Named>,
    sections: Vec<Named>,
    pub chats: Vec<Chat>,
    preferences: Preferences,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Section {
        id: String,
        name: String,
    },
    Move {
        id: String,
        to: String,
    },
    Preferences {
        value: Preferences,
    },
    Swap {
        id: String,
        other: String,
    },
    Send {
        id: String,
        #[serde(rename = "messageId")]
        message_id: String,
        role: String,
        text: String,
        project: Option<String>,
    },
}

fn initial(demo: bool) -> Result<Workspace> {
    #[cfg(any(debug_assertions, test))]
    if demo {
        return Ok(serde_json::from_str(include_str!(
            "../../fixtures/demo.json"
        ))?);
    }
    if demo {
        return Err("Demo unavailable".into());
    }
    Ok(Workspace {
        id: "local".into(),
        name: "My Workspace".into(),
        tier: "Local".into(),
        suggestions: vec![],
        projects: vec![],
        sections: vec![],
        chats: vec![],
        preferences: Preferences {
            group: "By project".into(),
            sort: "Last updated".into(),
            hidden: vec!["Codex".into()],
        },
    })
}

pub fn migrate(db: &mut Connection, demo: bool) -> Result<()> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version: i64 = tx.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if version == 1 {
        return Ok(());
    }
    if version != 0 {
        return Err("Unsupported workspace version".into());
    }
    tx.execute_batch(
        "CREATE TABLE workspace(id TEXT PRIMARY KEY, data TEXT NOT NULL);
 CREATE TABLE messages(id TEXT PRIMARY KEY,chat TEXT NOT NULL,body TEXT NOT NULL);
 CREATE INDEX by_chat ON messages(chat);
 PRAGMA user_version=1;",
    )?;
    let data = initial(demo)?;
    tx.execute(
        "INSERT INTO workspace VALUES(?1,?2)",
        params![data.id, serde_json::to_string(&data)?],
    )?;
    for chat in data.chats {
        for message in chat.messages {
            tx.execute(
                "INSERT INTO messages VALUES(?1,?2,?3)",
                params![message["id"].as_str(), chat.id, message.to_string()],
            )?;
        }
    }
    tx.commit()?;
    Ok(())
}

pub fn load(db: &Connection) -> Result<Workspace> {
    let data: String = db.query_row("SELECT data FROM workspace", [], |row| row.get(0))?;
    Ok(serde_json::from_str(&data)?)
}

pub fn thread(db: &Connection, workspace: &str, id: &str) -> Result<Vec<Value>> {
    let data = load(db)?;
    if workspace != data.id || !data.chats.iter().any(|c| c.id == id) {
        return Err("Unknown chat".into());
    }
    let mut statement = db.prepare("SELECT body FROM messages WHERE chat=?1 ORDER BY rowid")?;
    let rows = statement.query_map([id], |row| row.get::<_, String>(0))?;
    rows.map(|r| Ok(serde_json::from_str(&r?)?)).collect()
}
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}
impl Workspace {
    fn chat(&mut self, id: &str) -> Result<&mut Chat> {
        self.chats
            .iter_mut()
            .find(|c| c.id == id)
            .ok_or("Unknown chat".into())
    }
    fn section(&mut self, id: String, name: String) -> Result<()> {
        let name = name.trim();
        if !valid_id(&id)
            || !id.starts_with("s-")
            || name.is_empty()
            || name.chars().count() > 24
            || name.chars().any(char::is_control)
            || self
                .sections
                .iter()
                .any(|s| s.id == id || s.name.to_lowercase() == name.to_lowercase())
        {
            return Err("Invalid section".into());
        }
        self.sections.push(Named {
            id,
            name: name.into(),
        });
        Ok(())
    }
    fn place(&mut self, id: String, to: String) -> Result<()> {
        if !matches!(to.as_str(), "recents" | "pinned" | "archived")
            && !self.sections.iter().any(|s| s.id == to)
        {
            return Err("Unknown destination".into());
        }
        let chat = self.chat(&id)?;
        chat.placement = to.clone();
        let mut reveal = chat.tags.clone();
        reveal.push(chat.connection.clone());
        if chat.project.is_some() {
            reveal.push("Project chats".into())
        }
        if to == "pinned" {
            reveal.push("Pinned".into())
        }
        if to != "archived" {
            self.preferences.hidden.retain(|v| !reveal.contains(v))
        }
        Ok(())
    }
    fn set_preferences(&mut self, value: Preferences) -> Result<()> {
        if !matches!(
            value.group.as_str(),
            "By project" | "By connection" | "In one list"
        ) || !matches!(value.sort.as_str(), "Manual order" | "Last updated")
            || value.hidden.len() > 11
            || value.hidden.iter().any(|v| {
                !matches!(
                    v.as_str(),
                    "Pinned"
                        | "Projects"
                        | "ChatVCR"
                        | "Codex"
                        | "Pages"
                        | "Slides"
                        | "Sheets"
                        | "Other files"
                        | "Project chats"
                        | "Chats from your dot"
                        | "Scheduled runs"
                )
            })
        {
            return Err("Invalid preferences".into());
        }
        self.preferences = value;
        Ok(())
    }
    fn swap(&mut self, id: &str, other: &str) -> Result<()> {
        let first = self.chat(id)?;
        let position = first.position;
        let placement = first.placement.clone();
        let second = self.chat(other)?;
        if second.placement != placement {
            return Err("Different groups".into());
        }
        self.chat(id)?.position = std::mem::replace(&mut second.position, position);
        Ok(())
    }
    fn append(
        &mut self,
        db: &Connection,
        id: String,
        message_id: String,
        role: String,
        text: String,
        project: Option<String>,
    ) -> Result<()> {
        let text = text.trim();
        if !valid_id(&id)
            || !valid_id(&message_id)
            || !matches!(role.as_str(), "user" | "assistant")
            || text.is_empty()
            || text.chars().count() > 32000
        {
            return Err("Invalid message".into());
        }
        let body = json!({"id":message_id,"role":role,"text":text}).to_string();
        let existing: Option<(String, String)> = db
            .query_row(
                "SELECT chat,body FROM messages WHERE id=?1",
                [&message_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((chat, saved)) = existing {
            return if chat == id && saved == body {
                Ok(())
            } else {
                Err("Conflicting message".into())
            };
        }
        let updated = self.chats.iter().map(|c| c.updated).max().unwrap_or(0) + 1;
        if let Some(chat) = self.chats.iter_mut().find(|c| c.id == id) {
            chat.updated = updated;
        } else {
            if role != "user"
                || project
                    .as_ref()
                    .is_some_and(|p| !self.projects.iter().any(|x| x.id == *p))
            {
                return Err("Invalid new chat".into());
            }
            let title = text
                .lines()
                .next()
                .unwrap_or_default()
                .chars()
                .take(64)
                .collect();
            self.chats.push(Chat {
                id: id.clone(),
                title,
                updated,
                position: self.chats.len() as i64,
                placement: "recents".into(),
                connection: "ChatVCR".into(),
                tags: vec![],
                project,
                outputs: vec![],
                sources: vec![],
                messages: vec![],
            });
            self.place(id.clone(), "recents".into())?;
        }
        db.execute(
            "INSERT INTO messages VALUES(?1,?2,?3)",
            params![message_id, id, body],
        )?;
        Ok(())
    }
}

pub fn update(db: &mut Connection, workspace: &str, action: Action) -> Result<Workspace> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut data = load(&tx)?;
    if data.id != workspace {
        return Err("Unknown workspace".into());
    }
    match action {
        Action::Section { id, name } => data.section(id, name)?,
        Action::Move { id, to } => data.place(id, to)?,
        Action::Preferences { value } => data.set_preferences(value)?,
        Action::Swap { id, other } => data.swap(&id, &other)?,
        Action::Send {
            id,
            message_id,
            role,
            text,
            project,
        } => data.append(&tx, id, message_id, role, text, project)?,
    }
    tx.execute(
        "UPDATE workspace SET data=?1 WHERE id=?2",
        params![serde_json::to_string(&data)?, workspace],
    )?;
    tx.commit()?;
    Ok(data)
}
