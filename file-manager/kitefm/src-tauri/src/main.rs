#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use ignore::{WalkBuilder, WalkState};
use serde::Serialize;
use serde_json::Value;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use gio::prelude::*;
use gstreamer as gst;
use gst::glib::object::Cast;
use gstreamer_app as gst_app;
use gst::prelude::*;
use std::{
    collections::HashSet,
    ffi::OsStr,
    fs,
    path::{Path, PathBuf},
    sync::{mpsc, Arc, Mutex},
    os::unix::{ffi::OsStrExt, fs::{MetadataExt, PermissionsExt}},
    io::Write,
    process::{Command, Stdio},
    time::{Duration, UNIX_EPOCH},
};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Entry {
    name: String,
    path: String,
    is_dir: bool,
    is_link: bool,
    hidden: bool,
    size: u64,
    modified: i64,
}

#[derive(Serialize)]
struct Place {
    name: String,
    path: String,
    icon: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Drive {
    name: String,
    path: String,
    total: u64,
    free: u64,
    device: Option<String>,
    can_unmount: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UnmountedDrive {
    name: String,
    path: String,
    filesystem: String,
    size: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TrashEntry {
    /// Opaque base64 identifier for the platform trash metadata entry.
    id: String,
    name: String,
    original_path: String,
    is_dir: bool,
    size: u64,
    time_deleted: i64,
}

#[derive(Default)]
struct Mp4PreviewState(Mutex<Option<Mp4Session>>);

struct Mp4Session {
    pipeline: gst::Element,
    sink: gst_app::AppSink,
    duration: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Mp4PreviewInfo {
    duration: f64,
    width: u32,
    height: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Mp4PreviewFrame {
    jpeg: Option<String>,
    position: f64,
    duration: f64,
    ended: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct OpenWithApp {
    id: String,
    name: String,
    is_default: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenWithInfo {
    content_type: String,
    default_name: Option<String>,
    apps: Vec<OpenWithApp>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PathProperties {
    name: String,
    path: String,
    kind: String,
    size: Option<u64>,
    item_count: Option<usize>,
    modified: Option<i64>,
    accessed: Option<i64>,
    created: Option<i64>,
    content_type: Option<String>,
    permissions: String,
    read_only: bool,
    is_symlink: bool,
    symlink_target: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DependencyItem {
    id: String,
    name: String,
    detail: String,
    installed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DependencyReport {
    items: Vec<DependencyItem>,
    missing_count: usize,
    command: String,
    can_install: bool,
    install_note: String,
    distro: String,
}

fn es<E: ToString>(e: E) -> String {
    e.to_string()
}

/// Runs blocking filesystem work off the UI thread.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(es)?
}

fn make_entry(path: &Path) -> Option<Entry> {
    let md = fs::symlink_metadata(path).ok()?;
    let is_link = md.file_type().is_symlink();
    let real = if is_link { fs::metadata(path).ok() } else { None };
    let m = real.as_ref().unwrap_or(&md);
    let name = path.file_name()?.to_string_lossy().into_owned();
    Some(Entry {
        hidden: name.starts_with('.'),
        is_dir: m.is_dir(),
        is_link,
        size: if m.is_dir() { 0 } else { m.len() },
        modified: m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0),
        path: path.to_string_lossy().into_owned(),
        name,
    })
}

fn unique(dir: &Path, name: &OsStr) -> Result<PathBuf, String> {
    let first = dir.join(name);
    if fs::symlink_metadata(&first).is_err() {
        return Ok(first);
    }
    let p = Path::new(name);
    let stem = p.file_stem().unwrap_or(name).to_string_lossy().into_owned();
    let ext = p
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    let mut i = 1u64;
    loop {
        let candidate = dir.join(format!("{stem} ({i}){ext}"));
        if fs::symlink_metadata(&candidate).is_err() {
            return Ok(candidate);
        }
        i = i.checked_add(1).ok_or_else(|| {
            format!("Could not find a free name for '{}'", name.to_string_lossy())
        })?;
    }
}

fn copy_rec(src: &Path, dst: &Path) -> std::io::Result<()> {
    let md = fs::symlink_metadata(src)?;
    if md.is_dir() {
        fs::create_dir_all(dst)?;
        for e in fs::read_dir(src)? {
            let e = e?;
            copy_rec(&e.path(), &dst.join(e.file_name()))?;
        }
    } else if md.file_type().is_symlink() {
        std::os::unix::fs::symlink(fs::read_link(src)?, dst)?;
    } else {
        fs::copy(src, dst)?;
    }
    Ok(())
}

fn remove(p: &Path) -> std::io::Result<()> {
    if fs::symlink_metadata(p)?.is_dir() {
        fs::remove_dir_all(p)
    } else {
        fs::remove_file(p)
    }
}

#[tauri::command]
async fn list_dir(path: String, show_hidden: bool) -> Result<Vec<Entry>, String> {
    blocking(move || {
        let directory = PathBuf::from(&path);
        let metadata = fs::metadata(&directory).map_err(es)?;
        if !metadata.is_dir() {
            return Err(format!("Not a directory: {}", directory.display()));
        }
        let mut out = Vec::new();
        for entry in fs::read_dir(&directory).map_err(es)? {
            let entry = entry.map_err(es)?;
            let name = entry.file_name();
            if !show_hidden && name.as_encoded_bytes().first() == Some(&b'.') {
                continue;
            }
            if let Some(en) = make_entry(&entry.path()) {
                out.push(en);
            }
        }
        Ok(out)
    })
    .await
}

#[tauri::command]
async fn search(root: String, query: String, show_hidden: bool) -> Result<Vec<Entry>, String> {
    blocking(move || {
        let q = query.to_lowercase();
        let out = Arc::new(Mutex::new(Vec::<Entry>::new()));
        WalkBuilder::new(&root)
            .standard_filters(false)
            .hidden(!show_hidden)
            .follow_links(false)
            .build_parallel()
            .run(|| {
                let out = out.clone();
                let q = q.clone();
                Box::new(move |res| {
                    let Ok(d) = res else { return WalkState::Continue };
                    if d.depth() == 0 {
                        return WalkState::Continue;
                    }
                    if d.file_name().to_string_lossy().to_lowercase().contains(&q) {
                        if let Some(e) = make_entry(d.path()) {
                            if let Ok(mut g) = out.lock() {
                                if g.len() >= 2000 {
                                    return WalkState::Quit;
                                }
                                g.push(e);
                            } else {
                                return WalkState::Quit;
                            }
                        }
                    }
                    WalkState::Continue
                })
            });
        let v = out.lock().map_err(|_| "Search result lock was poisoned".to_string())?.clone();
        Ok(v)
    })
    .await
}

#[tauri::command]
fn places() -> Vec<Place> {
    let mut v = Vec::new();
    let mut add = |n: &str, p: Option<PathBuf>, i: &str| {
        if let Some(p) = p.filter(|p| p.exists()) {
            v.push(Place {
                name: n.into(),
                path: p.to_string_lossy().into_owned(),
                icon: i.into(),
            });
        }
    };
    add("Home", dirs::home_dir(), "home");
    add("Desktop", dirs::desktop_dir(), "folder");
    add("Documents", dirs::document_dir(), "folder");
    add("Downloads", dirs::download_dir(), "download");
    add("Pictures", dirs::picture_dir(), "image");
    add("Music", dirs::audio_dir(), "music");
    add("Videos", dirs::video_dir(), "video");
    v
}

#[tauri::command]
async fn drives() -> Result<Vec<Drive>, String> {
    blocking(|| {
        let disks = sysinfo::Disks::new_with_refreshed_list();
        let block_data = lsblk_data().ok();
        let system_disk = block_data.as_ref().and_then(root_backing_disk);
        let mut out: Vec<Drive> = Vec::new();
        for d in disks.list() {
            let m = d.mount_point().to_string_lossy().into_owned();
            let ok = m == "/"
                || m.starts_with("/run/media/")
                || m.starts_with("/media/")
                || m.starts_with("/mnt/");
            if !ok || out.iter().any(|x| x.path == m) {
                continue;
            }
            let name = if m == "/" {
                "System".to_string()
            } else {
                m.rsplit('/').next().unwrap_or(&m).to_string()
            };
            let device = block_data.as_ref().and_then(|data| find_device_for_mountpoint(data, &m));
            let target_disk = match (&block_data, &device) {
                (Some(data), Some(device_path)) => top_level_device_for_path(data, device_path),
                _ => None,
            };
            let separated_from_system = match (&system_disk, &target_disk) {
                (Some(system), Some(target)) => !device_paths_equal(system, target),
                // Fail closed: never offer unmount if KiteFM cannot identify
                // both the system disk and the selected volume with confidence.
                _ => false,
            };
            let can_unmount = device.is_some()
                && is_user_data_mountpoint(&m)
                && separated_from_system
                && m != "/";
            out.push(Drive {
                name,
                path: m,
                total: d.total_space(),
                free: d.available_space(),
                device,
                can_unmount,
            });
        }
        Ok(out)
    })
    .await
}

const SYSTEM_PATH: &str = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

fn is_appimage() -> bool {
    std::env::var_os("APPIMAGE").is_some() || std::env::var_os("APPDIR").is_some()
}

fn find_system_program(program: &str) -> Option<PathBuf> {
    // GUI launchers and AppImage runtimes do not necessarily inherit the
    // interactive shell PATH. Search standard host locations first so we do
    // not accidentally execute a copy from inside the mounted AppDir.
    let mut dirs: Vec<PathBuf> = ["/usr/local/sbin", "/usr/local/bin", "/usr/sbin", "/usr/bin", "/sbin", "/bin"]
        .iter().map(|directory| PathBuf::from(*directory)).collect();
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    let mut seen = std::collections::HashSet::new();
    dirs.into_iter().filter(|dir| seen.insert(dir.clone())).map(|dir| dir.join(program)).find(|file| {
        file.is_file() && fs::metadata(file)
            .map(|metadata| metadata.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    })
}

fn sanitize_appimage_host_command(command: &mut Command) {
    if !is_appimage() { return; }
    // AppRun prepends bundled libraries to LD_LIBRARY_PATH. Host utilities
    // (notably pkexec and pacman) must use the host's matching system libraries.
    command.env("PATH", SYSTEM_PATH);
    for key in [
        "LD_LIBRARY_PATH", "LD_PRELOAD", "GIO_EXTRA_MODULES", "GI_TYPELIB_PATH",
        "GTK_PATH", "GTK_MODULES", "GDK_PIXBUF_MODULE_FILE", "GSETTINGS_SCHEMA_DIR",
        "GST_PLUGIN_PATH", "GST_PLUGIN_PATH_1_0", "GST_PLUGIN_SYSTEM_PATH",
        "GST_PLUGIN_SYSTEM_PATH_1_0", "GST_PLUGIN_SCANNER",
    ] {
        command.env_remove(key);
    }
}

// Flatpak sandboxes cannot see every host block device or execute host tools
// directly. AppImages are not sandboxed, but need a clean host environment for
// host commands to avoid loading incompatible libraries from the AppDir.
fn host_command(program: &str) -> Command {
    if std::env::var_os("FLATPAK_ID").is_some() {
        let mut command = Command::new("flatpak-spawn");
        command.arg("--host").arg(program);
        command
    } else {
        let executable = find_system_program(program).unwrap_or_else(|| PathBuf::from(program));
        let mut command = Command::new(executable);
        sanitize_appimage_host_command(&mut command);
        command
    }
}

fn host_program_exists(program: &str) -> bool {
    if std::env::var_os("FLATPAK_ID").is_some() {
        return host_command("sh")
            .args(["-c", "command -v \"$1\" >/dev/null 2>&1", "kitefm-dependency-check", program])
            .stdout(Stdio::null()).stderr(Stdio::null()).status()
            .map(|status| status.success()).unwrap_or(false);
    }
    find_system_program(program).is_some()
}

fn appimage_root() -> Option<PathBuf> {
    if let Some(root) = std::env::var_os("APPDIR").map(PathBuf::from).filter(|p| p.join("usr").is_dir()) {
        return Some(root);
    }

    // APPDIR is not exported by every AppImage launcher. The running binary
    // itself lives inside <mount>/usr/bin, so recover the mount root from /proc.
    let executable = fs::read_link("/proc/self/exe").ok()?;
    executable.ancestors().find_map(|ancestor| {
        if ancestor.join("usr").is_dir() && ancestor.join("AppRun").is_file() {
            Some(ancestor.to_path_buf())
        } else {
            None
        }
    })
}

fn find_named_paths(root: &Path, wanted: &str, depth: usize, found: &mut Vec<PathBuf>) {
    if depth == 0 { return; }
    let Ok(entries) = fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            if entry.file_name() == wanted {
                found.push(path.clone());
            }
            find_named_paths(&path, wanted, depth - 1, found);
        }
    }
}

fn find_named_files(root: &Path, wanted: &str, depth: usize, found: &mut Vec<PathBuf>) {
    if depth == 0 { return; }
    let Ok(entries) = fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_file() && entry.file_name() == wanted {
            found.push(path);
        } else if kind.is_dir() {
            find_named_files(&path, wanted, depth - 1, found);
        }
    }
}

fn configure_appimage_gstreamer_paths() -> Vec<PathBuf> {
    let mut bundled_plugin_dirs = Vec::new();
    let mut scanner = None;

    if is_appimage() {
        if let Some(appdir) = appimage_root() {
            let search_roots = [
                appdir.join("usr/lib"),
                appdir.join("usr/lib64"),
                appdir.join("usr/libexec"),
            ];
            for root in search_roots.iter().filter(|root| root.is_dir()) {
                find_named_paths(root, "gstreamer-1.0", 6, &mut bundled_plugin_dirs);
            }

            let scanner_candidates = [
                appdir.join("usr/libexec/gstreamer-1.0/gst-plugin-scanner"),
                appdir.join("usr/lib/gstreamer-1.0/gst-plugin-scanner"),
                appdir.join("usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"),
                appdir.join("usr/lib/aarch64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"),
            ];
            scanner = scanner_candidates.into_iter().find(|p| p.is_file());
            if scanner.is_none() {
                let mut scanners = Vec::new();
                for root in search_roots.iter().filter(|root| root.is_dir()) {
                    find_named_files(root, "gst-plugin-scanner", 7, &mut scanners);
                }
                scanner = scanners.into_iter().find(|p| p.is_file());
            }
        }

        // If linuxdeploy did not include the scanner, use the system scanner.
        // Its location differs between Arch and Debian/Ubuntu.
        if scanner.is_none() {
            scanner = [
                PathBuf::from("/usr/libexec/gstreamer-1.0/gst-plugin-scanner"),
                PathBuf::from("/usr/lib/gstreamer-1.0/gst-plugin-scanner"),
                PathBuf::from("/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"),
                PathBuf::from("/usr/lib/aarch64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"),
            ].into_iter().find(|p| p.is_file());
        }

        // Fall back to the host plugin folders after bundled plugins. This is
        // useful for codecs deliberately not copied by linuxdeploy; AppImage
        // bundled libraries remain first in the search order.
        for host in [
            PathBuf::from("/usr/lib/gstreamer-1.0"),
            PathBuf::from("/usr/lib64/gstreamer-1.0"),
            PathBuf::from("/usr/lib/x86_64-linux-gnu/gstreamer-1.0"),
            PathBuf::from("/usr/lib/aarch64-linux-gnu/gstreamer-1.0"),
            PathBuf::from("/usr/local/lib/gstreamer-1.0"),
        ] {
            if host.is_dir() { bundled_plugin_dirs.push(host); }
        }

        // Keep a separate registry cache from the host GStreamer install. The
        // mounted AppImage path changes between launches, so GStreamer must be
        // allowed to rebuild its cache against the current plugin locations.
        if let Some(cache) = dirs::cache_dir() {
            let cache_dir = cache.join("kitefm").join("appimage-gstreamer");
            if fs::create_dir_all(&cache_dir).is_ok() {
                std::env::set_var("GST_REGISTRY", cache_dir.join("registry.bin"));
            }
        }
    }

    bundled_plugin_dirs.sort();
    bundled_plugin_dirs.dedup();
    if !bundled_plugin_dirs.is_empty() {
        if let Ok(value) = std::env::join_paths(&bundled_plugin_dirs) {
            std::env::set_var("GST_PLUGIN_PATH_1_0", &value);
            std::env::set_var("GST_PLUGIN_PATH", &value);
            std::env::set_var("GST_PLUGIN_SYSTEM_PATH_1_0", &value);
            std::env::set_var("GST_PLUGIN_SYSTEM_PATH", &value);
        }
    }
    if let Some(scanner) = scanner {
        std::env::set_var("GST_PLUGIN_SCANNER", scanner);
    } else if is_appimage() {
        // If the scanner is not bundled, let GStreamer search standard host
        // locations instead of retaining a stale AppDir scanner path.
        std::env::remove_var("GST_PLUGIN_SCANNER");
    }

    bundled_plugin_dirs
}

fn gst_elements_available(elements: &[&str]) -> bool {
    configure_appimage_gstreamer_paths();
    if gst::init().is_err() { return false; }
    elements.iter().all(|element| gst::ElementFactory::find(element).is_some())
}

fn h264_decoder_factories() -> Vec<String> {
    configure_appimage_gstreamer_paths();
    if gst::init().is_err() { return Vec::new(); }

    // Do not rely on a short hard-coded list of factory names. Check actual
    // decoder sink-pad capabilities; this also recognises hardware decoders
    // and future GStreamer H.264 decoder elements.
    let h264_caps = gst::Caps::new_empty_simple("video/x-h264");
    gst::ElementFactory::factories_with_type(
        gst::ElementFactoryType::DECODER,
        gst::Rank::NONE,
    )
    .iter()
    .filter(|factory| {
        factory.static_pad_templates().iter().any(|template| {
            template.direction() == gst::PadDirection::Sink
                && !template.caps().is_any()
                && template.caps().can_intersect(&h264_caps)
        })
    })
    .map(|factory| factory.name().to_string())
    .collect()
}

fn distro_id() -> String {
    fs::read_to_string("/etc/os-release")
        .ok()
        .and_then(|content| content.lines().find_map(|line| line.strip_prefix("ID=").map(|v| v.trim_matches('"').to_string())))
        .unwrap_or_else(|| "unknown".to_string())
}

fn dependency_report_inner() -> DependencyReport {
    const ARCH_HOST_PACKAGES: &[&str] = &["util-linux", "udisks2", "polkit"];
    const ARCH_NATIVE_PACKAGES: &[&str] = &[
        "util-linux", "udisks2", "polkit", "gstreamer", "gst-plugins-base",
        "gst-plugins-good", "gst-plugins-bad", "gst-libav",
    ];
    let flatpak = std::env::var_os("FLATPAK_ID").is_some();
    let appimage = is_appimage();
    let distro = distro_id();
    let has_lsblk = host_program_exists("lsblk");
    let has_udisks = host_program_exists("udisksctl");

    // Probe the GStreamer registry directly. An AppImage normally does not
    // ship gst-inspect-1.0, so relying on that CLI produced false "missing"
    // reports even when the bundled plugins were present.
    let gst_runtime = gst_elements_available(&["playbin", "appsink", "videoconvert", "videoscale", "qtdemux"]);
    let h264_factories = h264_decoder_factories();
    let h264_decoder = !h264_factories.is_empty();
    let app_media_detail = if appimage {
        "Checked against AppImage-bundled plugins first, then compatible host GStreamer plugin folders.".to_string()
    } else {
        "Checked against the GStreamer plugins available to this installation.".to_string()
    };
    let h264_detail = if h264_decoder {
        format!("{app_media_detail} Detected H.264 decoder(s) by video/x-h264 input capability: {}.", h264_factories.join(", "))
    } else {
        let plugin_dirs = configure_appimage_gstreamer_paths()
            .iter().map(|path| path.display().to_string()).collect::<Vec<_>>().join(": ");
        format!("{app_media_detail} No registered decoder advertises a video/x-h264 sink pad. Searched plugin directories: {}. If the directory list is empty, the AppImage mount path or plugin scanner could not be resolved. On Arch, gst-libav normally supplies avdec_h264; rebuild the AppImage after installing gst-libav if no compatible host decoder is available.", if plugin_dirs.is_empty() { "GStreamer default search paths" } else { &plugin_dirs })
    };
    let items = vec![
        DependencyItem {
            id: "util-linux".into(), name: "Drive detection (util-linux / lsblk)".into(),
            detail: "Lists mounted and unmounted disks and partitions on the host.".into(), installed: has_lsblk,
        },
        DependencyItem {
            id: "udisks2".into(), name: "Drive mounting (UDisks2)".into(),
            detail: "Mounts and safely unmounts data drives on the host.".into(), installed: has_udisks,
        },
        DependencyItem {
            id: "gstreamer".into(), name: "GStreamer media runtime".into(),
            detail: format!("{app_media_detail} Requires playbin, appsink, videoconvert, videoscale and qtdemux."),
            installed: gst_runtime,
        },
        DependencyItem {
            id: "h264".into(), name: "H.264 video decoder".into(),
            detail: h264_detail,
            installed: h264_decoder,
        },
    ];
    let missing_count = items.iter().filter(|item| !item.installed).count();
    let host_missing = !has_lsblk || !has_udisks;
    let packages = if appimage { ARCH_HOST_PACKAGES } else { ARCH_NATIVE_PACKAGES };
    let command = format!("sudo pacman -S --needed --noconfirm {}", packages.join(" "));
    let can_install = distro == "arch" && !flatpak && host_missing
        && host_program_exists("pacman") && host_program_exists("pkexec");
    let install_note = if flatpak {
        "KiteFM is running as a Flatpak. Drive tools are checked on the host; media plugins must be included in the Flatpak runtime. The command below is for host Arch Linux packages only.".into()
    } else if appimage && (!gst_runtime || !h264_decoder) {
        "The H.264 status is based on actual GStreamer decoder capabilities, not a hard-coded element name. The Install button only installs host drive tools; if no decoder is bundled or available from the host, rebuild the AppImage after installing gst-libav on the build system.".into()
    } else if appimage {
        "GStreamer and the detected MP4 decoder are supplied by this AppImage. Drive utilities are checked on the host. Install opens your trusted Polkit authentication dialog; KiteFM never receives or stores your password.".into()
    } else if distro == "arch" && can_install {
        "Install opens your desktop's trusted Polkit authentication dialog. A Polkit authentication agent must be running (especially on Hyprland). Enter your password only in that system dialog; KiteFM never receives it. If no dialog appears, copy the command and run it in a terminal.".into()
    } else if distro == "arch" {
        "Automatic install needs pkexec and a running Polkit authentication agent, and only runs when host dependencies are missing. You can review and run the command manually in a terminal.".into()
    } else {
        "Automatic package installation is currently configured for Arch Linux. Use your distribution's package manager and the package names shown in this project README.".into()
    };
    DependencyReport { items, missing_count, command, can_install, install_note, distro }
}

#[tauri::command]
fn dependency_status() -> DependencyReport {
    dependency_report_inner()
}

#[tauri::command]
async fn install_missing_dependencies() -> Result<String, String> {
    blocking(|| {
        if distro_id() != "arch" {
            return Err("Automatic installation is currently supported only on Arch Linux. Copy the displayed command and run it in a terminal.".to_string());
        }
        if std::env::var_os("FLATPAK_ID").is_some() {
            return Err("KiteFM is running in a Flatpak sandbox. Install host drive tools with the displayed command; media plugins must be included in the Flatpak runtime.".to_string());
        }
        let pkexec = find_system_program("pkexec").ok_or_else(|| "pkexec was not found. Install polkit and a desktop authentication agent, or run the displayed command in a terminal.".to_string())?;
        let pacman = find_system_program("pacman").ok_or_else(|| "pacman was not found. Run the displayed command with your distribution's package manager.".to_string())?;
        let packages: &[&str] = if is_appimage() {
            &["util-linux", "udisks2", "polkit"]
        } else {
            &["util-linux", "udisks2", "polkit", "gstreamer", "gst-plugins-base", "gst-plugins-good", "gst-plugins-bad", "gst-libav"]
        };
        let mut command = Command::new(pkexec);
        sanitize_appimage_host_command(&mut command);
        let output = command.arg(pacman)
            .args(["-S", "--needed", "--noconfirm"])
            .args(packages)
            .output()
            .map_err(|error| format!("Could not start the system authentication dialog: {error}"))?;
        if output.status.success() {
            Ok("Package installation finished. KiteFM will check the dependencies again now.".to_string())
        } else {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let stdout = String::from_utf8_lossy(&output.stdout);
            let detail = stderr.trim().lines().last().filter(|line| !line.is_empty())
                .or_else(|| stdout.trim().lines().last()).unwrap_or("The installation was cancelled or failed.");
            Err(format!("System package installation did not complete: {detail}"))
        }
    }).await
}

// Read block-device information from util-linux. sysinfo only reports mounted
// filesystems, so lsblk is needed to expose partitions that can still be mounted.
fn lsblk_data() -> Result<Value, String> {
    let output = host_command("lsblk")
        .args([
            "--json",
            "--tree",
            "--bytes",
            "--all",
            "--paths",
            "--output",
            "NAME,PATH,SIZE,FSTYPE,LABEL,UUID,MOUNTPOINT,MOUNTPOINTS,TYPE,RO",
        ])
        .output()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "lsblk was not found. Install util-linux to list disk partitions.".to_string()
            } else {
                es(e)
            }
        })?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    serde_json::from_slice(&output.stdout).map_err(es)
}

fn field_has_mountpoint(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Array(items)) => items.iter().any(|v| {
            v.as_str().map(|s| !s.trim().is_empty()).unwrap_or(false)
        }),
        Some(Value::String(s)) => !s.trim().is_empty(),
        _ => false,
    }
}

fn has_mountpoint(device: &Value) -> bool {
    field_has_mountpoint(device.get("mountpoints"))
        || field_has_mountpoint(device.get("mountpoint"))
}

fn device_node_path(device: &Value) -> Option<&str> {
    device.get("path").and_then(Value::as_str)
        .or_else(|| device.get("name").and_then(Value::as_str))
}

fn device_paths_equal(a: &str, b: &str) -> bool {
    if a == b { return true; }
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(left), Ok(right)) => left == right,
        _ => false,
    }
}

