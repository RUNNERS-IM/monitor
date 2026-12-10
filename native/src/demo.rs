//! Debug runs only (the app reads `Sampler.demoSnapshot` only when not packaged): `MONITOR_DEMO=1` swaps this computer's names for made-up ones, so screenshots for the public
//! homepage show no real session names, folders or host name. Every number is made up too (a 16 GB Mac
//! running short on memory, CPU 62 %, disk 71 %), so each screenshot shows the same believable picture.

use crate::cleanup::{Candidate, Cleanup, KindTotal};
use crate::process_groups::{ParentStatus, ProcessGroup, ProcessItem, ProcessKind};
use crate::snapshot::{AppKind, AppUse, ClaudeSession, Pressure, QuitKind, Snapshot};

const GB: u64 = 1024 * 1024 * 1024;

/// `korean` picks the made-up session names, so the Korean page gets Korean names and every other page English ones.
pub fn apply(snap: &mut Snapshot, korean: bool) {
    snap.host = "MacBook Pro".into();
    snap.cpu_percent = 62.0;
    // Why: a fixed wave instead of the real history, so the CPU line in the panel looks the same in every shot.
    snap.cpu_history = (0..60)
        .map(|i| 50.0 + 12.0 * ((i as f32) * 0.35).sin() + if i > 50 { 8.0 } else { 0.0 })
        .collect();
    snap.memory_history = (0..60)
        .map(|i| 80.0 + 6.0 * ((i as f32) * 0.2).sin())
        .collect();
    snap.disk_total = 1000 * 1000 * 1000 * 1000;
    snap.disk_used = snap.disk_total / 100 * 71;
    // Why: the "why slow" card only shows when memory is short, and the homepage needs it showing.
    snap.memory_pressure = Pressure::Warn;
    snap.slow_memory = true;
    let gb = |gb: f64| (gb * GB as f64) as u64;
    snap.memory_total = 16 * GB;
    snap.memory_used = gb(13.8);
    snap.memory_wired = gb(2.1);
    snap.memory_compressed = gb(0.8);
    snap.cpu_system_percent = 6.0;
    snap.memory_cache = gb(4.0);
    snap.memory_free = gb(0.5);
    snap.swap_used = 6 * GB;
    let app = |name: &str, gb: f64, quittable: bool| AppUse {
        name: name.into(),
        cpu_percent: 4.0,
        memory: (gb * GB as f64) as u64,
        quit: quittable.then_some(QuitKind::App),
        kind: AppKind::App,
        bundle_id: None,
        quittable,
        sessions: None,
        folder: None,
        running_secs: None,
        pids: Vec::new(),
        bundle: None,
    };
    let mut claude = app("claude", 2.8, false);
    claude.sessions = Some(4);
    // Why: a dev server left running is the first thing the "worth doing now" card suggests, so the demo has one.
    let mut server = app("nuxt dev", 1.6, true);
    server.kind = AppKind::DevServer;
    server.quit = Some(QuitKind::Process);
    server.folder = Some("my-site".into());
    server.running_secs = Some(18 * 3600);
    snap.top_memory = vec![
        app("Google Chrome", 3.2, true),
        claude,
        server,
        app("Slack", 1.4, true),
        app("Prompt", 0.9, false),
    ];
    snap.top_cpu = snap.top_memory.clone();
    let session = |pid: u32, name: &str, mins: u64, busy: bool| ClaudeSession {
        pid,
        name: Some(name.into()),
        running_secs: mins * 60,
        busy,
        human: true,
    };
    let names = if korean {
        ["웹사이트 고치기", "앱 번역", "결제 화면", "버그 정리"]
    } else {
        [
            "Fix website",
            "Translate app",
            "Checkout screen",
            "Bug sweep",
        ]
    };
    snap.claude_sessions = vec![
        session(101, names[0], 95, true),
        session(102, names[1], 72, true),
        session(103, names[2], 48, false),
        session(104, names[3], 30, false),
    ];
    snap.process_groups = Some(process_groups());
    // Why: the heavy-job row comes from heavy-run, an in-house tool other people do not have.
    snap.heavy_job = None;
}

/// The same made-up computer split by kind: the four sessions above, the dev server one of them started, a headless
/// browser whose starter has ended, and the apps from the top list.
fn process_groups() -> Vec<ProcessGroup> {
    let item = |name: &str, gb: f64, cpu: f32| ProcessItem {
        key: name.into(),
        name: name.into(),
        memory: (gb * GB as f64) as u64,
        cpu_percent: cpu,
        parent_status: None,
        launched: Vec::new(),
        running_secs: None,
    };
    let group = |kind: ProcessKind, items: Vec<ProcessItem>| ProcessGroup {
        kind,
        count: items.len(),
        memory: items.iter().map(|item| item.memory).sum(),
        cpu_percent: items.iter().map(|item| item.cpu_percent).sum(),
        items,
    };
    // Why: Monitor never shows what a session is called (shared decision 2026-11-02 4A), so every row reads "Claude"
    // and the run time, the same minutes as the sessions above, tells them apart.
    let session = |mins: u64, gb: f64, cpu: f32| ProcessItem {
        key: format!("claude-{mins}"),
        running_secs: Some(mins * 60),
        ..item("Claude", gb, cpu)
    };
    let mut first = session(95, 0.9, 6.0);
    first.launched = vec!["nuxt dev".into()];
    let mut browser = item("Google Chrome for Testing", 1.1, 3.0);
    browser.parent_status = Some(ParentStatus::Ended);
    vec![
        group(
            ProcessKind::App,
            vec![
                item("Google Chrome", 3.2, 4.0),
                item("Slack", 1.4, 4.0),
                item("Prompt", 0.9, 4.0),
            ],
        ),
        group(
            ProcessKind::Ai,
            vec![
                first,
                session(72, 0.8, 5.0),
                session(48, 0.6, 1.0),
                session(30, 0.5, 1.0),
            ],
        ),
        group(ProcessKind::DevServer, vec![item("nuxt dev", 1.6, 4.0)]),
        group(
            ProcessKind::System,
            vec![
                item("WindowServer", 1.0, 9.0),
                item("kernel_task", 0.4, 6.0),
            ],
        ),
        group(ProcessKind::Browser, vec![browser]),
        group(
            ProcessKind::Background,
            vec![
                item("mds_stores", 0.7, 3.0),
                item("cloudd", 0.3, 1.0),
                item("photoanalysisd", 0.2, 1.0),
            ],
        ),
    ]
}

/// A made-up "what could be cleaned" list, so the expanded row never shows this computer's real folders.
pub fn cleanup(measured_at: u64) -> Cleanup {
    let gb = |gb: f64| (gb * GB as f64) as u64;
    let top = vec![
        Candidate {
            path: "~/Library/Caches".into(),
            bytes: gb(18.4),
        },
        Candidate {
            path: "~/Library/Developer/Xcode/DerivedData".into(),
            bytes: gb(9.8),
        },
        Candidate {
            path: "~/git/my-app/node_modules".into(),
            bytes: gb(6.2),
        },
    ];
    let kind = |kind: &str, size: f64| KindTotal {
        kind: kind.into(),
        bytes: gb(size),
    };
    let kinds = vec![
        kind("cache", 22.1),
        kind("build", 13.2),
        kind("docker", 8.4),
        kind("packages", 6.2),
    ];
    Cleanup {
        total: gb(49.9),
        top,
        kinds,
        measured_at,
    }
}
