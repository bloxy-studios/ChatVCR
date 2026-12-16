use super::*;
use rusqlite::OptionalExtension;

#[derive(Serialize, Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub(super) enum Mode {
    #[default]
    Chat,
    Work,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    reply: Option<replies::Reply>,
    edit_of: Option<String>,
    id: String,
    message_id: String,
    role: String,
    text: String,
    project: Option<String>,
    #[serde(default)]
    mode: Mode,
    #[serde(default)]
    references: Vec<Reference>,
    #[serde(default)]
    citations: Vec<Reference>,
    #[serde(default)]
    outputs: Vec<Output>,
    brief: Option<Value>,
    channel_id: Option<String>,
}
impl Turn {
    fn body(&self) -> Value {
        let text = if self.reply.is_some() {
            self.text.as_str()
        } else {
            self.text.trim()
        };
        let mut body = json!({"id":self.message_id,"role":self.role,"text":text,"mode":self.mode,
            "project":self.project,"channelId":self.channel_id,"brief":self.brief,
            "references":self.references,"citations":self.citations,
            "outputIds":self.outputs.iter().map(|o|&o.id).collect::<Vec<_>>()});
        if let Some(reply) = &self.reply {
            body["reply"] = json!(reply);
        }
        if let Some(edit) = &self.edit_of {
            body["editOf"] = json!(edit);
        }
        body
    }
    fn validate(&self, data: &Workspace) -> Result<()> {
        if !valid_id(&self.id)
            || self.id == "temporary"
            || !valid_id(&self.message_id)
            || !matches!(self.role.as_str(), "user" | "assistant")
            || self.text.trim().is_empty()
            || (self.reply.is_none() && self.text.chars().count() > 32_000)
            || (self.reply.is_some() && (self.role != "assistant" || self.text.len() > 2_200_000))
            || (self.edit_of.is_some() && self.role != "user")
            || self.references.len() > 32
            || self.outputs.len() > 12
            || self.citations.len() > 32
            || self
                .brief
                .as_ref()
                .is_some_and(|b| !b.is_object() || b.to_string().len() > 32000)
            || self
                .project
                .as_ref()
                .is_some_and(|p| !data.projects.iter().any(|x| x.id == *p))
            || self
                .channel_id
                .as_ref()
                .is_some_and(|id| !data.channels.iter().any(|c| c.id == *id && c.linked))
        {
            return Err("Invalid message".into());
        }
        for reference in &self.references {
            let asset = data
                .assets
                .iter()
                .find(|a| a.id == reference.id && a.version == reference.version)
                .ok_or("Missing asset revision")?;
            if asset
                .channel_id
                .as_ref()
                .is_some_and(|id| !data.channels.iter().any(|c| c.id == *id && c.linked))
                && !data.kept.contains(&asset.id)
            {
                return Err("Unlinked source".into());
            }
        }
        for citation in &self.citations {
            if !self
                .references
                .iter()
                .any(|r| r.id == citation.id && r.version == citation.version)
            {
                return Err("Unselected citation".into());
            }
            let seconds = citation.start_seconds.ok_or("Missing time")?;
            let valid = data
                .assets
                .iter()
                .find(|a| a.id == citation.id && a.kind == "Transcript")
                .and_then(|a| a.details.get("segments"))
                .and_then(Value::as_array)
                .is_some_and(|segments| segments.iter().any(|s| s["startSeconds"] == seconds));
            if !valid {
                return Err("Invalid citation".into());
            }
        }
        let mut ids = std::collections::HashSet::new();
        for output in &self.outputs {
            if self.role != "assistant"
                || !matches!(self.mode, Mode::Work)
                || !valid_id(&output.id)
                || !ids.insert(&output.id)
                || data
                    .chats
                    .iter()
                    .any(|c| c.outputs.iter().any(|o| o.id == output.id))
                || output.name.trim().is_empty()
                || output.name.len() > 512
                || output.format != "Doc"
                || output
                    .content
                    .as_ref()
                    .is_none_or(|s| s.trim().is_empty() || s.len() > 256000)
                || output.details.keys().any(|k| k != "shots")
                || output
                    .details
                    .get("shots")
                    .is_some_and(|s| !creator::valid_shots(&output.kind, s))
            {
                return Err("Invalid output".into());
            }
        }
        Ok(())
    }
}
impl Chat {
    fn add_source(&mut self, name: &str, id: &str) {
        let key = name.to_ascii_lowercase();
        if let Some(group) = self.sources.iter_mut().find(|g| g["id"] == key) {
            if let Some(entries) = group["entries"].as_array_mut()
                && !entries.iter().any(|e| e == id)
            {
                entries.push(json!(id));
            }
        } else {
            self.sources
                .push(json!({"id":key,"name":name,"entries":[id]}));
        }
    }
}

