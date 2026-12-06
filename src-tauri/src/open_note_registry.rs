use log::info;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use crate::mdr_file_op::{self, NoteFileLocation};

static OPEN_NOTE_PATHS: LazyLock<Mutex<HashMap<String, PathBuf>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

pub(crate) fn is_note_open(path: &Path) -> bool {
    let Ok(path) = std::fs::canonicalize(path) else {
        return false;
    };
    OPEN_NOTE_PATHS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .values()
        .any(|open_path| open_path == &path)
}

#[tauri::command]
pub fn report_open_note(
    location: Option<NoteFileLocation>,
    session_id: String,
) -> Result<(), String> {
    if session_id.is_empty() || session_id.len() > 128 {
        return Err("编辑会话标识无效".into());
    }
    let path = location
        .map(|location| {
            let archive =
                mdr_file_op::resolve_note_archive(&location).map_err(|error| error.to_string())?;
            std::fs::canonicalize(archive.archive).map_err(|error| error.to_string())
        })
        .transpose()?;
    let mut open_paths = OPEN_NOTE_PATHS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(path) = path {
        info!("已登记正在编辑的笔记：{}", path.display());
        open_paths.insert(session_id, path);
    } else {
        open_paths.remove(&session_id);
    }
    Ok(())
}