fn node_matches_device_path(device: &Value, wanted: &str) -> bool {
    device_node_path(device).map(|path| device_paths_equal(path, wanted)).unwrap_or(false)
}

fn node_has_mountpoint(device: &Value, wanted: &str) -> bool {
    for key in ["mountpoints", "mountpoint"] {
        match device.get(key) {
            Some(Value::Array(items)) => {
                if items.iter().any(|v| v.as_str().map(|s| s == wanted).unwrap_or(false)) { return true; }
            }
            Some(Value::String(value)) if value == wanted => return true,
            _ => {}
        }
    }
    false
}

fn find_device_for_mountpoint(data: &Value, mountpoint: &str) -> Option<String> {
    fn visit(device: &Value, mountpoint: &str) -> Option<String> {
        if node_has_mountpoint(device, mountpoint) {
            return device_node_path(device).map(str::to_string);
        }
        device.get("children").and_then(Value::as_array)?.iter()
            .find_map(|child| visit(child, mountpoint))
    }
    data.get("blockdevices")?.as_array()?.iter().find_map(|device| visit(device, mountpoint))
}

fn find_mountpoints_for_device(data: &Value, wanted: &str) -> Option<Vec<String>> {
    fn visit(device: &Value, wanted: &str) -> Option<Vec<String>> {
        if node_matches_device_path(device, wanted) {
            let mut out = Vec::new();
            for key in ["mountpoints", "mountpoint"] {
                match device.get(key) {
                    Some(Value::Array(items)) => out.extend(items.iter().filter_map(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty()).map(str::to_string)),
                    Some(Value::String(value)) if !value.trim().is_empty() => out.push(value.clone()),
                    _ => {}
                }
            }
            out.sort();
            out.dedup();
            return Some(out);
        }
        device.get("children").and_then(Value::as_array)?.iter()
            .find_map(|child| visit(child, wanted))
    }
    data.get("blockdevices")?.as_array()?.iter().find_map(|device| visit(device, wanted))
}

