//! In-app update download and installer launch.
//!
//! `check_latest_release` only reports a newer tag. This module downloads
//! the release asset for the current platform over HTTPS, verifies it
//! against the SHA-256 digest GitHub records for the asset, then opens or
//! starts the platform installer. A missing digest is a hard failure.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::commands::{RELEASES_LATEST_URL, compare_versions};

const MAX_UPDATE_BYTES: u64 = 400 * 1024 * 1024;
const MAX_TAG_BYTES: usize = 64;
/// The release metadata is a small JSON document; cap it so a broken or
/// hostile server cannot make the manager buffer an unbounded body.
const MAX_RELEASE_JSON: usize = 2 * 1024 * 1024;
/// A 400 MiB download must not be cut off by one total request deadline.
/// Connect and stalled-read deadlines still fail a dead network quickly.
const UPDATE_CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const UPDATE_READ_TIMEOUT: Duration = Duration::from_secs(30);

static UPDATE_RUNNING: AtomicBool = AtomicBool::new(false);

/// Keeps a second click from starting a parallel download/install.
struct UpdateGuard;

impl UpdateGuard {
    fn acquire() -> Result<Self, String> {
        if UPDATE_RUNNING
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_err()
        {
            return Err("update: an update is already being installed".to_owned());
        }
        Ok(Self)
    }
}

impl Drop for UpdateGuard {
    fn drop(&mut self) {
        UPDATE_RUNNING.store(false, Ordering::Release);
    }
}

/// One release asset selected for this platform.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UpdateAsset {
    /// File name from the release.
    pub name: String,
    /// HTTPS download URL.
    pub url: String,
    /// Expected lowercase SHA-256 digest.
    pub sha256: String,
    /// Reported asset size in bytes.
    pub size: u64,
}

/// Result of starting or handing off an update.
#[derive(Debug, Clone, Serialize)]
pub struct UpdateOutcome {
    /// `installer-started` when the installer or package manager was launched,
    /// `opened` when the package was handed to the desktop file handler.
    pub method: String,
    /// Downloaded file path.
    pub path: String,
}

fn target_asset_suffix(target_os: &str, target_arch: &str) -> Result<String, String> {
    match target_os {
        "windows" => {
            let arch = match target_arch {
                "x86_64" => "x64",
                "aarch64" => "arm64",
                other => other,
            };
            Ok(format!("_{arch}-setup.exe"))
        }
        "linux" => {
            let arch = match target_arch {
                "x86_64" => "amd64",
                "aarch64" => "arm64",
                other => other,
            };
            Ok(format!("_{arch}.deb"))
        }
        other => Err(format!("update: no installer for {other}")),
    }
}

/// Release tag without a leading `v`.
pub(crate) fn release_tag(release: &serde_json::Value) -> Result<String, String> {
    let tag = release
        .get("tag_name")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "update: release has no tag".to_owned())?
        .trim();
    let tag = tag.trim_start_matches('v');
    if tag.is_empty() || tag.len() > MAX_TAG_BYTES {
        return Err("update: release tag is invalid".to_owned());
    }
    Ok(tag.to_owned())
}

fn parse_digest(asset: &serde_json::Value) -> Result<String, String> {
    let raw = asset
        .get("digest")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "update: release asset has no sha256 digest".to_owned())?;
    let hex = raw
        .strip_prefix("sha256:")
        .ok_or_else(|| "update: release asset digest is not sha256".to_owned())?;
    if hex.len() != 64 || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("update: release asset digest is not a 64 digit hex string".to_owned());
    }
    Ok(hex.to_ascii_lowercase())
}

