//! The runners of the deep synthesis jobs. A job is one refinement or one child of the search; the
//! runner sends the jobs of a batch to as many threads as it has, a chunk at a time, and returns
//! the answers in item order, so a run gives the same answer however many threads it has. Every job
//! builds its own evaluator from the run's spec, so its answer is a function of the item alone.
//! A Stop ends the batch before its next chunk.

use super::comb::{Grown, grow_seed};
use super::evaluator::{Evaluator, Spec};
use super::moves::{ChildItem, ChildResult, run_child};
use super::prep::{Item, run_rung_item};
use crate::NeedleEnvironments;
use crate::error::SynthError;
use crate::hooks::Stop;
use std::sync::Arc;

/// Sends batches of jobs to threads.
pub struct Runner<'a> {
    pub threads: usize,
    pub(super) stop: Stop<'a>,
    pub(super) environments: Option<NeedleEnvironments<'a>>,
}

impl<'a> Runner<'a> {
    pub fn new(
        threads: usize,
        stop: Stop<'a>,
        environments: Option<NeedleEnvironments<'a>>,
    ) -> Self {
        Runner {
            threads: if cfg!(target_arch = "wasm32") {
                1
            } else {
                threads.max(1)
            },
            stop,
            environments,
        }
    }

    pub fn evaluator(&self, spec: Arc<Spec>) -> Evaluator<'a> {
        Evaluator::with_environments(spec, self.environments, self.stop)
    }

    fn map<T: Send, R: Send>(
        &self,
        jobs: Vec<T>,
        work: &(dyn Fn(T) -> R + Sync),
    ) -> Result<Vec<R>, SynthError> {
        let mut out = Vec::with_capacity(jobs.len());
        let mut jobs = jobs.into_iter().peekable();
        while jobs.peek().is_some() {
            if self.stop.requested() {
                return Err(SynthError::Stopped);
            }
            let mut chunk: Vec<T> = jobs.by_ref().take(self.threads).collect();
            if chunk.len() == 1 {
                out.push(work(chunk.remove(0)));
                continue;
            }
            std::thread::scope(|scope| {
                let handles: Vec<_> = chunk
                    .into_iter()
                    .map(|job| scope.spawn(move || work(job)))
                    .collect();
                for handle in handles {
                    match handle.join() {
                        Ok(answer) => out.push(answer),
                        Err(panic) => std::panic::resume_unwind(panic),
                    }
                }
            });
        }
        Ok(out)
    }

    /// Race rungs and refinements: each item prepared on its first rung and refined up to `upto`
    /// iterations in all.
    pub fn rung(
        &self,
        spec: &Arc<Spec>,
        items: Vec<Item>,
        upto: usize,
    ) -> Result<Vec<Item>, SynthError> {
        self.map(items, &|item| {
            run_rung_item(&self.evaluator(spec.clone()), item, upto)
        })
    }

    /// Search children.
    pub fn children(
        &self,
        spec: &Arc<Spec>,
        items: Vec<ChildItem>,
    ) -> Result<Vec<ChildResult>, SynthError> {
        self.map(items, &|item| {
            run_child(&self.evaluator(spec.clone()), item)
        })
    }

    /// Comb seed growths.
    pub fn grow(
        &self,
        spec: &Arc<Spec>,
        seeds: Vec<Vec<super::film::Film>>,
    ) -> Result<Vec<Grown>, SynthError> {
        self.map(seeds, &|layers| {
            grow_seed(&self.evaluator(spec.clone()), &layers)
        })
    }
}
