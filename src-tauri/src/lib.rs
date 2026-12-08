//! Koma desktop shell: the whole converter is the web page in `../src`.
//! Rust only adds what a browser cannot do: write files anywhere,
//! find a plugged-in e-reader, list or delete the books on it, and eject it.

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

/// Book files shown in the e-reader's list (and the only ones that can be deleted).
const BOOK_EXTS: [&str; 7] = [
    ".kepub.epub",
    ".epub",
    ".cbz",
    ".azw3",
    ".mobi",
    ".azw",
    ".pdf",
];

fn is_book(name: &str) -> bool {
    let lower = name.to_lowercase();
    !lower.starts_with('.') && BOOK_EXTS.iter().any(|e| lower.ends_with(e))
}

#[derive(Serialize, Debug)]
struct Book {
    /// Path relative to the reader's book folder, with `/` separators.
    name: String,
    /// Full path, as passed back to `delete_book`.
    path: String,
    size: u64,
}

/// Lists the books under `dir`, a few folders deep, skipping hidden folders
/// (the reader's own `.kobo`, `system`…) and never following symlinks.
fn books_in(dir: &Path) -> Vec<Book> {
    fn walk(base: &Path, dir: &Path, depth: u32, out: &mut Vec<Book>) {
        let Ok(rd) = std::fs::read_dir(dir) else {
            return;
        };
        for e in rd.flatten() {
            let Ok(meta) = std::fs::symlink_metadata(e.path()) else {
                continue;
            };
            let name = e.file_name().to_string_lossy().into_owned();
            if meta.is_dir() {
                if depth < 4 && !name.starts_with('.') && !name.starts_with('$') {
                    walk(base, &e.path(), depth + 1, out);
                }
            } else if meta.is_file() && is_book(&name) && out.len() < 5000 {
                let rel = e.path();
                let rel = rel.strip_prefix(base).unwrap_or(&rel);
                out.push(Book {
                    name: rel.to_string_lossy().replace('\\', "/"),
                    path: e.path().to_string_lossy().into_owned(),
                    size: meta.len(),
                });
            }
        }
    }
    let mut out = Vec::new();
    walk(dir, dir, 0, &mut out);
    out.sort_by_key(|b| b.name.to_lowercase());
    out
}

fn book_folder(r: &Reader) -> PathBuf {
    Path::new(&r.path).join(&r.folder)
}

/// Returns `path` only if it is a book file strictly inside one of `roots`,
/// after resolving `..` and symlinks: anything else is refused.
fn book_inside(path: &Path, roots: &[PathBuf]) -> Result<PathBuf, String> {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return Err("file not found".into());
    };
    if !meta.is_file() {
        return Err("not a file".into());
    }
    let real = path.canonicalize().map_err(|e| e.to_string())?;
    let name = real.file_name().unwrap_or_default().to_string_lossy();
    if !is_book(&name) {
        return Err("not a book".into());
    }
    let inside = roots
        .iter()
        .filter_map(|root| root.canonicalize().ok())
        .any(|root| real.starts_with(&root) && real != root);
    if inside {
        Ok(real)
    } else {
        Err("not on a connected e-reader".into())
    }
}

/// Books in the book folder of the plugged-in reader mounted at `path`.
#[tauri::command]
fn list_books(path: String) -> Result<Vec<Book>, String> {
    let reader = list_readers()
        .into_iter()
        .find(|r| r.path == path)
        .ok_or("e-reader not connected")?;
    Ok(books_in(&book_folder(&reader)))
}

/// Deletes one book, only if it sits inside a currently connected reader's book folder.
#[tauri::command]
fn delete_book(path: String) -> Result<(), String> {
    let roots: Vec<PathBuf> = list_readers().iter().map(book_folder).collect();
    let file = book_inside(Path::new(&path), &roots)?;
    std::fs::remove_file(file).map_err(|e| e.to_string())
}

