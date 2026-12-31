use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ProcessKind {
    Ai,
    Browser,
    Simulator,
    DevServer,
    Build,
    System,
    Background,
    App,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ParentStatus {
    Ended,
    Unknown,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessItem {
    pub key: String,
    pub name: String,
    pub memory: u64,
    pub cpu_percent: f32,
    pub parent_status: Option<ParentStatus>,
    pub launched: Vec<String>,
    /// How long an AI session has run. Why: every session is called "Claude", so the run time tells the rows apart
    /// the same way the "작업" rows below do (decision 2026-12-10, 1A).
    pub running_secs: Option<u64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessGroup {
    pub kind: ProcessKind,
    pub count: usize,
    pub memory: u64,
    pub cpu_percent: f32,
    pub items: Vec<ProcessItem>,
}

pub struct ProcessFact {
    pub pid: u32,
    pub started: u64,
    pub parent: Option<u32>,
    pub name: String,
    pub kind: ProcessKind,
    pub session_name: Option<String>,
    pub memory: u64,
    pub cpu_percent: f32,
    pub chrome: bool,
}

#[derive(Default)]
pub struct ProcessGroupSampler {
    previous: HashMap<u32, BrowserParent>,
}

struct BrowserParent {
    started: u64,
    original_parent: Option<(u32, u64)>,
    status: Option<ParentStatus>,
}

impl ProcessGroupSampler {
    pub fn collect(&mut self, facts: Vec<ProcessFact>) -> Vec<ProcessGroup> {
        let by_pid: HashMap<_, _> = facts.iter().map(|fact| (fact.pid, fact)).collect();
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        let mut parents = HashMap::new();
        let mut entries: BTreeMap<(ProcessKind, String), ProcessItem> = BTreeMap::new();
        let mut launched: BTreeMap<u32, BTreeMap<(ProcessKind, String), String>> = BTreeMap::new();
        for fact in &facts {
            let ancestors = ancestors(fact, &by_pid);
            let session = std::iter::once(fact)
                .chain(ancestors.iter().copied())
                .find(|node| node.session_name.is_some());
            let browser = fact
                .chrome
                .then(|| {
                    std::iter::once(fact)
                        .chain(ancestors.iter().copied())
                        .take_while(|node| node.chrome)
                        .filter(|node| node.kind == ProcessKind::Browser)
                        .last()
                })
                .flatten();
            let kind = match fact.kind {
                ProcessKind::Simulator | ProcessKind::DevServer | ProcessKind::Build => fact.kind,
                _ if browser.is_some() => ProcessKind::Browser,
                ProcessKind::System => ProcessKind::System,
                _ if session.is_some() => ProcessKind::Ai,
                ProcessKind::Background => ProcessKind::Background,
                _ => ProcessKind::App,
            };
            let (key, name) = match kind {
                ProcessKind::Ai => {
                    let owner = session.expect("AI group has a session");
                    (
                        owner.pid.to_string(),
                        owner.session_name.as_ref().unwrap().clone(),
                    )
                }
                ProcessKind::Browser => {
                    let root = browser.expect("browser group has a root");
                    (root.pid.to_string(), root.name.clone())
                }
                _ => (fact.name.clone(), fact.name.clone()),
            };
            let parent_status = browser
                .filter(|_| kind == ProcessKind::Browser)
                .and_then(|root| {
                    parents
                        .entry(root.pid)
                        .or_insert_with(|| self.browser_parent(root, &by_pid))
                        .status
                });
            let item = entries
                .entry((kind, key.clone()))
                .or_insert_with(|| ProcessItem {
                    key: key.clone(),
                    name: name.clone(),
                    memory: 0,
                    cpu_percent: 0.0,
                    parent_status,
                    launched: Vec::new(),
                    running_secs: session
                        .filter(|_| kind == ProcessKind::Ai)
                        .map(|owner| now.saturating_sub(owner.started)),
                });
            item.memory += fact.memory;
            item.cpu_percent += fact.cpu_percent;
            if matches!(
                kind,
                ProcessKind::Browser
                    | ProcessKind::Simulator
                    | ProcessKind::DevServer
                    | ProcessKind::Build
            ) && let Some(owner) = session
            {
                launched
                    .entry(owner.pid)
                    .or_default()
                    .insert((kind, key), name);
            }
        }
        self.previous = parents;
        for (pid, children) in launched {
            if let Some(session) = entries.get_mut(&(ProcessKind::Ai, pid.to_string())) {
                session.launched = children.into_values().collect();
            }
        }
        let mut groups = BTreeMap::new();
        for ((kind, _), item) in entries {
            let group = groups.entry(kind).or_insert_with(|| ProcessGroup {
                kind,
                count: 0,
                memory: 0,
                cpu_percent: 0.0,
                items: Vec::new(),
            });
            group.count += 1;
            group.memory += item.memory;
            group.cpu_percent += item.cpu_percent;
            group.items.push(item);
        }
        let mut result: Vec<_> = groups.into_values().collect();
        for group in &mut result {
            group
                .items
                .sort_by_key(|item| std::cmp::Reverse(item.memory));
        }
        result.sort_by_key(|group| std::cmp::Reverse(group.memory));
        result
    }

    fn browser_parent(
        &self,
        root: &ProcessFact,
        facts: &HashMap<u32, &ProcessFact>,
    ) -> BrowserParent {
        let active_parent = root
            .parent
            .filter(|&pid| pid > 1 && root.started > 0)
            .and_then(|pid| {
                facts
                    .get(&pid)
                    .filter(|parent| parent.started > 0 && parent.started <= root.started)
                    .map(|parent| (pid, parent.started))
            });
        let previous = self
            .previous
            .get(&root.pid)
            .filter(|prior| prior.started == root.started);
        let original_parent =
            active_parent.or_else(|| previous.and_then(|prior| prior.original_parent));
        let status = if active_parent.is_some() {
            None
        } else if root.parent == Some(1)
            && original_parent.is_some_and(|(pid, started)| {
                facts.get(&pid).is_none_or(|node| node.started != started)
            })
        {
            Some(ParentStatus::Ended)
        } else {
            Some(ParentStatus::Unknown)
        };
        BrowserParent {
            started: root.started,
            original_parent,
            status,
        }
    }
}

fn ancestors<'a>(
    fact: &'a ProcessFact,
    facts: &HashMap<u32, &'a ProcessFact>,
) -> Vec<&'a ProcessFact> {
    let mut chain = Vec::new();
    let mut parent = fact.parent;
    while let Some(node) = parent.and_then(|pid| facts.get(&pid)).copied() {
        if chain.len() == 128
            || node.pid == fact.pid
            || chain
                .iter()
                .any(|prior: &&ProcessFact| prior.pid == node.pid)
        {
            break;
        }
        chain.push(node);
        parent = node.parent;
    }
    chain
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fact(pid: u32, parent: u32, kind: ProcessKind) -> ProcessFact {
        ProcessFact {
            pid,
            started: u64::from(pid) * 10,
            parent: Some(parent),
            name: format!("Process {pid}"),
            kind,
            session_name: (kind == ProcessKind::Ai).then(|| format!("Session {pid}")),
            memory: 100,
            cpu_percent: 5.0,
            chrome: kind == ProcessKind::Browser,
        }
    }

    fn group(groups: &[ProcessGroup], kind: ProcessKind) -> &ProcessGroup {
        groups.iter().find(|group| group.kind == kind).unwrap()
    }

    #[test]
    fn nested_sessions_own_only_their_own_processes_and_track_automated_children() {
        let facts = vec![
            fact(10, 1, ProcessKind::Ai),
            fact(11, 10, ProcessKind::App),
            fact(12, 11, ProcessKind::Ai),
            fact(13, 12, ProcessKind::App),
            fact(14, 12, ProcessKind::DevServer),
            fact(15, 12, ProcessKind::Browser),
            ProcessFact {
                chrome: true,
                ..fact(16, 15, ProcessKind::App)
            },
            ProcessFact {
                chrome: true,
                ..fact(17, 1, ProcessKind::App)
            },
        ];
        let groups = ProcessGroupSampler::default().collect(facts);
        let ai = group(&groups, ProcessKind::Ai);
        let outer = ai.items.iter().find(|item| item.key == "10").unwrap();
        let inner = ai.items.iter().find(|item| item.key == "12").unwrap();
        assert_eq!((ai.count, ai.memory), (2, 400));
        assert_eq!(outer.memory, 200);
        assert!(outer.launched.is_empty());
        assert_eq!(inner.memory, 200);
        assert_eq!(inner.launched.len(), 2);
        assert_eq!(group(&groups, ProcessKind::Browser).memory, 200);
        assert_eq!(group(&groups, ProcessKind::Browser).count, 1);
        assert_eq!(group(&groups, ProcessKind::App).memory, 100);
        assert_eq!(groups.iter().map(|group| group.memory).sum::<u64>(), 800);
    }

    #[test]
    fn distinguishes_confirmed_orphans_from_unknown_parents_and_reused_pids() {
        let mut sampler = ProcessGroupSampler::default();
        let groups = sampler.collect(vec![
            fact(10, 1, ProcessKind::App),
            fact(11, 10, ProcessKind::Browser),
            fact(12, 1, ProcessKind::Browser),
        ]);
        let browsers = group(&groups, ProcessKind::Browser);
        assert_eq!(browsers.items[0].parent_status, None);
        assert_eq!(browsers.items[1].parent_status, Some(ParentStatus::Unknown));
        let groups = sampler.collect(vec![
            ProcessFact {
                started: 1000,
                ..fact(10, 1, ProcessKind::App)
            },
            fact(11, 1, ProcessKind::Browser),
        ]);
        assert_eq!(
            group(&groups, ProcessKind::Browser).items[0].parent_status,
            Some(ParentStatus::Ended)
        );
        let groups = sampler.collect(vec![ProcessFact {
            started: 5000,
            ..fact(11, 1, ProcessKind::Browser)
        }]);
        assert_eq!(
            group(&groups, ProcessKind::Browser).items[0].parent_status,
            Some(ParentStatus::Unknown)
        );
    }
    #[test]
    fn background_processes_stay_apart_from_apps_unless_a_session_started_them() {
        let groups = ProcessGroupSampler::default().collect(vec![
            fact(10, 1, ProcessKind::Ai),
            fact(11, 10, ProcessKind::Background),
            fact(12, 1, ProcessKind::Background),
            fact(13, 1, ProcessKind::App),
        ]);
        let ai = group(&groups, ProcessKind::Ai);
        assert_eq!((ai.count, ai.memory), (1, 200));
        assert!(ai.items[0].running_secs.is_some());
        let background = group(&groups, ProcessKind::Background);
        assert_eq!((background.count, background.memory), (1, 100));
        assert_eq!(background.items[0].running_secs, None);
        assert_eq!(group(&groups, ProcessKind::App).count, 1);
    }
}