fn tree_contains_path(device: &Value, wanted: &str) -> bool {
    if node_matches_device_path(device, wanted) { return true; }
    device.get("children").and_then(Value::as_array).map(|children|
        children.iter().any(|child| tree_contains_path(child, wanted))
    ).unwrap_or(false)
}

fn top_level_device_for_path(data: &Value, wanted: &str) -> Option<String> {
    data.get("blockdevices")?.as_array()?.iter().find_map(|device| {
        if tree_contains_path(device, wanted) {
            device_node_path(device).map(str::to_string)
        } else { None }
    })
}

fn root_backing_disk(data: &Value) -> Option<String> {
    let output = host_command("findmnt").args(["--noheadings", "--output", "SOURCE", "--target", "/"])
        .output().ok()?;
    if !output.status.success() { return None; }
    let raw = String::from_utf8_lossy(&output.stdout);
    let source = raw.trim().split('[').next()?.trim();
    if source.is_empty() { return None; }

    // findmnt normally returns /dev/<device> (possibly with a Btrfs subvolume
    // suffix). Also support UUID=... output for distributions that prefer it.
    let devices = data.get("blockdevices")?.as_array()?;
    for top in devices {
        fn matches_source(node: &Value, source: &str) -> bool {
            if source.starts_with("UUID=") {
                let uuid = &source[5..];
                if node.get("uuid").and_then(Value::as_str) == Some(uuid) { return true; }
            } else if node_matches_device_path(node, source) {
                return true;
            }
            node.get("children").and_then(Value::as_array).map(|children|
                children.iter().any(|child| matches_source(child, source))
            ).unwrap_or(false)
        }
        if matches_source(top, source) {
            return device_node_path(top).map(str::to_string);
        }
    }
    None
}

