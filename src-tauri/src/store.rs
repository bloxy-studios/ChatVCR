// Each profile owns a separate database with one workspace index. Message
// bodies live in an append-only table so moves never rewrite transcripts.
use rusqlite::{Connection, TransactionBehavior, params};
mod creator;
mod migration;
mod replies;
mod turns;
use creator::{Asset, Channel, Output, Reference, SaveAsset};
pub use migration::{load, migrate};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use turns::{Mode, Turn};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Serialize, Deserialize)]
pub struct Named {
    id: String,
    name: String,
    #[serde(flatten)]
    extra: serde_json::Map<String, Value>,
}

#[derive(Serialize, Deserialize)]
pub struct Preferences {
    group: String,
    sort: String,
    hidden: Vec<String>,
    #[serde(flatten)]
    extra: serde_json::Map<String, Value>,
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
    #[serde(default)]
    mode: Mode,
    #[serde(default, rename = "channelId", skip_serializing_if = "Option::is_none")]
    channel_id: Option<String>,
    #[serde(default)]
    references: Vec<Reference>,
    #[serde(skip_serializing_if = "Option::is_none")]
    brief: Option<Value>,
    #[serde(flatten)]
    extra: serde_json::Map<String, Value>,
    outputs: Vec<Output>,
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
    #[serde(default)]
    assets: Vec<Asset>,
    #[serde(default)]
    channels: Vec<Channel>,
    #[serde(default)]
    kept: Vec<String>,
    #[serde(flatten)]
    extra: serde_json::Map<String, Value>,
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
    Send(Box<Turn>),
    SetReplyState(replies::SetReplyState),
    SaveAsset(SaveAsset),
    Link {
        id: String,
        token: String,
    },
    Sync {
        id: String,
        token: String,
        #[serde(default)]
        retry: bool,
    },
    Advance {
        id: String,
        token: String,
        cursor: usize,
    },
    Unlink {
        id: String,
    },
    Keep {
        id: String,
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
        assets: vec![],
        channels: vec![],
        kept: vec![],
        extra: Default::default(),
        preferences: Preferences {
            group: "By project".into(),
            sort: "Last updated".into(),
            hidden: vec![],
            extra: Default::default(),
        },
    })
}

pub fn thread(db: &Connection, workspace: &str, id: &str) -> Result<Vec<Value>> {
    let data = load(db)?;
    if workspace != data.id || !data.chats.iter().any(|c| c.id == id) {
        return Err("Unknown chat".into());
    }
    let mut statement = db.prepare(
        "SELECT m.body,r.state FROM messages m
        LEFT JOIN reply_state r ON r.workspace=?1 AND r.chat=m.chat AND r.message=m.id
        WHERE m.chat=?2 ORDER BY m.rowid",
    )?;
    let rows = statement.query_map([workspace, id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?))
    })?;
    rows.map(|r| {
        let (body, state) = r?;
        let mut message: Value = serde_json::from_str(&body)?;
        if let Some(state) = state {
            message["replyState"] = serde_json::from_str(&state)?;
        }
        Ok(message)
    })
    .collect()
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
            extra: Default::default(),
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
        if to == "archived" {
            return Ok(());
        }
        let mut reveal = chat.tags.clone();
        reveal.push(
            match chat.mode {
                Mode::Work => "Work",
                Mode::Chat => "Chat",
            }
            .into(),
        );
        if chat.channel_id.is_some() {
            reveal.push("Channel research".into());
        }
        if chat.project.is_some() {
            reveal.push("Project chats".into())
        }
        if to == "pinned" {
            reveal.push("Pinned".into())
        }
        let filter = |kind: &str| match kind {
            "Script" | "Hooks" => "Scripts",
            "Storyboard" => "Storyboards",
            "Voice" => "Voiceovers",
            _ => "Other files",
        };
        for output in &chat.outputs {
            reveal.push(filter(&output.kind).into());
        }
        for asset in self
            .assets
            .iter()
            .filter(|a| a.chat_id.as_ref() == Some(&id))
        {
            reveal.push("Saved drafts".into());
            reveal.push(filter(&asset.kind).into());
        }
        self.preferences.hidden.retain(|v| !reveal.contains(v));
        Ok(())
    }
    fn set_preferences(&mut self, value: Preferences) -> Result<()> {
        if !matches!(
            value.group.as_str(),
            "By project" | "By channel" | "In one list"
        ) || !matches!(value.sort.as_str(), "Manual order" | "Last updated")
            || value.hidden.len() > 11
            || value.hidden.iter().any(|v| {
                !matches!(
                    v.as_str(),
                    "Pinned"
                        | "Projects"
                        | "Chat"
                        | "Work"
                        | "Scripts"
                        | "Storyboards"
                        | "Voiceovers"
                        | "Other files"
                        | "Project chats"
                        | "Channel research"
                        | "Saved drafts"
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
        Action::Send(turn) => data.append(&tx, *turn)?,
        Action::SetReplyState(change) => {
            change.apply(&tx, workspace)?;
            tx.commit()?;
            return Ok(data);
        }
        Action::SaveAsset(asset) => data.save_asset(&tx, asset)?,
        Action::Keep { id } => data.keep(id)?,
        Action::Link { id, token } => data.channel(&id)?.start(&tx, &token, true, false)?,
        Action::Sync { id, token, retry } => data.channel(&id)?.start(&tx, &token, false, retry)?,
        Action::Advance { id, token, cursor } => data.channel(&id)?.advance(&tx, &token, cursor)?,
        Action::Unlink { id } => data.channel(&id)?.unlink(&tx)?,
    }
    migration::write_index(&tx, &data)?;
    tx.commit()?;
    Ok(data)
}