impl Workspace {
    pub(super) fn append(&mut self, db: &Connection, mut turn: Turn) -> Result<()> {
        let body = turn.body().to_string();
        let existing: Option<(String, String)> = db
            .query_row(
                "SELECT chat,body FROM messages WHERE id=?1",
                [&turn.message_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((chat, saved)) = existing {
            return if chat == turn.id && saved == body {
                Ok(())
            } else {
                Err("Conflicting message".into())
            };
        }
        turn.validate(self)?;
        if let Some(edit) = &turn.edit_of {
            replies::message(db, &turn.id, edit, "user")?;
        }
        if let Some(reply) = &turn.reply {
            reply.register(db, &self.id, &turn.id, &turn.message_id)?;
        }
        let updated = self.chats.iter().map(|c| c.updated).max().unwrap_or(0) + 1;
        let new = !self.chats.iter().any(|c| c.id == turn.id);
        if new {
            if turn.role != "user" {
                return Err("Invalid new chat".into());
            }
            self.chats.push(Chat {
                id: turn.id.clone(),
                title: turn
                    .text
                    .trim()
                    .lines()
                    .next()
                    .unwrap_or_default()
                    .chars()
                    .take(64)
                    .collect(),
                updated,
                position: self.chats.len() as i64,
                placement: "recents".into(),
                connection: "ChatVCR".into(),
                tags: vec![],
                project: turn.project,
                mode: turn.mode,
                references: vec![],
                channel_id: None,
                brief: None,
                extra: Default::default(),
                outputs: vec![],
                sources: vec![],
                messages: vec![],
            });
        }
        let chat = self
            .chats
            .iter_mut()
            .find(|c| c.id == turn.id)
            .ok_or("Missing chat")?;
        chat.updated = updated;
        if turn.role == "user" {
            chat.mode = turn.mode;
            chat.references.clone_from(&turn.references);
            if chat.channel_id.is_none() {
                chat.channel_id.clone_from(&turn.channel_id);
            }
        }
        if let Some(channel) = &turn.channel_id {
            chat.add_source("Channels", channel);
        }
        for reference in &turn.references {
            let asset = self
                .assets
                .iter()
                .find(|a| a.id == reference.id)
                .ok_or("Missing asset")?;
            let group = if asset.kind == "Transcript" {
                "Transcripts"
            } else {
                "Library"
            };
            chat.add_source(group, &reference.id);
        }
        for output in &mut turn.outputs {
            output
                .details
                .insert("references".into(), json!(turn.references));
            output.details.insert("brief".into(), json!(turn.brief));
        }
        let keep_current = match &turn.reply {
            Some(reply) if turn.brief.is_some() => reply.has_later_brief(db, &self.id, &turn.id)?,
            _ => false,
        };
        if turn.brief.is_some() && !keep_current {
            chat.brief = turn.brief;
        }
        chat.outputs.splice(0..0, turn.outputs);
        if new {
            self.place(turn.id.clone(), "recents".into())?;
        }
        db.execute(
            "INSERT INTO messages VALUES(?1,?2,?3)",
            params![turn.message_id, turn.id, body],
        )?;
        Ok(())
    }
}