fn is_user_data_mountpoint(mountpoint: &str) -> bool {
    let path = Path::new(mountpoint);
    ["/run/media", "/media", "/mnt"].iter().any(|base| {
        let base_path = Path::new(base);
        path != base_path && path.starts_with(base_path)
    })
}

fn validate_unmount_target(data: &Value, device: &str) -> Result<Vec<String>, String> {
    let mountpoints = find_mountpoints_for_device(data, device)
        .ok_or_else(|| "The selected drive is no longer available".to_string())?;
    if mountpoints.is_empty() {
        return Err("This drive is not currently mounted".to_string());
    }
    if mountpoints.iter().any(|m| !is_user_data_mountpoint(m)) {
        return Err("KiteFM will not unmount system or application partitions".to_string());
    }

    let root_disk = root_backing_disk(data)
        .ok_or_else(|| "KiteFM could not safely identify the system disk; unmount was blocked".to_string())?;
    let target_disk = top_level_device_for_path(data, device)
        .ok_or_else(|| "KiteFM could not identify this drive's physical disk; unmount was blocked".to_string())?;
    if device_paths_equal(&root_disk, &target_disk) {
        return Err("KiteFM protects the entire system drive from unmounting".to_string());
    }
    Ok(mountpoints)
}

fn visit_unmounted(device: &Value, out: &mut Vec<UnmountedDrive>) {
    let children = device.get("children").and_then(Value::as_array);
    let kind = device.get("type").and_then(Value::as_str).unwrap_or("");
    let filesystem = device
        .get("fstype")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let raw_path = device.get("path").and_then(Value::as_str).unwrap_or("");
    let path = if raw_path.is_empty() {
        device
            .get("name")
            .and_then(Value::as_str)
            .map(|n| {
                if n.starts_with("/dev/") {
                    n.to_string()
                } else {
                    format!("/dev/{n}")
                }
            })
            .unwrap_or_default()
    } else {
        raw_path.to_string()
    };
    let is_filesystem_device = kind == "part"
        || kind == "crypt"
        || kind == "lvm"
        || (kind == "disk" && children.map(|c| c.is_empty()).unwrap_or(true));
    let unsupported_fs = ["swap", "crypto_LUKS", "LVM2_member", "linux_raid_member"]
        .iter()
        .any(|x| filesystem.eq_ignore_ascii_case(x));

    if is_filesystem_device
        && path.starts_with("/dev/")
        && !filesystem.is_empty()
        && !unsupported_fs
        && !has_mountpoint(device)
    {
        let label = device
            .get("label")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty());
        let name = label
            .map(str::to_string)
            .or_else(|| device.get("name").and_then(Value::as_str).map(str::to_string))
            .unwrap_or_else(|| path.clone());
        out.push(UnmountedDrive {
            name,
            path,
            filesystem: filesystem.to_string(),
            size: device.get("size").and_then(Value::as_u64).unwrap_or(0),
        });
    }

    if let Some(children) = children {
        for child in children {
            visit_unmounted(child, out);
        }
    }
}

fn list_unmounted_drives() -> Result<Vec<UnmountedDrive>, String> {
    let data = lsblk_data()?;
    let mut out = Vec::new();
    if let Some(devices) = data.get("blockdevices").and_then(Value::as_array) {
        for device in devices {
            visit_unmounted(device, &mut out);
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

fn find_device_mountpoint(device: &Value, wanted: &str) -> Option<String> {
    let path = device
        .get("path")
        .and_then(Value::as_str)
        .or_else(|| device.get("name").and_then(Value::as_str))
        .unwrap_or("");
    if path == wanted {
        for key in ["mountpoints", "mountpoint"] {
            match device.get(key) {
                Some(Value::Array(items)) => {
                    if let Some(path) = items.iter().find_map(|v| {
                        v.as_str()
                            .filter(|s| !s.trim().is_empty())
                            .map(str::to_string)
                    }) {
                        return Some(path);
                    }
                }
                Some(Value::String(s)) if !s.trim().is_empty() => return Some(s.clone()),
                _ => {}
            }
        }
    }
    device
        .get("children")
        .and_then(Value::as_array)
        .and_then(|children| {
            children
                .iter()
                .find_map(|child| find_device_mountpoint(child, wanted))
        })
}

#[tauri::command]
async fn unmounted_drives() -> Result<Vec<UnmountedDrive>, String> {
    blocking(list_unmounted_drives).await
}

fn mounted_path_for(path: &str) -> Result<Option<String>, String> {
    let data = lsblk_data()?;
    if let Some(devices) = data.get("blockdevices").and_then(Value::as_array) {
        for device in devices {
            if let Some(mountpoint) = find_device_mountpoint(device, path) {
                if Path::new(&mountpoint).is_dir() {
                    return Ok(Some(mountpoint));
                }
            }
        }
    }
    Ok(None)
}

/// Try UDisks without opening a separate desktop authentication dialog.
/// If polkit says authentication is needed, the frontend asks for the sudo password.
#[tauri::command]
async fn mount_drive(path: String) -> Result<String, String> {
    blocking(move || {
        let available = list_unmounted_drives()?;
        if !available.iter().any(|d| d.path == path) {
            return Err("This volume is no longer available to mount".to_string());
        }

        let output = host_command("udisksctl")
            .args(["mount", "--block-device", path.as_str(), "--no-user-interaction"])
            .output()
            .map_err(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    "udisksctl was not found. Install udisks2 to mount drives from KiteFM."
                        .to_string()
                } else {
                    es(e)
                }
            })?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let message = if !stderr.is_empty() { stderr } else { stdout };
            // Do not parse UDisks/Polkit's human-readable error text: it is
            // localized and differs between desktop environments. A silent
            // no-prompt sudo fallback reliably determines whether the in-app
            // dialog is needed, regardless of the system language.
            let drive = available.iter().find(|d| d.path == path).cloned()
                .ok_or_else(|| "This volume is no longer available to mount".to_string())?;
            return match run_sudo_mount(&drive, None) {
                Ok(mountpoint) => Ok(mountpoint),
                Err(auth) if auth.starts_with("AUTH_REQUIRED:") => Err(auth),
                Err(denied) if denied.contains("not allowed to use sudo") || denied.contains("sudo was not found") => Err(denied),
                Err(_) => Err(if message.is_empty() { "Mount was denied by UDisks and the privileged fallback failed.".to_string() } else { message }),
            };
        }

        mounted_path_for(&path)?.ok_or_else(|| {
            let stdout = String::from_utf8_lossy(&output.stdout);
            format!(
                "The volume was mounted, but KiteFM could not determine its mount folder. {}",
                stdout.trim()
            )
        })
    })
    .await
}

fn safe_mount_name(name: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in name.chars() {
        let safe = ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-');
        if safe {
            out.push(ch);
            last_dash = false;
        } else if !last_dash {
            out.push('-');
            last_dash = true;
        }
        if out.len() >= 72 { break; }
    }
    let cleaned = out.trim_matches(|c| matches!(c, '.' | '-' | '_'));
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "volume".to_string()
    } else {
        cleaned.to_string()
    }
}

fn kitefm_mountpoint(drive: &UnmountedDrive) -> Result<PathBuf, String> {
    // Keep mount targets in a root-owned namespace under /run/media, not in a
    // user-writable directory that could be replaced with a symlink before sudo runs.
    let uid = Command::new("id")
        .arg("-u")
        .output()
        .map_err(es)?;
    if !uid.status.success() {
        return Err("Could not determine the current user ID".to_string());
    }
    let uid = String::from_utf8_lossy(&uid.stdout).trim().to_string();
    if uid.is_empty() || !uid.chars().all(|c| c.is_ascii_digit()) {
        return Err("Could not determine a valid user ID".to_string());
    }

    let base = PathBuf::from(format!("/run/media/kitefm-{uid}"));
    let label = safe_mount_name(&drive.name);
    let device_name = safe_mount_name(Path::new(&drive.path).file_name().and_then(OsStr::to_str).unwrap_or("drive"));
    let first = base.join(&label);
    if !first.exists() {
        return Ok(first);
    }
    for n in 1..1000 {
        let candidate = base.join(format!("{label}-{device_name}-{n}"));
        if !candidate.exists() {
            return Ok(candidate);
        }
    }
    Err("Could not create a unique mount folder".to_string())
}

fn sudo_error_text(output: &std::process::Output) -> String {
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if !stderr.is_empty() {
        stderr
    } else {
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }
}

fn sudo_is_not_allowed(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.contains("not in the sudoers")
        || lower.contains("not allowed to execute")
        || lower.contains("not allowed to run sudo")
        || lower.contains("no valid sudoers sources found")
}

fn sudo_password_is_wrong(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.contains("sorry, try again")
        || lower.contains("incorrect password")
        || lower.contains("1 incorrect password attempt")
        || lower.contains("2 incorrect password attempts")
        || lower.contains("3 incorrect password attempts")
}

fn sudo_auth_is_required(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.contains("a password is required")
        || lower.contains("a terminal is required")
        || lower.contains("no password was provided")
}

