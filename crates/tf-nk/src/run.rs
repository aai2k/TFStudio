//! What a run tells its caller as it goes, and how it is stopped.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};

/// The stage a run has reached: `held` (a metal fitted at the entered thickness before the
/// thickness is searched), `scan` with the `total` of trial thicknesses, `ranking` with `done`
/// of `total` shortlisted thicknesses, `final` and `points`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Progress {
    pub stage: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<usize>,
}

impl Progress {
    pub(crate) fn stage(stage: &'static str) -> Progress {
        Progress {
            stage,
            done: None,
            total: None,
        }
    }

    pub(crate) fn scan(total: usize) -> Progress {
        Progress {
            total: Some(total),
            ..Progress::stage("scan")
        }
    }

    pub(crate) fn ranking(done: usize, total: usize) -> Progress {
        Progress {
            stage: "ranking",
            done: Some(done),
            total: Some(total),
        }
    }
}

/// The run was stopped before it finished.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stopped;

/// A flag that stops a run, and a listener for its progress; both optional.
#[derive(Clone, Copy, Default)]
pub struct Hooks<'a> {
    pub stop: Option<&'a AtomicBool>,
    pub progress: Option<&'a dyn Fn(&Progress)>,
}

pub(crate) type Run<'a> = Hooks<'a>;

impl Hooks<'_> {
    pub(crate) fn check(&self) -> Result<(), Stopped> {
        if self.stop.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
            Err(Stopped)
        } else {
            Ok(())
        }
    }

    pub(crate) fn report(&self, progress: Progress) -> Result<(), Stopped> {
        self.check()?;
        if let Some(listener) = self.progress {
            listener(&progress);
        }
        Ok(())
    }

    /// The same stop with nobody listening.
    pub(crate) fn silent(&self) -> Hooks<'_> {
        Hooks {
            stop: self.stop,
            progress: None,
        }
    }
}
