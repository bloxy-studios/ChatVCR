use super::*;
use serde_json::Map;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub(super) struct Reference {
    pub id: String,
    pub version: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_seconds: Option<u32>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Output {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub kind: String,
    #[serde(rename = "type")]
    pub format: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(flatten)]
    pub details: Map<String, Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Asset {
    pub id: String,
    pub version: u32,
    title: String,
    source: String,
    pub kind: String,
    content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chat_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    root_id: Option<String>,
    #[serde(flatten)]
    pub details: Map<String, Value>,
}
impl Asset {
    pub fn insert(&self, db: &Connection) -> Result<()> {
        db.execute(
            "INSERT INTO assets VALUES(?1,?2)",
            params![self.id, serde_json::to_string(self)?],
        )?;
        Ok(())
    }
    fn root(&self) -> &str {
        self.root_id.as_deref().unwrap_or(&self.id)
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAsset {
    message_id: Option<String>,
    id: String,
    title: String,
    content: String,
    asset_kind: String,
    chat_id: Option<String>,
    output_id: Option<String>,
    parent_id: Option<String>,
    shots: Option<Value>,
}

pub(super) fn valid_shots(kind: &str, shots: &Value) -> bool {
    let Some(rows) = shots.as_array() else {
        return false;
    };
    if kind != "Storyboard"
        || rows.is_empty()
        || rows.len() > 600
        || shots.to_string().len() > 64_000
    {
        return false;
    }
    let mut ids = std::collections::HashSet::new();
    let mut start = 0;
    for row in rows {
        let (Some(id), Some(end)) = (row["id"].as_str(), row["end"].as_u64()) else {
            return false;
        };
        if !valid_id(id)
            || !ids.insert(id)
            || row["start"].as_u64() != Some(start)
            || end <= start
            || end > 600
            || row["action"].as_str().is_none_or(|s| s.trim().is_empty())
            || ["framing", "motion", "sound", "transition"]
                .iter()
                .any(|key| row.get(key).is_some_and(|s| !s.is_string()))
        {
            return false;
        }
        start = end;
    }
    true
}
fn now() -> Result<u64> {
    Ok(SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs())
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Step {
    status: String,
    ready_transcript_count: u32,
    error: String,
    failed_ids: Vec<String>,
    delay_ms: u64,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Job {
    token: String,
    cursor: usize,
    failed_ids: Vec<String>,
    retry: bool,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Channel {
    pub id: String,
    pub linked: bool,
    status: String,
    ready_transcript_count: u32,
    synced_at: u64,
    #[serde(default)]
    error: String,
    #[serde(default)]
    failed_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    job: Option<Job>,
    #[serde(default)]
    plan: Vec<Step>,
    #[serde(default)]
    retry_plan: Vec<Step>,
    #[serde(flatten)]
    details: Map<String, Value>,
}
impl Channel {
    fn write(&self, db: &Connection) -> Result<()> {
        if db.execute(
            "UPDATE channels SET body=?1 WHERE id=?2",
            params![serde_json::to_string(self)?, self.id],
        )? != 1
        {
            return Err("Unknown channel".into());
        }
        Ok(())
    }
    pub fn unlink(&mut self, db: &Connection) -> Result<()> {
        self.linked = false;
        self.job = None;
        self.status = "unavailable".into();
        self.write(db)
    }
    pub fn start(&mut self, db: &Connection, token: &str, link: bool, retry: bool) -> Result<()> {
        if link == self.linked || !valid_id(token) || self.job.is_some() || self.plan.is_empty() {
            return Err("Invalid sync request".into());
        }
        self.linked = true;
        self.status = "queued".into();
        self.error.clear();
        self.job = Some(Job {
            token: token.into(),
            cursor: 0,
            failed_ids: self.failed_ids.clone(),
            retry,
        });
        self.write(db)
    }
    pub fn advance(&mut self, db: &Connection, token: &str, cursor: usize) -> Result<()> {
        let job = self.job.as_mut().ok_or("No job")?;
        if !self.linked || job.token != token || job.cursor != cursor {
            return Err("Stale job".into());
        }
        let plan = if job.retry && !self.retry_plan.is_empty() {
            &self.retry_plan
        } else {
            &self.plan
        };
        let step = plan.get(cursor).ok_or("Bad cursor")?;
        self.ready_transcript_count = step.ready_transcript_count;
        self.status.clone_from(&step.status);
        self.error.clone_from(&step.error);
        job.cursor += 1;
        if job.cursor == plan.len() {
            self.synced_at = now()?;
            self.failed_ids.clone_from(&step.failed_ids);
            self.job = None;
        }
        self.write(db)
    }
}
impl Workspace {
    pub(super) fn channel(&mut self, id: &str) -> Result<&mut Channel> {
        self.channels
            .iter_mut()
            .find(|c| c.id == id)
            .ok_or("Unknown channel".into())
    }
    pub(super) fn keep(&mut self, id: String) -> Result<()> {
        let asset = self
            .assets
            .iter()
            .find(|a| a.id == id && a.kind == "Transcript")
            .ok_or("Unknown transcript")?;
        if !asset
            .details
            .get("segments")
            .and_then(Value::as_array)
            .is_some_and(|s| !s.is_empty())
        {
            return Err("Unavailable transcript".into());
        }
        if !self.kept.contains(&id) {
            self.kept.push(id);
        }
        Ok(())
    }
    pub(super) fn save_asset(&mut self, db: &Connection, request: SaveAsset) -> Result<()> {
        let SaveAsset {
            message_id,
            id,
            title,
            content,
            asset_kind,
            chat_id,
            output_id,
            parent_id,
            shots,
        } = request;
        if !valid_id(&id)
            || self.channels.iter().any(|c| c.id == id)
            || title.trim().is_empty()
            || title.chars().count() > 180
            || content.trim().is_empty()
            || content.len() > 256_000
            || !matches!(
                asset_kind.as_str(),
                "Voice"
                    | "Script"
                    | "Character"
                    | "Hooks"
                    | "Storyboard"
                    | "Visual"
                    | "Image prompts"
                    | "Video prompts"
                    | "Packaging"
            )
        {
            return Err("Invalid asset".into());
        }
        let mut details = Map::new();
        let mut origin = chat_id;
        let mut version = 1;
        let mut root_id = None;
        let mut source = String::from("Local draft");
        if let Some(parent_id) = parent_id {
            let parent = self
                .assets
                .iter()
                .find(|a| a.id == parent_id && a.kind == asset_kind)
                .ok_or("Unknown revision")?;
            origin.clone_from(&parent.chat_id);
            source.clone_from(&parent.source);
            version = self
                .assets
                .iter()
                .filter(|a| a.root() == parent.root())
                .map(|a| a.version)
                .max()
                .unwrap_or(0)
                + 1;
            root_id = Some(parent.root().into());
            details.clone_from(&parent.details);
            details.insert("parentId".into(), json!(parent_id));
        } else if let Some(ref chat_id) = origin {
            let chat = self
                .chats
                .iter()
                .find(|c| c.id == *chat_id)
                .ok_or("Missing origin")?;
            source.clone_from(&chat.title);
            if let Some(message_id) = message_id {
                if output_id.is_some() {
                    return Err("Ambiguous origin".into());
                }
                let owner = replies::message(db, chat_id, &message_id, "assistant")?;
                details.insert("messageId".into(), json!(message_id));
                details.insert("references".into(), owner["references"].clone());
            } else if let Some(output_id) = output_id {
                let output = chat
                    .outputs
                    .iter()
                    .find(|o| o.id == output_id && o.kind == asset_kind)
                    .ok_or("Missing output")?;
                let source = output
                    .details
                    .get("assetId")
                    .and_then(Value::as_str)
                    .and_then(|id| self.assets.iter().find(|a| a.id == id));
                for key in ["shots", "brief", "references"] {
                    if let Some(value) =
                        output.details.get(key).or_else(|| source?.details.get(key))
                    {
                        details.insert(key.into(), value.clone());
                    }
                }
                details.insert("outputId".into(), json!(output_id));
            }
        } else if output_id.is_some() || message_id.is_some() {
            return Err("Missing origin".into());
        }
        if let Some(shots) = shots {
            if !valid_shots(&asset_kind, &shots) {
                return Err("Invalid storyboard".into());
            }
            details.insert("shots".into(), shots);
        }
        let asset = Asset {
            id,
            chat_id: origin,
            channel_id: None,
            root_id,
            version,
            kind: asset_kind,
            title: title.trim().into(),
            content,
            source,
            details,
        };
        asset.insert(db)?;
        self.assets.insert(0, asset);
        Ok(())
    }
}