fn run_sudo_mount(drive: &UnmountedDrive, password: Option<String>) -> Result<String, String> {
    let had_password = password.is_some();
    let target = kitefm_mountpoint(drive)?;
    let target_arg = target.to_string_lossy().into_owned();
    let mut command = host_command("sudo");
    command.env("LC_ALL", "C").env("LANG", "C");
    if had_password {
        command.args(["-S", "-p", ""]);
        command.stdin(Stdio::piped());
    } else {
        // A non-interactive attempt detects whether the custom password dialog
        // is needed, without invoking a terminal/Polkit authentication agent.
        command.args(["-n", "-p", ""]);
        command.stdin(Stdio::null());
    }
    let mut child = command
        .args([
            "--", "/bin/sh", "-c",
            "/usr/bin/mkdir -p -- \"$1\" && exec /usr/bin/mount -o nosuid,nodev -- \"$2\" \"$1\"",
            "kitefm-mount", target_arg.as_str(), drive.path.as_str(),
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "sudo was not found. Install sudo or use your desktop's UDisks authorization agent.".to_string()
            } else {
                es(e)
            }
        })?;

    if let Some(password) = password {
        let mut bytes = password.into_bytes();
        let write_result = if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(&bytes).and_then(|_| stdin.write_all(b"\n"))
        } else {
            Err(std::io::Error::new(std::io::ErrorKind::BrokenPipe, "sudo stdin unavailable"))
        };
        bytes.fill(0);
        if let Err(error) = write_result {
            let _ = child.kill();
            let _ = child.wait();
            return Err(es(error));
        }
    }

    let output = child.wait_with_output().map_err(es)?;
    if !output.status.success() {
        let message = sudo_error_text(&output);
        if sudo_auth_is_required(&message) && !had_password {
            return Err(format!("AUTH_REQUIRED:{}", if message.is_empty() { "Administrator authentication is required." } else { message.as_str() }));
        }
        if had_password && sudo_password_is_wrong(&message) {
            return Err("PASSWORD_INVALID:Incorrect password. Please try again.".to_string());
        }
        if sudo_is_not_allowed(&message) {
            return Err("Your account is not allowed to mount drives with sudo. Check your sudo/wheel permissions.".to_string());
        }
        return Err(if message.is_empty() {
            format!("Mount failed with exit code {:?}", output.status.code())
        } else {
            message
        });
    }

    mounted_path_for(&drive.path)?.or_else(|| {
        if target.is_dir() { Some(target_arg) } else { None }
    }).ok_or_else(|| "The mount command succeeded, but KiteFM could not find the mounted folder.".to_string())
}

#[tauri::command]
async fn mount_drive_with_password(path: String, password: String) -> Result<String, String> {
    blocking(move || {
        if password.is_empty() || password.contains('\n') || password.contains('\r') {
            return Err("PASSWORD_INVALID:Please enter your Linux account password.".to_string());
        }
        let drive = list_unmounted_drives()?
            .into_iter()
            .find(|d| d.path == path)
            .ok_or_else(|| "This volume is no longer available to mount".to_string())?;
        run_sudo_mount(&drive, Some(password))
    })
    .await
}

fn run_sudo_unmount(mountpoints: &[String], password: Option<String>) -> Result<(), String> {
    let had_password = password.is_some();
    let mut command = host_command("sudo");
    command.env("LC_ALL", "C").env("LANG", "C");
    if had_password {
        command.args(["-S", "-p", ""]);
        command.stdin(Stdio::piped());
    } else {
        command.args(["-n", "-p", ""]);
        command.stdin(Stdio::null());
    }
    let mut child = command
        .arg("--")
        .arg("/usr/bin/umount")
        .arg("--")
        .args(mountpoints)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "sudo was not found. Install sudo or use your desktop's UDisks authorization agent.".to_string()
            } else {
                es(e)
            }
        })?;

    if let Some(password) = password {
        let mut bytes = password.into_bytes();
        let write_result = if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(&bytes).and_then(|_| stdin.write_all(b"\n"))
        } else {
            Err(std::io::Error::new(std::io::ErrorKind::BrokenPipe, "sudo stdin unavailable"))
        };
        bytes.fill(0);
        if let Err(error) = write_result {
            let _ = child.kill();
            let _ = child.wait();
            return Err(es(error));
        }
    }

    let output = child.wait_with_output().map_err(es)?;
    if output.status.success() {
        return Ok(());
    }
    let message = sudo_error_text(&output);
    if sudo_auth_is_required(&message) && !had_password {
        return Err(format!("AUTH_REQUIRED:{}", if message.is_empty() { "Administrator authentication is required." } else { message.as_str() }));
    }
    if had_password && sudo_password_is_wrong(&message) {
        return Err("PASSWORD_INVALID:Incorrect password. Please try again.".to_string());
    }
    if sudo_is_not_allowed(&message) {
        return Err("Your account is not allowed to unmount drives with sudo. Check your sudo/wheel permissions.".to_string());
    }
    Err(if message.is_empty() {
        format!("Unmount failed with exit code {:?}", output.status.code())
    } else {
        message
    })
}

#[tauri::command]
async fn unmount_drive(path: String) -> Result<(), String> {
    blocking(move || {
        let data = lsblk_data()?;
        let mountpoints = validate_unmount_target(&data, &path)?;
        let output = host_command("udisksctl")
            .args(["unmount", "--block-device", path.as_str(), "--no-user-interaction"])
            .output().map_err(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    "udisksctl was not found. Install udisks2 to unmount drives from KiteFM.".to_string()
                } else { es(e) }
            })?;
        if output.status.success() { return Ok(()); }
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let message = if !stderr.is_empty() { stderr } else { stdout };
        // UDisks authorization failures are localized. Check sudo directly
        // without parsing localized Polkit messages so the app can show its own
        // password dialog when required.
        match run_sudo_unmount(&mountpoints, None) {
            Ok(()) => Ok(()),
            Err(auth) if auth.starts_with("AUTH_REQUIRED:") => Err(auth),
            Err(denied) if denied.contains("not allowed to use sudo") || denied.contains("sudo was not found") => Err(denied),
            Err(_) => Err(if message.is_empty() { "Unmount was denied by UDisks and the privileged fallback failed.".to_string() } else { message }),
        }
    }).await
}

#[tauri::command]
async fn unmount_drive_with_password(path: String, password: String) -> Result<(), String> {
    blocking(move || {
        if password.is_empty() || password.contains('\n') || password.contains('\r') {
            return Err("PASSWORD_INVALID:Please enter your Linux account password.".to_string());
        }
        let data = lsblk_data()?;
        let mountpoints = validate_unmount_target(&data, &path)?;
        run_sudo_unmount(&mountpoints, Some(password))
    }).await
}

fn guessed_content_type(path: &Path) -> String {
    gio::content_type_guess(Some(path), None::<&[u8]>).0.to_string()
}

fn gio_file(path: &Path) -> gio::File {
    gio::File::for_path(path)
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let file = PathBuf::from(&path);
    if !file.exists() {
        return Err(format!("File does not exist: {path}"));
    }
    if file.is_dir() {
        return Err("Folders are opened inside KiteFM.".into());
    }
    // Delegate to the desktop opener (xdg-open on Linux). This follows the
    // user's XDG MIME associations and avoids routing local files through the
    // WebView or forcing a browser as a generic URI handler.
    open::that_detached(&file).map_err(|error| {
        format!("Could not open '{}' with the system's default application: {error}", file.display())
    })
}

#[tauri::command]
fn path_properties(path: String) -> Result<PathProperties, String> {
    let file = PathBuf::from(&path);
    let link_metadata = fs::symlink_metadata(&file).map_err(es)?;
    let is_symlink = link_metadata.file_type().is_symlink();
    let symlink_target = if is_symlink {
        fs::read_link(&file).ok().map(|target| target.to_string_lossy().into_owned())
    } else {
        None
    };
    let metadata = if is_symlink { fs::metadata(&file).unwrap_or(link_metadata) } else { link_metadata };
    let name = file.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| file.display().to_string());
    let kind = if metadata.is_dir() {
        if is_symlink { "Folder link" } else { "Folder" }
    } else if metadata.is_file() {
        if is_symlink { "File link" } else { "File" }
    } else {
        "Other"
    }.to_string();
    let to_epoch = |time: std::io::Result<std::time::SystemTime>| {
        time.ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64)
    };
    let item_count = if metadata.is_dir() {
        fs::read_dir(&file).ok().map(|items| items.filter_map(Result::ok).count())
    } else {
        None
    };
    let content_type = if metadata.is_dir() {
        Some("inode/directory".to_string())
    } else if metadata.is_file() {
        Some(guessed_content_type(&file))
    } else {
        None
    };
    Ok(PathProperties {
        name,
        path: file.to_string_lossy().into_owned(),
        kind,
        size: if metadata.is_file() { Some(metadata.len()) } else { None },
        item_count,
        modified: to_epoch(metadata.modified()),
        accessed: to_epoch(metadata.accessed()),
        created: to_epoch(metadata.created()),
        content_type,
        permissions: format!("{:04o}", metadata.mode() & 0o7777),
        read_only: metadata.permissions().readonly(),
        is_symlink,
        symlink_target,
    })
}

