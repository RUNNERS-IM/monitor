//! Monitor's native module, loaded by the Electron main process (electron/main/native.ts).
//! Why one module: RUNNERS apps reach OS features through a single Node native module instead of helper programs.
//! Everything slow (a reading, the folder scan, quitting an app) runs off the main thread and returns a Promise.
//! Results cross to JavaScript as JSON text with the same camelCase fields the panel reads.

mod actions;
mod bars;
mod cleanup;
mod demo;
mod extra;
mod front;
mod process_groups;
mod prune;
mod snapshot;

use std::path::Path;
use std::sync::{Arc, Mutex};

use napi::bindgen_prelude::*;
use napi::{Env, Task};
use napi_derive::napi;

/// One piece of blocking work for the libuv thread pool; it resolves to text (JSON or a number).
pub struct Work(Option<Box<dyn FnOnce() -> std::result::Result<String, String> + Send>>);

impl Work {
    fn new(
        run: impl FnOnce() -> std::result::Result<String, String> + Send + 'static,
    ) -> AsyncTask<Work> {
        AsyncTask::new(Work(Some(Box::new(run))))
    }
}

impl Task for Work {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<String> {
        let run = self
            .0
            .take()
            .ok_or_else(|| Error::from_reason("work already ran"))?;
        run().map_err(Error::from_reason)
    }

    fn resolve(&mut self, _env: Env, output: String) -> Result<String> {
        Ok(output)
    }
}

fn to_json<T: serde::Serialize>(value: &T) -> std::result::Result<String, String> {
    serde_json::to_string(value).map_err(|e| e.to_string())
}

/// Keeps the system counters between readings (CPU use is a difference of two readings) and the last reading,
/// so Quit and Pause act on exactly the processes the panel showed.
#[napi]
pub struct Sampler {
    inner: Arc<Mutex<snapshot::Sampler>>,
    last: Arc<Mutex<Option<snapshot::Snapshot>>>,
}

#[napi]
impl Sampler {
    #[napi(constructor)]
    pub fn new() -> Result<Self> {
        let inner = snapshot::Sampler::new()
            .map_err(|e| Error::from_reason(format!("failed to open system counters: {e}")))?;
        Ok(Self {
            inner: Arc::new(Mutex::new(inner)),
            last: Arc::new(Mutex::new(None)),
        })
    }

    /// Takes one reading and resolves to its JSON.
    #[napi(ts_return_type = "Promise<string>")]
    pub fn sample(&self) -> AsyncTask<Work> {
        let (inner, last) = (self.inner.clone(), self.last.clone());
        Work::new(move || {
            let snap = inner.lock().map_err(|e| e.to_string())?.sample();
            let json = to_json(&snap);
            *last.lock().map_err(|e| e.to_string())? = Some(snap);
            json
        })
    }

    /// Debug runs only (`MONITOR_DEMO=1`): the last reading with made-up names, for the panel's screenshots.
    /// The tray and the slow-computer popup keep reading the real one.
    #[napi]
    pub fn demo_snapshot(&self, korean: bool) -> Option<String> {
        let mut snap = self.last.lock().ok()?.clone()?;
        demo::apply(&mut snap, korean);
        to_json(&snap).ok()
    }

    /// Asks the app named `name` in the last reading to quit, the way ⌘Q does, or ends a dev server; resolves to the
    /// JSON of `actions::QuitReport` once it has ended or after a few seconds. Never force-kills.
    #[napi(ts_return_type = "Promise<string>")]
    pub fn quit_app(&self, name: String) -> AsyncTask<Work> {
        let last = self.last.clone();
        Work::new(move || {
            let app = last
                .lock()
                .map_err(|e| e.to_string())?
                .as_ref()
                .and_then(|snap| {
                    snap.top_cpu
                        .iter()
                        .chain(&snap.top_memory)
                        .find(|a| a.name == name)
                        .cloned()
                })
                .ok_or_else(|| format!("{name} is no longer running"))?;
            to_json(&actions::quit_app(&app)?)
        })
    }
}

/// The bundle id of the app in front (com.apple.Terminal), or null when there is none or this is not a Mac.
#[napi]
pub fn front_bundle_id() -> Option<String> {
    front::front_bundle_id()
}

/// The last cleanup result saved in `path`, as JSON, or null when there is none.
#[napi]
pub fn cleanup_load(path: String) -> Option<String> {
    cleanup::load(Path::new(&path)).and_then(|found| to_json(&found).ok())
}

/// Measures every cleanable folder (minutes) on a low-priority thread; resolves to the result's JSON.
/// `progress_path` keeps finished folders so a restart picks up where it stopped.
/// Rejects with "cleanup scan stopped" after `cleanup_stop`, so a half-walked result is never saved.
#[napi(ts_return_type = "Promise<string>")]
pub fn cleanup_measure(progress_path: Option<String>) -> AsyncTask<Work> {
    Work::new(move || {
        let (send, receive) = std::sync::mpsc::channel();
        // Why: its own thread, so lowering the priority never slows the shared thread pool that serves other work.
        std::thread::spawn(move || {
            cleanup::run_in_background();
            let found = cleanup::measure(progress_path.as_deref().map(Path::new));
            let _ = send.send(if cleanup::stopped() {
                Err("cleanup scan stopped".to_owned())
            } else {
                to_json(&found)
            });
        });
        // Why a bounded wait after stop: quitting waits for this pool thread, and one entry on a slow disk can still
        // take a while, so the quit goes on after STOP_WAIT and the walk ends with the process.
        let mut stopped_at = None;
        loop {
            match receive.recv_timeout(std::time::Duration::from_millis(100)) {
                Ok(result) => return result,
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                    return Err("cleanup scan stopped".to_owned());
                }
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            }
            if cleanup::stopped() {
                let since = *stopped_at.get_or_insert_with(std::time::Instant::now);
                if since.elapsed() >= STOP_WAIT {
                    return Err("cleanup scan stopped".to_owned());
                }
            }
        }
    })
}