/// Pick the installer asset for `target_os`/`target_arch`.
pub(crate) fn select_asset(
    release: &serde_json::Value,
    target_os: &str,
    target_arch: &str,
) -> Result<UpdateAsset, String> {
    let suffix = target_asset_suffix(target_os, target_arch)?;
    let assets = release
        .get("assets")
        .and_then(|value| value.as_array())
        .ok_or_else(|| "update: release has no assets".to_owned())?;
    let asset = assets
        .iter()
        .find(|asset| {
            asset
                .get("name")
                .and_then(|value| value.as_str())
                .is_some_and(|name| name.ends_with(&suffix))
        })
        .ok_or_else(|| format!("update: release has no asset ending in {suffix}"))?;
    let name = asset
        .get("name")
        .and_then(|value| value.as_str())
        .unwrap_or_default()
        .trim();
    if name.is_empty()
        || name.contains(['/', '\\'])
        || name == "."
        || name == ".."
        || name.contains("..")
    {
        return Err("update: release asset name is invalid".to_owned());
    }
    let download = asset
        .get("browser_download_url")
        .and_then(|value| value.as_str())
        .ok_or_else(|| "update: release asset has no download url".to_owned())?;
    if !download.starts_with("https://") {
        return Err("update: release asset url must use https".to_owned());
    }
    let sha256 = parse_digest(asset)?;
    let size = asset
        .get("size")
        .and_then(|value| value.as_u64())
        .unwrap_or(0);
    if size > MAX_UPDATE_BYTES {
        return Err("update: release asset is too large".to_owned());
    }
    Ok(UpdateAsset {
        name: name.to_owned(),
        url: download.to_owned(),
        sha256,
        size,
    })
}

async fn fetch_latest_release(client: &reqwest::Client) -> Result<serde_json::Value, String> {
    let mut response = client
        .get(RELEASES_LATEST_URL)
        .send()
        .await
        .map_err(|err| format!("update: {err}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "update: GitHub returned HTTP {}",
            response.status()
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|err| format!("update: {err}"))?
    {
        if bytes.len().saturating_add(chunk.len()) > MAX_RELEASE_JSON {
            return Err("update: release metadata is too large".to_owned());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|err| format!("update: invalid release JSON ({err})"))
}

fn update_dir(tag: &str) -> Result<PathBuf, String> {
    let safe: String = tag
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if safe.is_empty() || safe.contains("..") {
        return Err("update: release tag is invalid".to_owned());
    }
    // A private folder per download, created non-recursively under the temp
    // folder with an unpredictable name and mode 0700 on Unix. A shared
    // folder such as `/tmp/furis-update` could be planted by another local
    // user, who could then swap the verified package before `pkexec dpkg`
    // opens it.
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|span| span.as_nanos())
        .unwrap_or(0);
    let root = std::env::temp_dir().join(format!("furis-update-{}-{nanos}", std::process::id()));
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        let mut builder = std::fs::DirBuilder::new();
        builder.mode(0o700);
        builder
            .create(&root)
            .map_err(|err| format!("update: {}: {err}", root.display()))?;
    }
    #[cfg(not(unix))]
    {
        fs::create_dir(&root).map_err(|err| format!("update: {}: {err}", root.display()))?;
    }
    let dir = root.join(safe);
    fs::create_dir(&dir).map_err(|err| format!("update: {}: {err}", dir.display()))?;
    Ok(dir)
}

#[cfg(test)]
fn verify_sha256_file(path: &Path, expected: &str) -> Result<(), String> {
    let mut file = File::open(path).map_err(|err| format!("update: {}: {err}", path.display()))?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher)
        .map_err(|err| format!("update: {}: {err}", path.display()))?;
    let digest = hex::encode(hasher.finalize());
    if !digest.eq_ignore_ascii_case(expected) {
        return Err("update: SHA-256 does not match the release digest".to_owned());
    }
    Ok(())
}