#[tauri::command]
fn open_with_apps(path: String) -> Result<OpenWithInfo, String> {
    let file = PathBuf::from(&path);
    if !file.is_file() {
        return Err("Choose a regular file to open with another application.".into());
    }
    let content_type = guessed_content_type(&file);
    let default = gio::AppInfo::default_for_type(&content_type, false);
    let default_id = default.as_ref().and_then(|app| app.id()).map(|id| id.to_string());
    let default_name = default.as_ref().map(|app| app.display_name().to_string());
    let mut apps = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for app in gio::AppInfo::all_for_type(&content_type) {
        if !app.should_show() || !app.supports_files() {
            continue;
        }
        let Some(id) = app.id() else { continue };
        let id = id.to_string();
        if !seen.insert(id.clone()) { continue; }
        apps.push(OpenWithApp {
            is_default: default_id.as_deref() == Some(id.as_str()),
            id,
            name: app.display_name().to_string(),
        });
    }
    apps.sort_by(|a, b| b.is_default.cmp(&a.is_default).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(OpenWithInfo { content_type, default_name, apps })
}

#[tauri::command]
fn open_with_app(path: String, app_id: String) -> Result<(), String> {
    let file = PathBuf::from(&path);
    if !file.is_file() {
        return Err("The selected file no longer exists.".into());
    }
    let content_type = guessed_content_type(&file);
    let app = gio::AppInfo::all_for_type(&content_type)
        .into_iter()
        .find(|candidate| candidate.id().as_deref() == Some(app_id.as_str()))
        .ok_or_else(|| "That application is no longer registered for this file type.".to_string())?;
    app.launch(&[gio_file(&file)], None::<&gio::AppLaunchContext>).map_err(es)
}

fn mp4_pipeline_error(pipeline: &gst::Element, wait_ms: u64) -> Option<String> {
    let bus = pipeline.bus()?;
    let message = bus.timed_pop_filtered(
        gst::ClockTime::from_mseconds(wait_ms),
        &[gst::MessageType::Error],
    )?;
    match message.view() {
        gst::MessageView::Error(error) => {
            let debug = error.debug().unwrap_or_default();
            Some(if debug.is_empty() {
                error.error().to_string()
            } else {
                format!("{}; {debug}", error.error())
            })
        }
        _ => None,
    }
}

#[tauri::command]
fn mp4_preview_start(path: String, state: State<'_, Mp4PreviewState>) -> Result<Mp4PreviewInfo, String> {
    const WIDTH: i32 = 640;
    const HEIGHT: i32 = 360;
    let file = PathBuf::from(&path);
    if !file.is_file() || file.extension().and_then(OsStr::to_str).map(|x| !x.eq_ignore_ascii_case("mp4")).unwrap_or(true) {
        return Err("The built-in Rust media player currently supports MP4 files only.".into());
    }
    configure_appimage_gstreamer_paths();
    gst::init().map_err(|e| format!("Could not initialize GStreamer: {e}"))?;

    // Build an explicit sink chain. Relying on a bare appsink lets different
    // MP4 decoders negotiate arbitrary pixel formats and frame sizes; the
    // conversion/scaling chain guarantees fixed RGB frames for the preview UI.
    let caps = gst::Caps::builder("video/x-raw")
        .field("format", "RGB")
        .field("width", WIDTH)
        .field("height", HEIGHT)
        .build();
    let convert = gst::ElementFactory::make("videoconvert")
        .name("kitefm_mp4_convert")
        .build()
        .map_err(|e| format!("Could not create GStreamer videoconvert: {e}. Install gst-plugins-base."))?;
    let scale = gst::ElementFactory::make("videoscale")
        .name("kitefm_mp4_scale")
        .build()
        .map_err(|e| format!("Could not create GStreamer videoscale: {e}. Install gst-plugins-good."))?;
    let filter = gst::ElementFactory::make("capsfilter")
        .name("kitefm_mp4_caps")
        .property("caps", &caps)
        .build()
        .map_err(es)?;
    let sink_element = gst::ElementFactory::make("appsink")
        .name("kitefm_mp4_preview_sink")
        .property("max-buffers", 2u32)
        .property("drop", true)
        .property("sync", true)
        .property("enable-last-sample", false)
        .build()
        .map_err(|e| format!("Could not create GStreamer AppSink: {e}. Install gst-plugins-base."))?;
    let sink = sink_element.clone().downcast::<gst_app::AppSink>()
        .map_err(|_| "GStreamer did not create an AppSink for the MP4 preview.".to_string())?;

    let video_bin = gst::Bin::new();
    video_bin.add(&convert).map_err(es)?;
    video_bin.add(&scale).map_err(es)?;
    video_bin.add(&filter).map_err(es)?;
    video_bin.add(&sink_element).map_err(es)?;
    gst::Element::link_many(&[&convert, &scale, &filter, &sink_element]).map_err(|e| {
        format!("Could not link the Rust MP4 video output: {e}")
    })?;
    let sink_pad = convert.static_pad("sink")
        .ok_or_else(|| "GStreamer video converter has no sink pad.".to_string())?;
    let ghost_pad = gst::GhostPad::with_target(&sink_pad).map_err(es)?;
    // A sink-bin passed to playbin must expose an active ghost sink pad.
    // Without activating it, the pipeline can fail its PAUSED transition.
    ghost_pad.set_active(true).map_err(|e| format!("Could not activate the MP4 video sink pad: {e}"))?;
    video_bin.add_pad(&ghost_pad).map_err(es)?;
    let video_sink: gst::Element = video_bin.upcast();

    // Audio is muted and discarded: the quick-preview player is intentionally
    // a silent, lightweight video preview rather than a second full media app.
    let audio_sink = gst::ElementFactory::make("fakesink")
        .name("kitefm_mp4_audio_sink")
        .property("sync", false)
        .build()
        .map_err(|e| format!("Could not create GStreamer audio sink: {e}"))?;
    let uri = gio_file(&file).uri().to_string();
    let pipeline = gst::ElementFactory::make("playbin")
        .name("kitefm_mp4_preview")
        .property("uri", uri.as_str())
        .property("video-sink", &video_sink)
        .property("audio-sink", &audio_sink)
        .property("mute", true)
        .build()
        .map_err(|e| format!("Could not create the Rust MP4 player: {e}"))?;

    pipeline.set_state(gst::State::Paused).map_err(|e| {
        let detail = mp4_pipeline_error(&pipeline, 180).unwrap_or_else(|| {
            "GStreamer rejected the PAUSED state. Check the MP4 demuxer and video decoder plugins (Arch: gst-plugins-good and gst-libav).".to_string()
        });
        let _ = pipeline.set_state(gst::State::Null);
        format!("Could not prepare MP4 playback: {e}. {detail}")
    })?;
    let (state_result, current_state, _) = pipeline.state(gst::ClockTime::from_seconds(8));
    if let Err(e) = state_result {
        let detail = mp4_pipeline_error(&pipeline, 180).unwrap_or_else(|| {
            "The MP4 pipeline did not preroll. Check that the file contains a supported video stream and that an MP4/H.264 decoder is installed (Arch: gst-libav).".to_string()
        });
        let _ = pipeline.set_state(gst::State::Null);
        return Err(format!("MP4 decoder failed while opening the file: {e}. {detail}"));
    }
    if current_state != gst::State::Paused && current_state != gst::State::Playing {
        let detail = mp4_pipeline_error(&pipeline, 180).unwrap_or_else(|| "GStreamer did not reach PAUSED state within 8 seconds.".to_string());
        let _ = pipeline.set_state(gst::State::Null);
        return Err(format!("The MP4 player could not preroll this file. {detail}"));
    }
    let duration = pipeline.query_duration::<gst::ClockTime>()
        .map(|time| time.nseconds() as f64 / 1_000_000_000.0)
        .unwrap_or(0.0);
    pipeline.set_state(gst::State::Playing).map_err(|e| {
        let detail = mp4_pipeline_error(&pipeline, 180).unwrap_or_else(|| "GStreamer could not start the decoded video stream.".to_string());
        let _ = pipeline.set_state(gst::State::Null);
        format!("Could not start MP4 playback: {e}. {detail}")
    })?;

    let mut current = state.0.lock().map_err(|_| "MP4 player state is unavailable".to_string())?;
    if let Some(old) = current.take() { let _ = old.pipeline.set_state(gst::State::Null); }
    *current = Some(Mp4Session { pipeline, sink, duration });
    Ok(Mp4PreviewInfo { duration, width: WIDTH as u32, height: HEIGHT as u32 })
}

#[tauri::command]
fn mp4_preview_frame(state: State<'_, Mp4PreviewState>) -> Result<Option<Mp4PreviewFrame>, String> {
    const WIDTH: usize = 640;
    const HEIGHT: usize = 360;
    let mut guard = state.0.lock().map_err(|_| "MP4 player state is unavailable".to_string())?;
    let Some(session) = guard.as_mut() else { return Ok(None) };
    if let Some(bus) = session.pipeline.bus() {
        if let Some(message) = bus.timed_pop_filtered(gst::ClockTime::ZERO, &[gst::MessageType::Error]) {
            if let gst::MessageView::Error(error) = message.view() {
                let debug = error.debug().unwrap_or_default();
                return Err(if debug.is_empty() { format!("GStreamer decode error: {}", error.error()) } else { format!("GStreamer decode error: {}; {debug}", error.error()) });
            }
        }
    }
    let sample = session.sink.try_pull_sample(Some(gst::ClockTime::from_mseconds(2)));
    let jpeg = if let Some(sample) = sample {
        let buffer = sample.buffer().ok_or_else(|| "Decoded video frame has no pixel buffer".to_string())?;
        let mapped = buffer.map_readable().map_err(es)?;
        let expected = WIDTH * HEIGHT * 3;
        if mapped.as_slice().len() < expected {
            return Err(format!("Decoded MP4 frame is incomplete ({} bytes, expected at least {expected}).", mapped.as_slice().len()));
        }
        let mut encoded = Vec::with_capacity(48 * 1024);
        jpeg_encoder::Encoder::new(&mut encoded, 72)
            .encode(&mapped.as_slice()[..expected], WIDTH as u16, HEIGHT as u16, jpeg_encoder::ColorType::Rgb)
            .map_err(es)?;
        Some(BASE64.encode(encoded))
    } else { None };
    let position = session.pipeline.query_position::<gst::ClockTime>()
        .map(|time| time.nseconds() as f64 / 1_000_000_000.0)
        .unwrap_or(0.0);
    let duration = session.pipeline.query_duration::<gst::ClockTime>()
        .map(|time| time.nseconds() as f64 / 1_000_000_000.0)
        .filter(|value| *value > 0.0)
        .unwrap_or(session.duration);
    let ended = session.sink.is_eos();
    Ok(Some(Mp4PreviewFrame { jpeg, position, duration, ended }))
}

#[tauri::command]
fn mp4_preview_control(action: String, state: State<'_, Mp4PreviewState>) -> Result<bool, String> {
    let mut guard = state.0.lock().map_err(|_| "MP4 player state is unavailable".to_string())?;
    let session = guard.as_mut().ok_or("No MP4 preview is currently open")?;
    let next = match action.as_str() {
        "play" => {
            if session.duration > 0.0 {
                let pos = session.pipeline.query_position::<gst::ClockTime>()
                    .map(|time| time.nseconds() as f64 / 1_000_000_000.0).unwrap_or(0.0);
                if pos + 0.15 >= session.duration {
                    let _ = session.pipeline.seek_simple(gst::SeekFlags::FLUSH | gst::SeekFlags::KEY_UNIT, gst::ClockTime::from_seconds(0));
                }
            }
            gst::State::Playing
        }
        "pause" => gst::State::Paused,
        _ => return Err("Unknown MP4 playback action".into()),
    };
    session.pipeline.set_state(next).map_err(es)?;
    Ok(next == gst::State::Playing)
}

#[tauri::command]
fn mp4_preview_seek(seconds: f64, state: State<'_, Mp4PreviewState>) -> Result<(), String> {
    let guard = state.0.lock().map_err(|_| "MP4 player state is unavailable".to_string())?;
    let session = guard.as_ref().ok_or("No MP4 preview is currently open")?;
    if !seconds.is_finite() || seconds < 0.0 {
        return Err("Invalid MP4 seek position".into());
    }
    let target = if session.duration > 0.0 { seconds.min(session.duration) } else { seconds };
    session.pipeline.seek_simple(
        gst::SeekFlags::FLUSH | gst::SeekFlags::KEY_UNIT,
        gst::ClockTime::from_nseconds((target * 1_000_000_000.0) as u64),
    ).map_err(es)
}

#[tauri::command]
fn mp4_preview_stop(state: State<'_, Mp4PreviewState>) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|_| "MP4 player state is unavailable".to_string())?;
    if let Some(session) = guard.take() {
        let _ = session.pipeline.set_state(gst::State::Null);
    }
    Ok(())
}

#[tauri::command]
async fn rename_path(path: String, new_name: String) -> Result<(), String> {
    blocking(move || {
        if new_name.is_empty() || new_name.contains('/') {
            return Err("Invalid name".to_string());
        }
        let src = PathBuf::from(&path);
        let dst = src.parent().ok_or("Invalid path")?.join(&new_name);
        if fs::symlink_metadata(&dst).is_ok() {
            return Err(format!("\"{new_name}\" already exists"));
        }
        fs::rename(&src, &dst).map_err(es)
    })
    .await
}

#[tauri::command]
async fn make_dir(parent: String, name: String) -> Result<(), String> {
    blocking(move || {
        if name.is_empty() || name.contains('/') {
            return Err("Invalid name".to_string());
        }
        fs::create_dir(Path::new(&parent).join(&name)).map_err(es)
    })
    .await
}

#[tauri::command]
async fn trash_paths(paths: Vec<String>) -> Result<(), String> {
    blocking(move || trash::delete_all(paths).map_err(es)).await
}

#[tauri::command]
async fn list_trash() -> Result<Vec<TrashEntry>, String> {
    blocking(|| {
        let items = trash::os_limited::list().map_err(es)?;
        let mut out = Vec::with_capacity(items.len());
        for item in items {
            let metadata = trash::os_limited::metadata(&item).ok();
            let (is_dir, size) = metadata
                .map(|meta| (meta.size.entries().is_some(), meta.size.size().unwrap_or(0)))
                .unwrap_or((false, 0));
            // trash 5 exposes a negative timestamp on Linux in builds without
            // its optional date backend; the magnitude is the Unix timestamp.
            let time_deleted = item.time_deleted.saturating_abs();
            out.push(TrashEntry {
                id: BASE64.encode(item.id.as_os_str().as_bytes()),
                name: item.name.to_string_lossy().into_owned(),
                original_path: item.original_path().to_string_lossy().into_owned(),
                is_dir,
                size,
                time_deleted,
            });
        }
        out.sort_by(|a, b| b.time_deleted.cmp(&a.time_deleted).then_with(|| a.name.cmp(&b.name)));
        Ok(out)
    })
    .await
}

fn find_trash_items(ids: &[String]) -> Result<Vec<trash::TrashItem>, String> {
    let wanted: HashSet<&str> = ids.iter().map(String::as_str).collect();
    if wanted.is_empty() {
        return Ok(Vec::new());
    }
    let all = trash::os_limited::list().map_err(es)?;
    let mut selected = Vec::with_capacity(wanted.len());
    for item in all {
        let id = BASE64.encode(item.id.as_os_str().as_bytes());
        if wanted.contains(id.as_str()) {
            selected.push(item);
        }
    }
    if selected.len() != wanted.len() {
        return Err("One or more Trash entries are no longer available. Refresh Trash and try again.".into());
    }
    Ok(selected)
}

#[tauri::command]
async fn restore_trash_items(ids: Vec<String>) -> Result<usize, String> {
    blocking(move || {
        let selected = find_trash_items(&ids)?;
        let count = selected.len();
        trash::os_limited::restore_all(selected).map_err(es)?;
        Ok(count)
    })
    .await
}

#[tauri::command]
async fn purge_trash_items(ids: Vec<String>) -> Result<usize, String> {
    blocking(move || {
        let selected = find_trash_items(&ids)?;
        let count = selected.len();
        trash::os_limited::purge_all(selected).map_err(es)?;
        Ok(count)
    })
    .await
}

#[tauri::command]
async fn empty_trash() -> Result<usize, String> {
    blocking(|| {
        let items = trash::os_limited::list().map_err(es)?;
        let count = items.len();
        trash::os_limited::purge_all(items).map_err(es)?;
        Ok(count)
    })
    .await
}

#[tauri::command]
async fn paste(paths: Vec<String>, dest: String, cut: bool) -> Result<(), String> {
    blocking(move || {
        let dest = PathBuf::from(dest);
        for p in paths {
            let src = PathBuf::from(&p);
            let name = src.file_name().ok_or("Invalid path")?;
            if cut && src.parent() == Some(dest.as_path()) {
                continue;
            }
            if src.is_dir() && dest.starts_with(&src) {
                return Err("A folder can't be moved into itself".to_string());
            }
            let target = unique(&dest, name)?;
            if cut {
                if fs::rename(&src, &target).is_err() {
                    copy_rec(&src, &target).map_err(es)?;
                    remove(&src).map_err(es)?;
                }
            } else {
                copy_rec(&src, &target).map_err(es)?;
            }
        }
        Ok(())
    })
    .await
}

// ---------- live updates, preview, CLI ----------

struct Watch(Mutex<Option<RecommendedWatcher>>);

#[derive(Serialize)]
struct Preview {
    text: String,
    truncated: bool,
}

/// Watches one folder and emits "fs-changed" (debounced) so the UI refreshes itself.
#[tauri::command]
fn watch_dir(app: AppHandle, state: State<'_, Watch>, path: String) -> Result<(), String> {
    let (tx, rx) = mpsc::channel::<()>();
    let mut w = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            if !ev.kind.is_access() {
                let _ = tx.send(());
            }
        }
    })
    .map_err(es)?;
    w.watch(Path::new(&path), RecursiveMode::NonRecursive).map_err(es)?;
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            while rx.recv_timeout(Duration::from_millis(150)).is_ok() {}
            let _ = app.emit("fs-changed", ());
        }
    });
    let mut current = state.0.lock().map_err(|_| "Directory watcher state is unavailable".to_string())?;
    *current = Some(w);
    Ok(())
}

