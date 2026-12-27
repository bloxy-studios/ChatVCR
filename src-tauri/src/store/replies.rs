use super::*;
use std::collections::BTreeMap;

// Message bodies are append-only. Mutable preferences and the uniqueness
// constraints for attempts live outside the transcript.
pub(super) fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE reply_state(
            workspace TEXT NOT NULL,chat TEXT NOT NULL,message TEXT NOT NULL,
            prompt TEXT NOT NULL,revision INTEGER NOT NULL,run TEXT NOT NULL,
            state TEXT NOT NULL,
            PRIMARY KEY(workspace,chat,message),
            UNIQUE(workspace,chat,prompt,revision), UNIQUE(workspace,run)
        );
        PRAGMA user_version=3;",
    )?;
    Ok(())
}

pub(super) fn message(db: &Connection, chat: &str, id: &str, role: &str) -> Result<Value> {
    let json: String = db.query_row(
        "SELECT body FROM messages WHERE chat=?1 AND id=?2",
        params![chat, id],
        |row| row.get(0),
    )?;
    let value: Value = serde_json::from_str(&json)?;
    if value["role"] != role {
        return Err("Invalid turn owner".into());
    }
    Ok(value)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Reply {
    prompt_id: String,
    run_id: String,
    revision: u32,
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    unfinished: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    duration_ms: Option<u32>,
    response: Value,
    files: Vec<File>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    id: String,
    name: String,
    mime: String,
    content: String,
}
fn local_id(id: &str) -> bool {
    id.len() <= 80
        && id.starts_with(|c: char| c.is_ascii_alphanumeric())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}
impl Reply {
    // Attempts are appended in completion order, but a retry still belongs
    // to the original prompt's position in the conversation.
    pub(super) fn has_later_brief(
        &self,
        db: &Connection,
        workspace: &str,
        chat: &str,
    ) -> Result<bool> {
        Ok(db.query_row(
            "SELECT EXISTS(
                SELECT 1 FROM messages p
                JOIN reply_state r ON r.prompt=p.id AND r.chat=p.chat
                JOIN messages a ON a.id=r.message
                WHERE r.workspace=?1 AND p.chat=?2
                AND p.rowid>(SELECT rowid FROM messages WHERE id=?3)
                AND json_type(a.body,'$.brief')='object'
            )",
            params![workspace, chat, self.prompt_id],
            |row| row.get(0),
        )?)
    }

    pub(super) fn register(
        &self,
        db: &Connection,
        workspace: &str,
        chat: &str,
        id: &str,
    ) -> Result<()> {
        message(db, chat, &self.prompt_id, "user")?;
        let blocks = self.response["blocks"]
            .as_array()
            .ok_or("Missing response")?;
        if !local_id(&self.run_id)
            || !matches!(self.status.as_str(), "done" | "interrupted")
            || self.response["id"] != id
            || self.response["role"] != "assistant"
            || self.response["version"] != 1
            || blocks.is_empty()
            || blocks.len() > 64
            || self.response.to_string().len() > 1_060_000
            || self.files.len() > 32
            || self.files.iter().map(|f| f.content.len()).sum::<usize>() > 1_048_576
        {
            return Err("Invalid response".into());
        }
        let mut ids = std::collections::HashSet::new();
        for file in &self.files {
            if !local_id(&file.id)
                || !ids.insert(&file.id)
                || file.content.is_empty()
                || file.content.len() > 256_000
                || !matches!(
                    file.mime.as_str(),
                    "text/plain" | "text/markdown" | "text/csv" | "application/json"
                )
                || file.name.is_empty()
                || file.name.len() > 400
                || file.name.contains(['/', '\\'])
            {
                return Err("Invalid reply file".into());
            }
        }
        let next:u32=db.query_row("SELECT COALESCE(MAX(revision),0)+1 FROM reply_state WHERE workspace=?1 AND chat=?2 AND prompt=?3",params![workspace,chat,self.prompt_id],|r|r.get(0))?;
        if self.revision != next {
            return Err("Stale reply revision".into());
        }
        db.execute("INSERT INTO reply_state(workspace,chat,message,prompt,revision,run,state) VALUES(?1,?2,?3,?4,?5,?6,?7)",
            params![workspace,chat,id,self.prompt_id,self.revision,self.run_id,json!({"choices":{}}).to_string()])?;
        Ok(())
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct State {
    choices: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    feedback: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetReplyState {
    id: String,
    message_id: String,
    revision: u32,
    state: State,
}
impl SetReplyState {
    pub(super) fn apply(self, db: &Connection, workspace: &str) -> Result<()> {
        let owner = message(db, &self.id, &self.message_id, "assistant")?;
        let blocks = owner["reply"]["response"]["blocks"]
            .as_array()
            .ok_or("Invalid reply")?;
        if self.state.choices.len() > blocks.len()
            || !matches!(
                self.state.feedback.as_deref(),
                None | Some("helpful" | "revise")
            )
        {
            return Err("Invalid reply state".into());
        }
        for (key, choice) in &self.state.choices {
            if !blocks.iter().any(|block| {
                block["type"] == "choice"
                    && block["id"] == *key
                    && block["options"]
                        .as_array()
                        .is_some_and(|opts| opts.iter().any(|opt| opt["id"] == *choice))
            }) {
                return Err("Unknown choice".into());
            }
        }
        let changes=db.execute("UPDATE reply_state SET state=?1 WHERE workspace=?2 AND chat=?3 AND message=?4 AND revision=?5",
            params![serde_json::to_string(&self.state)?,workspace,self.id,self.message_id,self.revision])?;
        if changes != 1 {
            return Err("Unknown revision".into());
        }
        Ok(())
    }
}
