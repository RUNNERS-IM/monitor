//! The package tools' own clean-up commands, run when emptying by itself left the disk nearly full (user choice 1B,
//! 2026-12-27). Why: emptying by itself keeps caches used within a week, and the biggest caches on these Macs are the
//! download caches of pnpm, uv, Yarn and npm, used every day, so the disk went down only 1 to 2%. Each tool knows which
//! of its files no project uses any more, so its own command frees space without breaking a project.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::Disks;

/// The tools are run only while the disk is at least this full, and stop as soon as it is below.
pub const FULL_PERCENT: f64 = 90.0;

/// Why this long: `pnpm store prune` on a store of a million files takes minutes; a tool that hangs (a lock held by a
/// running install) is stopped so the next one still runs.
const TOOL_SECS: u64 = 15 * 60;

/// In this order: the biggest caches first, so the disk may drop below `FULL_PERCENT` before Yarn and npm, whose
/// caches are emptied whole and have to be downloaded again.
const TOOLS: &[(&str, &[&str])] = &[
    ("pnpm", &["store", "prune"]),
    ("uv", &["cache", "prune"]),
    ("yarn", &["cache", "clean"]),
    ("npm", &["cache", "clean", "--force"]),
];

#[derive(Clone, Debug, Serialize)]
pub struct ToolFreed {
    pub tool: String,
    pub bytes: u64,
}

/// Runs each tool found on this computer while the disk stays at or above `FULL_PERCENT`, and returns how much free
/// space grew while each ran. Why the free space and not the cache size: pnpm puts files into `node_modules` as APFS
/// clones, so the store and the projects share blocks and the store's size overstates what deleting it frees.
pub fn run() -> Vec<ToolFreed> {
    let mut freed = Vec::new();
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return freed;
    };
    let dirs = bin_dirs(&home);
    let path = std::env::join_paths(
        dirs.iter()
            .chain(&[PathBuf::from("/usr/bin"), PathBuf::from("/bin")]),
    )
    .unwrap_or_default();
    for (tool, args) in TOOLS {
        let Some((used, total)) = disk() else { break };
        if total == 0 || (used as f64 * 100.0 / total as f64) < FULL_PERCENT {
            break;
        }
        let Some(program) = dirs.iter().map(|dir| dir.join(tool)).find(|p| p.is_file()) else {
            continue;
        };
        if !ran(&program, args, &home, &path) {
            continue;
        }
        let bytes = disk().map_or(0, |(after, _)| used.saturating_sub(after));
        if bytes > 0 {
            freed.push(ToolFreed {
                tool: tool.to_string(),
                bytes,
            });
        }
    }
    freed
}

/// Where Homebrew, nvm, Volta, pnpm's installer, uv's installer and Cargo put these tools. Why: an app started from
/// the Dock does not get the shell's PATH, and npm, Yarn and pnpm also need `node` from the same places.
fn bin_dirs(home: &Path) -> Vec<PathBuf> {
    let mut dirs = vec![
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
        home.join(".local/bin"),
        home.join(".cargo/bin"),
        home.join(".volta/bin"),
        home.join("Library/pnpm"),
        home.join(".yarn/bin"),
    ];
    // Why the newest: nvm keeps every installed Node, and the newest is the one a shell most likely uses.
    let mut nvm: Vec<PathBuf> = std::fs::read_dir(home.join(".nvm/versions/node"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path().join("bin"))
        .collect();
    nvm.sort_by_key(|dir| version_key(dir));
    dirs.extend(nvm.into_iter().rev());
    dirs.retain(|dir| dir.is_dir());
    dirs
}

/// `v22.11.0/bin` as `[22, 11, 0]`, so v9 sorts before v10.
fn version_key(dir: &Path) -> Vec<u64> {
    dir.parent()
        .and_then(|version| version.file_name())
        .map(|name| {
            name.to_string_lossy()
                .trim_start_matches('v')
                .split('.')
                .map(|part| part.parse().unwrap_or(0))
                .collect()
        })
        .unwrap_or_default()
}

/// Used and total bytes of the system disk, measured the same way as the panel's disk row.
fn disk() -> Option<(u64, u64)> {
    let disks = Disks::new_with_refreshed_list().ok()?;
    disks
        .iter()
        .find(|d| d.mount_point() == Path::new("/"))
        .or_else(|| disks.iter().max_by_key(|d| d.total_space()))
        .map(|d| (d.total_space() - d.available_space(), d.total_space()))
}

/// Runs one tool in the home folder with no input. Why the home folder: these commands act on the shared cache, and
/// inside a project Yarn 2 or later would clean that project's cache instead.
fn ran(program: &Path, args: &[&str], home: &Path, path: &std::ffi::OsStr) -> bool {
    let Ok(mut child) = Command::new(program)
        .args(args)
        .current_dir(home)
        .env("PATH", path)
        // Why: Corepack's yarn and pnpm would otherwise ask before downloading themselves, and nobody can answer.
        .env("COREPACK_ENABLE_DOWNLOAD_PROMPT", "0")
        .env("CI", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return false;
    };
    // Why: a long output fills the pipe and stops the program, so it is read while waiting.
    let mut stdout = child.stdout.take();
    let reader = std::thread::spawn(move || {
        let mut sink = Vec::new();
        if let Some(out) = stdout.as_mut() {
            let _ = out.read_to_end(&mut sink);
        }
    });
    let deadline = Instant::now() + Duration::from_secs(TOOL_SECS);
    let ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(200)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break false;
            }
        }
    };
    let _ = reader.join();
    ok
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn newer_node_sorts_after_older() {
        let mut dirs = [
            PathBuf::from("/n/v10.0.0/bin"),
            PathBuf::from("/n/v9.11.2/bin"),
            PathBuf::from("/n/v22.1.0/bin"),
        ];
        dirs.sort_by_key(|dir| version_key(dir));
        assert_eq!(dirs[2], PathBuf::from("/n/v22.1.0/bin"));
        assert_eq!(dirs[0], PathBuf::from("/n/v9.11.2/bin"));
    }

    #[test]
    fn a_failing_tool_counts_as_not_run() {
        let home = std::env::temp_dir();
        assert!(!ran(
            Path::new("/usr/bin/false"),
            &[],
            &home,
            std::ffi::OsStr::new("/usr/bin")
        ));
        assert!(ran(
            Path::new("/usr/bin/true"),
            &[],
            &home,
            std::ffi::OsStr::new("/usr/bin")
        ));
    }
}