/// Windows: flush, lock and dismount the volume, then ask the drive to eject,
/// so the e-reader can be unplugged safely (`path` is like `E:\`).
#[cfg(target_os = "windows")]
fn eject_windows(path: &str) -> Result<(), String> {
    use std::ffi::c_void;
    type Handle = *mut c_void;
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateFileW(
            name: *const u16,
            access: u32,
            share: u32,
            security: *mut c_void,
            disposition: u32,
            flags: u32,
            template: Handle,
        ) -> Handle;
        fn DeviceIoControl(
            device: Handle,
            code: u32,
            in_buf: *const c_void,
            in_size: u32,
            out_buf: *mut c_void,
            out_size: u32,
            returned: *mut u32,
            overlapped: *mut c_void,
        ) -> i32;
        fn FlushFileBuffers(file: Handle) -> i32;
        fn CloseHandle(handle: Handle) -> i32;
    }
    const GENERIC_READ: u32 = 0x8000_0000;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const FILE_SHARE_READ_WRITE: u32 = 0x3;
    const OPEN_EXISTING: u32 = 3;
    const FSCTL_LOCK_VOLUME: u32 = 0x0009_0018;
    const FSCTL_DISMOUNT_VOLUME: u32 = 0x0009_0020;
    const IOCTL_STORAGE_MEDIA_REMOVAL: u32 = 0x002D_4804;
    const IOCTL_STORAGE_EJECT_MEDIA: u32 = 0x002D_4808;

    let b = path.as_bytes();
    if b.len() < 2 || !b[0].is_ascii_alphabetic() || b[1] != b':' {
        return Err("not a drive".into());
    }
    let volume: Vec<u16> = format!("\\\\.\\{}:", b[0] as char)
        .encode_utf16()
        .chain(Some(0))
        .collect();
    // SAFETY: plain Win32 calls on a handle we open and always close.
    unsafe {
        let h = CreateFileW(
            volume.as_ptr(),
            GENERIC_READ | GENERIC_WRITE,
            FILE_SHARE_READ_WRITE,
            std::ptr::null_mut(),
            OPEN_EXISTING,
            0,
            std::ptr::null_mut(),
        );
        if h.is_null() || h as isize == -1 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let mut n = 0u32;
        let ioctl = |code: u32, input: *const c_void, size: u32, n: &mut u32| {
            DeviceIoControl(
                h,
                code,
                input,
                size,
                std::ptr::null_mut(),
                0,
                n,
                std::ptr::null_mut(),
            ) != 0
        };
        FlushFileBuffers(h);
        // Another program may be finishing a write: retry the lock for a few seconds.
        let mut locked = false;
        for _ in 0..20 {
            if ioctl(FSCTL_LOCK_VOLUME, std::ptr::null(), 0, &mut n) {
                locked = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
        let result = if !locked {
            Err("the e-reader is in use".to_string())
        } else if !ioctl(FSCTL_DISMOUNT_VOLUME, std::ptr::null(), 0, &mut n) {
            Err(std::io::Error::last_os_error().to_string())
        } else {
            let allow: u8 = 0; // PREVENT_MEDIA_REMOVAL { PreventMediaRemoval: FALSE }
            ioctl(
                IOCTL_STORAGE_MEDIA_REMOVAL,
                &allow as *const u8 as *const c_void,
                1,
                &mut n,
            );
            // The volume is already dismounted, so it is safe to unplug even if
            // the device ignores the eject request.
            ioctl(IOCTL_STORAGE_EJECT_MEDIA, std::ptr::null(), 0, &mut n);
            Ok(())
        };
        CloseHandle(h);
        result
    }
}

/// Safely ejects the device.
#[tauri::command]
fn eject(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    return eject_windows(&path);
    #[cfg(not(target_os = "windows"))]
    {
        #[cfg(target_os = "macos")]
        let status = std::process::Command::new("diskutil")
            .args(["eject", &path])
            .status();
        #[cfg(not(target_os = "macos"))]
        let status = std::process::Command::new("umount").arg(&path).status();
        match status {
            Ok(s) if s.success() => Ok(()),
            Ok(s) => Err(format!("eject failed ({s})")),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            write_file,
            list_readers,
            list_books,
            delete_book,
            eject
        ])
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

    fn sandbox(name: &str) -> PathBuf {
        let dir = std::env::temp_dir();
        let dir = dir.join(format!("koma-{name}-{}", std::process::id()));
        std::fs::remove_dir_all(&dir).ok();
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Creates a file (and its folders) of `len` bytes.
    fn touch(p: &Path, len: usize) {
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, vec![b'x'; len]).unwrap();
    }

    #[test]
    fn recognises_book_files() {
        for n in ["Vol 1.kepub.epub", "a.EPUB", "b.cbz", "c.azw3"] {
            assert!(is_book(n), "{n}");
        }
        assert!(is_book("d.mobi"));
        for n in ["notes.txt", "cover.jpg", ".hidden.epub", "x.sqlite"] {
            assert!(!is_book(n), "{n}");
        }
    }

    #[test]
    fn lists_books_but_not_hidden_folders() {
        let dir = sandbox("list");
        touch(&dir.join(".kobo/system.epub"), 1);
        touch(&dir.join("Manga/Vol 1.kepub.epub"), 5);
        touch(&dir.join("b.cbz"), 1);
        touch(&dir.join("notes.txt"), 1);
        let books = books_in(&dir);
        let names: Vec<_> = books.iter().map(|b| b.name.as_str()).collect();
        assert_eq!(names, ["b.cbz", "Manga/Vol 1.kepub.epub"]);
        assert_eq!(books[1].size, 5);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn deletes_only_books_inside_the_reader() {
        let dir = sandbox("delete");
        let reader = dir.join("reader");
        touch(&reader.join("Books/ok.epub"), 1);
        touch(&reader.join("Books/notes.txt"), 1);
        touch(&dir.join("outside/secret.epub"), 1);
        let roots = [reader.join("Books")];
        let ok = |p: &Path| book_inside(p, &roots).is_ok();

        assert!(ok(&reader.join("Books/ok.epub")));
        // Outside the reader, or climbing out with `..`.
        assert!(!ok(&dir.join("outside/secret.epub")));
        assert!(!ok(&reader.join("Books/../../outside/secret.epub")));
        assert!(!ok(&reader.join("Books/../Books/../../outside/secret.epub")));
        // Not a book, a folder, the book folder itself, or missing.
        assert!(!ok(&reader.join("Books/notes.txt")));
        assert!(!ok(&reader.join("Books")));
        assert!(!ok(&reader.join("Books/missing.epub")));
        // No reader connected.
        assert!(book_inside(&reader.join("Books/ok.epub"), &[]).is_err());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinks_escaping_the_reader() {
        use std::os::unix::fs::symlink;
        let dir = sandbox("symlink");
        let reader = dir.join("reader");
        let outside = dir.join("outside");
        let secret = outside.join("secret.epub");
        touch(&secret, 1);
        std::fs::create_dir_all(&reader).unwrap();
        symlink(&secret, reader.join("link.epub")).unwrap();
        symlink(&outside, reader.join("dir")).unwrap();
        let roots = [reader.clone()];
        let ok = |p: &Path| book_inside(p, &roots).is_ok();

        assert!(!ok(&reader.join("link.epub")));
        assert!(!ok(&reader.join("dir/secret.epub")));
        assert!(books_in(&reader).is_empty());
        assert!(secret.exists());
        std::fs::remove_dir_all(&dir).ok();
    }
}
