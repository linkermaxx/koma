//! Koma desktop shell: the whole converter is the web page in `../src`.
//! Rust only adds what a browser cannot do: write files anywhere,
//! find a plugged-in e-reader, and eject it.

use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request};

/// Decodes the `encodeURIComponent` path sent in the `x-path` header (headers must be ASCII).
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let hex = b
            .get(i + 1..i + 3)
            .and_then(|h| std::str::from_utf8(h).ok());
        match hex
            .filter(|_| b[i] == b'%')
            .and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            Some(v) => {
                out.push(v);
                i += 3;
            }
            None => {
                out.push(b[i]);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Writes the raw request body (a converted book) to the path in the `x-path` header.
#[tauri::command]
fn write_file(request: Request<'_>) -> Result<(), String> {
    let path = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .ok_or("missing path")?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected binary data".into());
    };
    let path = PathBuf::from(path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, data).map_err(|e| e.to_string())
}

#[derive(Serialize)]
struct Reader {
    name: String,
    brand: String,
    path: String,
    /// Folder inside the device where books go ("" = root).
    folder: String,
}

/// Recognises an e-reader from a mounted volume.
fn detect(root: &Path) -> Option<Reader> {
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| root.to_string_lossy().into_owned());
    let lower = name.to_lowercase();
    let has = |p: &str| root.join(p).exists();
    let (brand, folder) = if has(".kobo") {
        ("Kobo", "")
    } else if lower.contains("kindle") || (has("documents") && has("system") && has("audible")) {
        ("Kindle", "documents")
    } else if lower.contains("pocketbook") || has("system/config/Activations") {
        ("PocketBook", "Books")
    } else if lower.contains("tolino") {
        ("Tolino", "Books")
    } else if lower.contains("nook") {
        ("Nook", "NOOK/Books")
    } else {
        return None;
    };
    Some(Reader {
        name,
        brand: brand.into(),
        path: root.to_string_lossy().into_owned(),
        folder: folder.into(),
    })
}

fn mounted_volumes() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    #[cfg(target_os = "macos")]
    if let Ok(rd) = std::fs::read_dir("/Volumes") {
        roots.extend(rd.flatten().map(|e| e.path()));
    }
    #[cfg(target_os = "linux")]
    for base in ["/media", "/run/media"] {
        if let Ok(users) = std::fs::read_dir(base) {
            for u in users.flatten() {
                if let Ok(rd) = std::fs::read_dir(u.path()) {
                    roots.extend(rd.flatten().map(|e| e.path()));
                }
            }
        }
    }
    #[cfg(target_os = "windows")]
    for letter in b'D'..=b'Z' {
        let p = PathBuf::from(format!("{}:\\", letter as char));
        if p.exists() {
            roots.push(p);
        }
    }
    roots
}

#[tauri::command]
fn list_readers() -> Vec<Reader> {
    mounted_volumes()
        .iter()
        .filter_map(|r| detect(r.as_path()))
        .collect()
}

/// Safely ejects the device (macOS and Linux; Windows users eject from Explorer).
#[tauri::command]
fn eject(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("diskutil")
        .args(["eject", &path])
        .status();
    #[cfg(target_os = "linux")]
    let status = std::process::Command::new("umount").arg(&path).status();
    #[cfg(target_os = "windows")]
    let status: std::io::Result<std::process::ExitStatus> =
        Err(std::io::Error::new(std::io::ErrorKind::Unsupported, path));
    match status {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(format!("eject failed ({s})")),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![write_file, list_readers, eject])
        .run(tauri::generate_context!())
        .expect("error while running Koma");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_paths() {
        assert_eq!(
            percent_decode("%2FUsers%2FOne%20Piece.epub"),
            "/Users/One Piece.epub"
        );
        assert_eq!(
            percent_decode("caf%C3%A9%20%E6%BC%AB%E7%94%BB"),
            "café 漫画"
        );
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
    }

    #[test]
    fn recognises_a_kobo() {
        let dir = std::env::temp_dir().join("koma-test-KOBOeReader");
        std::fs::create_dir_all(dir.join(".kobo")).unwrap();
        let r = detect(&dir).expect("kobo detected");
        assert_eq!(r.brand, "Kobo");
        assert_eq!(r.folder, "");
        std::fs::remove_dir_all(&dir).ok();
    }
}