async fn download_and_verify(
    client: &reqwest::Client,
    asset: &UpdateAsset,
    destination: &Path,
) -> Result<(), String> {
    let mut response = client
        .get(&asset.url)
        .send()
        .await
        .map_err(|err| format!("update: download: {err}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "update: download returned HTTP {}",
            response.status()
        ));
    }
    if let Some(length) = response.content_length() {
        if length > MAX_UPDATE_BYTES {
            return Err("update: release asset is too large".to_owned());
        }
    }
    let mut file = File::create(destination)
        .map_err(|err| format!("update: {}: {err}", destination.display()))?;
    let mut hasher = Sha256::new();
    let mut written: u64 = 0;
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                written = written.saturating_add(chunk.len() as u64);
                if written > MAX_UPDATE_BYTES {
                    drop(file);
                    let _ = fs::remove_file(destination);
                    return Err("update: release asset is too large".to_owned());
                }
                hasher.update(&chunk);
                if let Err(err) = file.write_all(&chunk) {
                    drop(file);
                    let _ = fs::remove_file(destination);
                    return Err(format!("update: {}: {err}", destination.display()));
                }
            }
            Ok(None) => break,
            Err(err) => {
                drop(file);
                let _ = fs::remove_file(destination);
                return Err(format!("update: download: {err}"));
            }
        }
    }
    drop(file);
    let digest = hex::encode(hasher.finalize());
    if !digest.eq_ignore_ascii_case(&asset.sha256) {
        let _ = fs::remove_file(destination);
        return Err("update: SHA-256 does not match the release digest".to_owned());
    }
    Ok(())
}

fn schedule_exit(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(600));
        app.exit(0);
    });
}

#[cfg(windows)]
fn launch_installer(app: tauri::AppHandle, path: &Path) -> Result<UpdateOutcome, String> {
    std::process::Command::new(path)
        .arg("/S")
        .spawn()
        .map_err(|err| format!("update: could not start installer: {err}"))?;
    schedule_exit(app);
    Ok(UpdateOutcome {
        method: "installer-started".to_owned(),
        path: path.display().to_string(),
    })
}

#[cfg(target_os = "linux")]
fn launch_installer(_app: tauri::AppHandle, path: &Path) -> Result<UpdateOutcome, String> {
    // A .deb needs root. pkexec asks the desktop polkit agent; when that is
    // missing, hand the verified package to the desktop's installer instead.
    // The manager stays open here: a cancelled polkit prompt must not close
    // the app, and Linux lets dpkg replace files of a running process.
    if std::process::Command::new("pkexec")
        .arg("dpkg")
        .arg("-i")
        .arg(path)
        .spawn()
        .is_ok()
    {
        return Ok(UpdateOutcome {
            method: "installer-started".to_owned(),
            path: path.display().to_string(),
        });
    }
    std::process::Command::new("xdg-open")
        .arg(path)
        .spawn()
        .map_err(|err| format!("update: could not open the downloaded package: {err}"))?;
    Ok(UpdateOutcome {
        method: "opened".to_owned(),
        path: path.display().to_string(),
    })
}

#[cfg(not(any(windows, target_os = "linux")))]
fn launch_installer(_app: tauri::AppHandle, _path: &Path) -> Result<UpdateOutcome, String> {
    Err("update: this platform has no installer".to_owned())
}