/// First bytes of a text file for the quick preview. Errors with "binary" for non-text files.
#[tauri::command]
async fn read_preview(path: String, max: usize) -> Result<Preview, String> {
    blocking(move || {
        use std::io::Read;
        let f = fs::File::open(&path).map_err(es)?;
        let limit = max.clamp(1, 1024 * 1024);
        let mut buf = Vec::with_capacity(limit.min(64 * 1024));
        let mut t = f.take(limit as u64 + 1);
        t.read_to_end(&mut buf).map_err(es)?;
        let truncated = buf.len() > limit;
        buf.truncate(limit);
        if buf.contains(&0) {
            return Err("binary".to_string());
        }
        Ok(Preview {
            text: String::from_utf8_lossy(&buf).into_owned(),
            truncated,
        })
    })
    .await
}

/// `kitefm /some/folder` opens that folder.
#[tauri::command]
fn start_path() -> Option<String> {
    std::env::args().skip(1).find(|a| Path::new(a).is_dir())
}

// ---------- archives & external tools ----------

const ARCH_EXTS: &[&str] = &[
    ".tar.gz", ".tar.xz", ".tar.bz2", ".tar.zst", ".tgz", ".txz", ".tbz2", ".tzst", ".tar", ".zip",
    ".7z", ".rar", ".gz", ".xz", ".bz2", ".zst", ".iso", ".cab", ".arj", ".lzh",
];
const EXTRACTORS: &[&str] = &["ark", "7zz", "7z", "7za", "bsdtar", "unrar", "rar", "unzip", "tar"];
const RAR_TOOLS: &[&str] = &["rar"];
const ZIP_TOOLS: &[&str] = &["zip", "7zz", "7z", "7za", "bsdtar"];
const SEVENZ_TOOLS: &[&str] = &["7zz", "7z", "7za"];
const TARGZ_TOOLS: &[&str] = &["tar", "bsdtar"];

