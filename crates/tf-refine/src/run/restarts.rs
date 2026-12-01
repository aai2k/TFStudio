use super::{
    Design, Engine, EngineRun, Grouped, Hooks, Operand, Options, Progress, RefineError,
    RunProgress, Workers, iterate, perturbed, restart_rng,
};
use std::sync::Arc;

pub(super) struct Starts<'a> {
    pub design: &'a Design,
    pub rows: &'a [Operand],
    pub groups: Option<Arc<Grouped>>,
    pub workers: &'a Workers,
    pub options: Options,
    pub percent: f64,
    pub seed: u32,
}

#[derive(Default)]
struct Results {
    best: Option<EngineRun>,
    iterations: usize,
}

impl Results {
    fn add(
        &mut self,
        found: EngineRun,
        index: usize,
        run: &RunProgress,
        previous: f64,
        hooks: &mut dyn Hooks,
    ) {
        self.iterations += found.iterations;
        if self
            .best
            .as_ref()
            .is_none_or(|best| found.merit < best.merit)
        {
            self.best = Some(found);
        }
        let best = self.best.as_ref().expect("at least one restart");
        hooks.progress(&Progress {
            method: run.method,
            method_index: run.method_index,
            restarts_done: index,
            iteration: run.offset + self.iterations,
            merit: best.merit,
            optical_merit: best.optical_merit,
            best_merit: previous.min(best.merit),
            design: &best.design,
        });
    }
}

impl Starts<'_> {
    fn one(&self, index: usize, cancelled: impl Fn() -> bool) -> Result<EngineRun, RefineError> {
        let start = perturbed(
            self.design,
            self.percent,
            &mut restart_rng(self.seed, index),
        );
        let engine = Engine::with_groups(
            &start,
            self.rows,
            self.options,
            self.groups.clone(),
            self.workers.clone(),
        )?;
        iterate(engine, &start, self.options.max_iterations, |_, _| {
            cancelled()
        })
    }

    pub(super) fn run(
        &self,
        count: usize,
        run: &RunProgress,
        previous: f64,
        hooks: &mut dyn Hooks,
    ) -> Result<Option<EngineRun>, RefineError> {
        let mut results = Results::default();
        let mut index = 1;
        while index <= count && !hooks.cancelled() {
            #[cfg(not(target_arch = "wasm32"))]
            if count > 1
                && let Some(pool) = self.workers.pool()
            {
                let size = pool.current_num_threads().min(count - index + 1);
                self.batch(index, size, hooks, |found, number, hooks| {
                    results.add(found, number, run, previous, hooks)
                })?;
                index += size;
                continue;
            }
            let found = self.one(index, || hooks.cancelled())?;
            results.add(found, index, run, previous, hooks);
            index += 1;
        }
        Ok(results.best.map(|mut best| {
            best.iterations = results.iterations;
            best
        }))
    }

    /// Keep a bounded batch in flight. Hooks stay on the calling thread, which can poll Stop
    /// while any restart is working. Consume answers in seed order, including equal scores.
    #[cfg(not(target_arch = "wasm32"))]
    fn batch(
        &self,
        first: usize,
        size: usize,
        hooks: &mut dyn Hooks,
        mut report: impl FnMut(EngineRun, usize, &mut dyn Hooks),
    ) -> Result<(), RefineError> {
        use std::sync::{
            atomic::{AtomicBool, Ordering},
            mpsc,
        };
        let stopped = AtomicBool::new(false);
        let pool = self.workers.pool().expect("native restart pool");
        pool.in_place_scope(|scope| {
            let mut receivers = Vec::with_capacity(size);
            for index in first..first + size {
                let (send, receive) = mpsc::channel();
                let stop = &stopped;
                scope.spawn(move |_| {
                    let result = self.one(index, || stop.load(Ordering::Relaxed));
                    if result.is_err() {
                        stop.store(true, Ordering::Relaxed);
                    }
                    let _ = send.send(result);
                });
                receivers.push(receive);
            }
            for (offset, receive) in receivers.into_iter().enumerate() {
                let result = wait_for_restart(receive, &stopped, hooks)?;
                report(result, first + offset, hooks);
            }
            Ok(())
        })
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn wait_for_restart(
    receiver: std::sync::mpsc::Receiver<Result<EngineRun, RefineError>>,
    stopped: &std::sync::atomic::AtomicBool,
    hooks: &dyn Hooks,
) -> Result<EngineRun, RefineError> {
    use std::{
        sync::{atomic::Ordering, mpsc::RecvTimeoutError},
        time::Duration,
    };
    loop {
        if hooks.cancelled() {
            stopped.store(true, Ordering::Relaxed);
        }
        match receiver.recv_timeout(Duration::from_millis(20)) {
            Ok(result) => return result,
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => {
                stopped.store(true, Ordering::Relaxed);
                return Err(RefineError::Settings(
                    "a restart worker stopped unexpectedly".into(),
                ));
            }
        }
    }
}
