//! One thing from the app this one grew out of: its data. HyTodo keeps its data under its own
//! identifier, so the first time it starts it brings over whatever NextTodo left in its two folders —
//! the local database, its snapshots, the widget and focus windows' places, the shortcut. Nothing
//! overwrites: a folder that already has something in it is left alone. See docs/desktop.md#从-nexttodo-搬过来.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

/// The identifier NextTodo kept its folders under.
const OLD: &str = "cn.juniexd.nexttodo";

/// Copies the old folders into the new ones, if they are not there yet.
pub fn start(app: &AppHandle) {
    let (Ok(data), Ok(config)) = (app.path().app_data_dir(), app.path().app_config_dir()) else { return };
    for folder in [data, config] {
        let Some(parent) = folder.parent() else { continue };
        let old = parent.join(OLD);
        if !old.is_dir() || used(&folder) {
            continue;
        }
        match copy(&old, &folder) {
            Ok(n) => tracing::info!("brought {n} files over from {OLD}"),
            Err(e) => tracing::warn!("could not bring the old data over: {e}"),
        }
    }
}

/// Whether the app has already kept something there: a folder with any file in it at all.
fn used(folder: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(folder) else { return false };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            return true;
        }
        if path.is_dir() && std::fs::read_dir(&path).is_ok_and(|mut d| d.next().is_some()) {
            return true;
        }
    }
    false
}

/// Every file under `from` into `to`, folders made as they are met. Files already there stay as they
/// are: this runs before the app has written anything, but a half-done copy should not be redone over.
fn copy(from: &Path, to: &Path) -> std::io::Result<usize> {
    let mut done = 0;
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let (src, dst): (PathBuf, PathBuf) = (entry.path(), to.join(entry.file_name()));
        if src.is_dir() {
            done += copy(&src, &dst)?;
        } else if !dst.exists() {
            std::fs::copy(&src, &dst)?;
            done += 1;
        }
    }
    Ok(done)
}