fn which(bin: &str) -> Option<PathBuf> {
    // Include standard paths even when launched from a desktop file or AppImage,
    // where interactive shell startup files are not evaluated.
    find_system_program(bin).or_else(|| {
        let path = std::env::var_os("PATH")?;
        std::env::split_paths(&path).map(|dir| dir.join(bin)).find(|file| {
            file.is_file() && fs::metadata(file)
                .map(|metadata| metadata.permissions().mode() & 0o111 != 0)
                .unwrap_or(false)
        })
    })
}

fn archive_ext(name: &str) -> Option<&'static str> {
    let l = name.to_lowercase();
    ARCH_EXTS.iter().copied().find(|e| l.ends_with(e))
}

fn run(cmd: &mut Command) -> Result<(), String> {
    let out = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .map_err(es)?;
    if out.status.success() {
        return Ok(());
    }
    let text = String::from_utf8_lossy(&out.stderr).into_owned();
    Err(text.trim().lines().last().unwrap_or("command failed").to_string())
}

fn extract_cmd(tool: &str, arch: &Path, dir: &Path, ext: &str) -> Option<Command> {
    let mut c = Command::new(which(tool)?);
    match tool {
        "ark" => {
            c.args(["--batch", "--destination"]).arg(dir).arg(arch);
        }
        "7zz" | "7z" | "7za" => {
            c.arg("x").arg("-y").arg(format!("-o{}", dir.display())).arg(arch);
        }
        "bsdtar" => {
            c.arg("-xf").arg(arch).arg("-C").arg(dir);
        }
        "unzip" if ext == ".zip" => {
            c.args(["-o", "-q"]).arg(arch).arg("-d").arg(dir);
        }
        "tar" if ext.starts_with(".t") => {
            c.arg("-xf").arg(arch).arg("-C").arg(dir);
        }
        "unrar" | "rar" if ext == ".rar" => {
            c.arg("x").arg("-y").arg("-idq").arg(arch).arg(format!("{}/", dir.display()));
        }
        _ => return None,
    }
    Some(c)
}

fn compress_cmd(
    tool: &str,
    format: &str,
    out: &Path,
    names: &[std::ffi::OsString],
    dir: &Path,
) -> Option<Command> {
    let mut c = Command::new(which(tool)?);
    c.current_dir(dir);
    match (format, tool) {
        ("zip", "zip") => {
            c.args(["-r", "-q"]).arg(out).args(names);
        }
        ("zip", "7zz" | "7z" | "7za") => {
            c.args(["a", "-tzip", "-y"]).arg(out).args(names);
        }
        ("zip", "bsdtar") => {
            c.arg("-a").arg("-cf").arg(out).args(names);
        }
        ("7z", "7zz" | "7z" | "7za") => {
            c.args(["a", "-y"]).arg(out).args(names);
        }
        ("rar", "rar") => {
            c.args(["a", "-r", "-idq"]).arg(out).args(names);
        }
        ("tar.gz", "tar" | "bsdtar") => {
            c.arg("-czf").arg(out).args(names);
        }
        _ => return None,
    }
    Some(c)
}

/// Which archive tools are installed (names of binaries found in PATH).
#[tauri::command]
fn tools() -> Vec<String> {
    ["ark", "7zz", "7z", "7za", "bsdtar", "unzip", "zip", "tar", "unrar", "rar"]
        .iter()
        .filter(|t| which(t).is_some())
        .map(|t| t.to_string())
        .collect()
}

/// Extracts archives with Ark (preferred) or any other installed tool, falling back in order.
#[tauri::command]
async fn extract(paths: Vec<String>, subfolder: bool, prefer: Option<String>) -> Result<String, String> {
    blocking(move || {
        let mut first_out = String::new();
        for p in paths {
            let arch = PathBuf::from(&p);
            let name = arch.file_name().ok_or("Invalid path")?.to_string_lossy().into_owned();
            let ext = archive_ext(&name)
                .ok_or_else(|| format!("\"{name}\" is not a supported archive"))?;
            let parent = arch.parent().ok_or("Invalid path")?;
            let dir = if subfolder {
                unique(parent, OsStr::new(&name[..name.len() - ext.len()]))?
            } else {
                parent.to_path_buf()
            };
            fs::create_dir_all(&dir).map_err(es)?;

            let mut order: Vec<&str> = EXTRACTORS.to_vec();
            if let Some(pf) = prefer.as_deref() {
                if let Some(i) = order.iter().position(|t| *t == pf) {
                    let t = order.remove(i);
                    order.insert(0, t);
                }
            }
            let mut err = String::from(
                "No extraction tool found. Install Ark, 7zip or unrar (sudo pacman -S ark 7zip unrar).",
            );
            let mut done = false;
            for t in order {
                if let Some(mut c) = extract_cmd(t, &arch, &dir, ext) {
                    match run(&mut c) {
                        Ok(()) => {
                            done = true;
                            break;
                        }
                        Err(e) => err = format!("{t}: {e}"),
                    }
                }
            }
            if !done {
                if subfolder {
                    let _ = fs::remove_dir(&dir);
                }
                return Err(err);
            }
            if first_out.is_empty() {
                first_out = dir.to_string_lossy().into_owned();
            }
        }
        Ok(first_out)
    })
    .await
}

#[tauri::command]
async fn compress(paths: Vec<String>, format: String, preferred_tool: Option<String>) -> Result<String, String> {
    blocking(move || {
        let first = PathBuf::from(paths.first().ok_or("Nothing selected")?);
        let parent = first.parent().ok_or("Invalid path")?.to_path_buf();
        let mut names = Vec::new();
        for p in &paths {
            let pb = Path::new(p);
            if pb.parent() != Some(parent.as_path()) {
                return Err("Select items from one folder".to_string());
            }
            names.push(pb.file_name().ok_or("Invalid path")?.to_os_string());
        }
        let (ext, tools): (&str, &[&str]) = match format.as_str() {
            "zip" => (".zip", ZIP_TOOLS),
            "7z" => (".7z", SEVENZ_TOOLS),
            "tar.gz" => (".tar.gz", TARGZ_TOOLS),
            "rar" => (".rar", RAR_TOOLS),
            _ => return Err("Unknown archive format".to_string()),
        };
        let base = if names.len() == 1 {
            let n = names[0].as_os_str();
            if first.is_dir() {
                n.to_string_lossy().into_owned()
            } else {
                Path::new(n).file_stem().unwrap_or(n).to_string_lossy().into_owned()
            }
        } else {
            "Archive".to_string()
        };
        let mut out = parent.join(format!("{base}{ext}"));
        let mut i = 1;
        while fs::symlink_metadata(&out).is_ok() {
            out = parent.join(format!("{base} ({i}){ext}"));
            i += 1;
        }
        let mut err = if format == "rar" {
            "WinRAR's rar tool not found. Install it from the AUR (yay -S rar).".to_string()
        } else {
            format!("No tool found for {ext}. Install zip and 7zip (sudo pacman -S zip 7zip).")
        };
        let mut order = tools.to_vec();
        if let Some(preferred) = preferred_tool.as_deref() {
            if let Some(index) = order.iter().position(|tool| *tool == preferred) {
                let selected = order.remove(index);
                order.insert(0, selected);
            }
        }
        for t in order {
            if let Some(mut c) = compress_cmd(t, &format, &out, &names, &parent) {
                match run(&mut c) {
                    Ok(()) => return Ok(out.to_string_lossy().into_owned()),
                    Err(e) => {
                        err = format!("{t}: {e}");
                        let _ = fs::remove_file(&out);
                    }
                }
            }
        }
        Err(err)
    })
    .await
}

#[tauri::command]
async fn make_file(parent: String, name: String) -> Result<(), String> {
    blocking(move || {
        if name.is_empty() || name.contains('/') {
            return Err("Invalid name".to_string());
        }
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(Path::new(&parent).join(&name))
            .map(|_| ())
            .map_err(es)
    })
    .await
}

#[cfg(target_os = "linux")]
fn tune_linux() {
    // WebKitGTK's DMA-BUF renderer renders blank/flickers on many NVIDIA + Wayland setups.
    if Path::new("/proc/driver/nvidia").exists()
        && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
    {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
}

fn main() {
    #[cfg(target_os = "linux")]
    {
        tune_linux();
    }

    tauri::Builder::default()
        .manage(Watch(Mutex::new(None)))
        .manage(Mp4PreviewState::default())
        .setup(|app| {
            // Tiling compositors (Hyprland, Sway, ...) draw their own borders:
            // drop the GTK client-side titlebar there. KDE & co. keep it.
            let desk = std::env::var("XDG_CURRENT_DESKTOP")
                .unwrap_or_default()
                .to_lowercase();
            let tiling = std::env::var_os("HYPRLAND_INSTANCE_SIGNATURE").is_some()
                || ["hyprland", "sway", "niri", "river", "i3"]
                    .iter()
                    .any(|d| desk.contains(d));
            if tiling && std::env::var_os("KITEFM_DECORATIONS").is_none() {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.set_decorations(false);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_dir,
            search,
            places,
            drives,
            unmounted_drives,
            mount_drive,
            mount_drive_with_password,
            unmount_drive,
            unmount_drive_with_password,
            open_path,
            open_with_apps,
            open_with_app,
            path_properties,
            mp4_preview_start,
            mp4_preview_frame,
            mp4_preview_control,
            mp4_preview_seek,
            mp4_preview_stop,
            rename_path,
            make_dir,
            trash_paths,
            list_trash,
            restore_trash_items,
            purge_trash_items,
            empty_trash,
            paste,
            tools,
            extract,
            compress,
            make_file,
            dependency_status,
            install_missing_dependencies,
            watch_dir,
            read_preview,
            start_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running KiteFM");
}