/// Download the newest release installer, verify its digest, and start it.
#[tauri::command]
pub async fn install_update(app: tauri::AppHandle) -> Result<UpdateOutcome, String> {
    let _guard = UpdateGuard::acquire()?;
    let client = reqwest::Client::builder()
        .user_agent(concat!("furis/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(UPDATE_CONNECT_TIMEOUT)
        .read_timeout(UPDATE_READ_TIMEOUT)
        .https_only(true)
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|err| format!("update: {err}"))?;
    let release = fetch_latest_release(&client).await?;
    let tag = release_tag(&release)?;
    if compare_versions(&tag, env!("CARGO_PKG_VERSION")) != std::cmp::Ordering::Greater {
        return Err("update: already on the latest version".to_owned());
    }
    let asset = select_asset(&release, std::env::consts::OS, std::env::consts::ARCH)?;
    let dir = update_dir(&tag)?;
    let path = dir.join(&asset.name);
    let result = match download_and_verify(&client, &asset, &path).await {
        Ok(()) => launch_installer(app, &path),
        Err(err) => Err(err),
    };
    if result.is_err() {
        // A failed download leaves a large partial file behind. The private
        // root is ours alone, so remove it (the installer keeps it on success).
        if let Some(root) = dir.parent() {
            let _ = fs::remove_dir_all(root);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release() -> serde_json::Value {
        serde_json::json!({
            "tag_name": "v0.5.0",
            "assets": [
                {
                    "name": "furis-daemon.exe",
                    "browser_download_url": "https://example.com/furis-daemon.exe",
                    "digest": format!("sha256:{}", "1".repeat(64)),
                    "size": 10
                },
                {
                    "name": "Furis_0.5.0_x64-setup.exe",
                    "browser_download_url": "https://example.com/Furis_0.5.0_x64-setup.exe",
                    "digest": format!("sha256:{}", "A".repeat(64)),
                    "size": 100
                },
                {
                    "name": "Furis_0.5.0_amd64.deb",
                    "browser_download_url": "https://example.com/Furis_0.5.0_amd64.deb",
                    "digest": format!("sha256:{}", "b".repeat(64)),
                    "size": 200
                }
            ]
        })
    }

    #[test]
    fn selects_the_installer_for_each_platform() {
        let win = select_asset(&release(), "windows", "x86_64").expect("windows");
        assert_eq!(win.name, "Furis_0.5.0_x64-setup.exe");
        assert_eq!(win.sha256, "a".repeat(64));
        let linux = select_asset(&release(), "linux", "x86_64").expect("linux");
        assert_eq!(linux.name, "Furis_0.5.0_amd64.deb");
        assert_eq!(linux.sha256, "b".repeat(64));
        assert!(select_asset(&release(), "linux", "aarch64").is_err());
    }

    #[test]
    fn rejects_missing_or_malformed_digest() {
        let mut value = release();
        value["assets"][1].as_object_mut().unwrap().remove("digest");
        assert!(select_asset(&value, "windows", "x86_64").is_err());

        let mut value = release();
        value["assets"][1]["digest"] = serde_json::json!("md5:abc");
        assert!(select_asset(&value, "windows", "x86_64").is_err());

        let mut value = release();
        value["assets"][1]["digest"] = serde_json::json!(format!("sha256:{}", "z".repeat(64)));
        assert!(select_asset(&value, "windows", "x86_64").is_err());
    }

    #[test]
    fn rejects_unsafe_names_and_urls() {
        let mut value = release();
        value["assets"][1]["name"] = serde_json::json!("../x64-setup.exe");
        assert!(select_asset(&value, "windows", "x86_64").is_err());

        let mut value = release();
        value["assets"][1]["browser_download_url"] = serde_json::json!("http://example.com/x");
        assert!(select_asset(&value, "windows", "x86_64").is_err());
    }

    #[test]
    fn tag_is_normalized() {
        assert_eq!(release_tag(&release()).expect("tag"), "0.5.0");
        assert!(release_tag(&serde_json::json!({ "tag_name": "  " })).is_err());
    }

    #[test]
    fn a_second_install_is_refused_while_one_runs() {
        let guard = UpdateGuard::acquire().expect("first install starts");
        assert!(UpdateGuard::acquire().is_err());
        drop(guard);
        assert!(UpdateGuard::acquire().is_ok());
    }

    #[test]
    fn sha256_file_check_accepts_match_and_rejects_mismatch() {
        let path = std::env::temp_dir().join(format!(
            "furis-update-test-{}-{}.bin",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|span| span.as_nanos())
                .unwrap_or(0)
        ));
        fs::write(&path, b"furis update payload").expect("write");
        let mut hasher = Sha256::new();
        hasher.update(b"furis update payload");
        let digest = hex::encode(hasher.finalize());
        assert!(verify_sha256_file(&path, &digest).is_ok());
        assert!(verify_sha256_file(&path, &"0".repeat(64)).is_err());
        let _ = fs::remove_file(&path);
    }
}