/// How long a quit waits for the folder walk to notice `cleanup_stop`.
const STOP_WAIT: std::time::Duration = std::time::Duration::from_secs(1);

/// Called when Monitor quits: the folder walk stops at its next entry and `cleanup_measure` rejects within a second.
#[napi]
pub fn cleanup_stop() {
    cleanup::stop();
}

/// Deletes one cleanable kind (`cache`, `packages`, `build`, or a kind in `extra::KINDS`) when someone presses Empty;
/// resolves to `{"freed":bytes,"skipped":parts left,"kept":bytes left,"keptReason":"recent"|"inUse"|null}`.
#[napi(ts_return_type = "Promise<string>")]
pub fn cleanup_empty(kind: String) -> AsyncTask<Work> {
    Work::new(move || {
        if !["cache", "packages", "build"].contains(&kind.as_str())
            && !extra::KINDS.contains(&kind.as_str())
        {
            return Err(format!("unknown kind {kind}"));
        }
        // Why normal priority: the person pressed the button and waits while it says Emptying. At background priority macOS
        // throttles the deletes about three times slower on a quiet Mac (40,000 files: 6 s against 19 s, 2026-12-27) and
        // far more while builds run, so a pnpm store of a million files kept the button busy for many minutes.
        // Monitor emptying by itself (`cleanup_empty_auto`) stays at background priority.
        std::thread::spawn(move || to_json(&cleanup::empty(&kind)))
            .join()
            .map_err(|_| "emptying stopped".to_owned())?
    })
}

/// What Monitor empties by itself when the disk is nearly full: one kind of `cleanup::AUTO_KINDS`, keeping build and
/// package folders of projects opened within a month and simulators used within a month. Resolves like `cleanup_empty`.
#[napi(ts_return_type = "Promise<string>")]
pub fn cleanup_empty_auto(kind: String) -> AsyncTask<Work> {
    Work::new(move || {
        if !cleanup::AUTO_KINDS.contains(&kind.as_str()) {
            return Err(format!("not emptied by itself: {kind}"));
        }
        std::thread::spawn(move || {
            cleanup::run_in_background();
            to_json(&cleanup::empty_auto(&kind))
        })
        .join()
        .map_err(|_| "emptying stopped".to_owned())?
    })
}

/// After emptying by itself, while the disk stays at least `prune::FULL_PERCENT` full: runs pnpm, uv, Yarn and npm's
/// own clean-up commands and resolves with `[{tool, bytes}]` for the tools that freed space. Background priority, like
/// `cleanup_empty_auto`.
#[napi(ts_return_type = "Promise<string>")]
pub fn cleanup_prune_tools() -> AsyncTask<Work> {
    Work::new(move || {
        std::thread::spawn(move || {
            cleanup::run_in_background();
            to_json(&prune::run())
        })
        .join()
        .map_err(|_| "pruning stopped".to_owned())?
    })
}

/// The kinds Monitor empties by itself, in the order it empties them.
#[napi]
pub fn cleanup_auto_kinds() -> Vec<String> {
    cleanup::AUTO_KINDS
        .iter()
        .map(|kind| kind.to_string())
        .collect()
}

#[napi]
pub fn cleanup_save(path: String, json: String) -> Result<()> {
    let found: cleanup::Cleanup =
        serde_json::from_str(&json).map_err(|e| Error::from_reason(e.to_string()))?;
    cleanup::save(Path::new(&path), &found);
    Ok(())
}

/// Debug runs only (`MONITOR_DEMO=1`): a made-up cleanup result as JSON, for the panel's screenshots.
#[napi]
pub fn demo_cleanup() -> Option<String> {
    to_json(&demo::cleanup(cleanup::now())).ok()
}

/// Unix time now, in seconds, from the same clock the cleanup result uses.
#[napi]
pub fn now_secs() -> f64 {
    cleanup::now() as f64
}

/// The tray picture as a 36×36 PNG with the three bars at the given heights (grid units from `barHeight`).
#[napi]
pub fn bars_png(h0: f64, h1: f64, h2: f64, r: u8, g: u8, b: u8) -> Buffer {
    bars::png([h0 as f32, h1 as f32, h2 as f32], [r, g, b]).into()
}

/// The tray picture with `label` drawn after it in the same colour (36 px high, as wide as the label needs).
#[napi]
pub fn bars_label_png(h0: f64, h1: f64, h2: f64, r: u8, g: u8, b: u8, label: String) -> Buffer {
    bars::png_with_label([h0 as f32, h1 as f32, h2 as f32], [r, g, b], &label).into()
}

/// Whether `barsLabelPng` can draw text here (it needs the macOS system font).
#[napi]
pub fn can_label() -> bool {
    bars::can_label()
}

/// Bar height on the 24 grid for a usage fraction (0 – 1).
#[napi]
pub fn bar_height(fraction: f64) -> f64 {
    bars::bar_height(fraction as f32) as f64
}

#[napi]
pub fn ease_out(t: f64) -> f64 {
    bars::ease_out(t as f32) as f64
}
