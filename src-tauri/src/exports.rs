use std::{
    fs::{self, File},
    io::{self, Write},
    path::Path,
    sync::Mutex,
};
use tauri::Url;
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, FilePath};

const MAX_EXPORT: usize = 4 * 1024 * 1024;
static SAVE_DIALOG: Mutex<()> = Mutex::new(());

#[tauri::command]
pub fn copy_text(app: tauri::AppHandle, text: String) -> Result<(), &'static str> {
    if text.len() > MAX_EXPORT {
        return Err("Selection too large");
    }
    app.clipboard()
        .write_text(text)
        .map_err(|_| "Clipboard unavailable")
}

fn web_link(input: &str) -> Result<Url, &'static str> {
    let invalid = "Invalid link";
    if input.chars().count() > 4096
        || input
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return Err(invalid);
    }
    let url = Url::parse(input).map_err(|_| invalid)?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.has_host()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(invalid);
    }
    Ok(url)
}

#[tauri::command]
pub async fn open_web_link(url: String) -> Result<(), &'static str> {
    let validated = web_link(&url)?;
    tauri::async_runtime::spawn_blocking(move || {
        tauri_plugin_opener::open_url(validated.as_str(), None::<&str>)
            .map_err(|_| "Could not open link")
    })
    .await
    .map_err(|_| "Opening interrupted")?
}

fn extension(name: &str) -> Result<&str, &'static str> {
    let invalid = "Invalid filename";
    let (stem, ext) = name.split_once('.').ok_or(invalid)?;
    if name.len() > 240
        || stem.trim().is_empty()
        || !stem
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_'))
        || !matches!(
            ext,
            "md" | "csv" | "txt" | "json" | "js" | "ts" | "py" | "rs" | "css" | "html" | "sql"
        )
    {
        return Err(invalid);
    }
    Ok(ext)
}

// Stage beside the selected destination. Existing files survive short writes,
// cancellation or a failed sync. The platform panel confirms replacements.
fn atomic_write(path: &Path, write: impl FnOnce(&mut File) -> io::Result<()>) -> io::Result<()> {
    let parent = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let replace = match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() && !meta.permissions().readonly() => true,
        Ok(_) => return Err(io::ErrorKind::PermissionDenied.into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => false,
        Err(error) => return Err(error),
    };
    let mut staged = tempfile::NamedTempFile::new_in(parent)?;
    write(staged.as_file_mut())?;
    staged.as_file().sync_all()?;
    if replace {
        staged.persist(path)?;
    } else {
        staged.persist_noclobber(path)?;
    }
    Ok(())
}

fn save_to(path: Option<&Path>, ext: &str, content: &str) -> io::Result<bool> {
    let Some(path) = path else { return Ok(false) };
    if !path
        .extension()
        .is_some_and(|x| x.eq_ignore_ascii_case(ext))
    {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    atomic_write(path, |file| file.write_all(content.as_bytes()))?;
    Ok(true)
}

// Only a suggested leaf name crosses IPC. The webview never receives the
// user's path, a filesystem permission or a handle usable by a later request.
#[tauri::command]
pub async fn download_text(
    window: tauri::WebviewWindow,
    name: String,
    content: String,
) -> Result<bool, &'static str> {
    if content.len() > MAX_EXPORT {
        return Err("Export too large");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let ext = extension(&name)?;
        let _dialog = SAVE_DIALOG
            .try_lock()
            .map_err(|_| "Save already in progress")?;
        let selected = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_file_name(&name)
            .add_filter(ext.to_uppercase(), &[ext])
            .blocking_save_file();
        let path = match selected {
            Some(FilePath::Path(path)) => Some(path),
            Some(_) => return Err("Select a local destination"),
            None => None,
        };
        save_to(path.as_deref(), ext, &content).map_err(|_| "Unable to save file")
    })
    .await
    .map_err(|_| "Save interrupted")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn accepts_only_known_text_formats_and_web_links() {
        for name in [
            "../other.md",
            "a\\b.md",
            "a/b.md",
            ".txt",
            "app.command",
            "a.pdf",
            "a.b.md",
            "/tmp/a.md",
            "x\0y.md",
        ] {
            assert!(extension(name).is_err(), "{name}");
        }
        assert_eq!(extension("Εισαγωγή 2_3-4.md").unwrap(), "md");
        for url in [
            "file:///a",
            "javascript:test",
            "data:text/html,hi",
            "custom:example",
            "https://user@example.com",
            "https://a.com\nb",
        ] {
            assert!(web_link(url).is_err());
        }
        assert_eq!(
            web_link("https://example.com/notes#clip").unwrap().scheme(),
            "https"
        );
    }

    #[test]
    fn cancelled_or_failed_exports_preserve_the_destination() -> std::io::Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("script.md");
        let contents = "脚本\n\t 🌊  \n";
        assert!(!save_to(None, "md", contents)?);
        assert!(!path.exists());
        assert!(save_to(Some(&path), "md", contents)?);
        assert_eq!(fs::read(&path)?, contents.as_bytes());
        assert!(save_to(Some(&path), "csv", "replacement").is_err());
        let interrupted = atomic_write(&path, |file| {
            file.write_all(b"partial")?;
            Err(std::io::Error::from(std::io::ErrorKind::Interrupted))
        });
        assert!(interrupted.is_err());
        assert_eq!(fs::read_to_string(&path)?, contents);
        assert_eq!(fs::read_dir(dir.path())?.count(), 1);
        assert!(save_to(Some(&path), "md", "new contents")?);
        assert_eq!(fs::read_to_string(&path)?, "new contents");
        let mut permissions = path.metadata()?.permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions)?;
        assert!(save_to(Some(&path), "md", "unwanted").is_err());
        assert_eq!(fs::read_to_string(&path)?, "new contents");
        Ok(())
    }
}
