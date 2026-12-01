//! Native workers shared by the independent optical calculations in one refinement run.

#[cfg(not(target_arch = "wasm32"))]
use std::sync::{Arc, OnceLock};

/// A serial calculation unless a refinement run supplies a budget.
#[derive(Clone, Default)]
pub struct Workers {
    #[cfg(not(target_arch = "wasm32"))]
    native: Option<Arc<Native>>,
}

#[cfg(not(target_arch = "wasm32"))]
struct Native {
    count: usize,
    pool: OnceLock<Option<rayon::ThreadPool>>,
}

impl Workers {
    /// Limit a job to the available CPUs. Short calculations never start the pool.
    pub fn for_run(limit: Option<usize>) -> Self {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let available = std::thread::available_parallelism().map_or(1, usize::from);
            let count = limit.unwrap_or(available).min(available);
            Self {
                native: (count > 1).then(|| {
                    Arc::new(Native {
                        count,
                        pool: OnceLock::new(),
                    })
                }),
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = limit;
            Self::default()
        }
    }

    /// The caller can dispatch one outer batch. Work running on this pool stays serial
    /// inside the batch, including a candidate's own merit and Jacobian.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn pool(&self) -> Option<&rayon::ThreadPool> {
        let native = self.native.as_ref()?;
        let pool = native
            .pool
            .get_or_init(|| {
                rayon::ThreadPoolBuilder::new()
                    .num_threads(native.count)
                    .build()
                    .ok()
            })
            .as_ref()?;
        pool.current_thread_index().is_none().then_some(pool)
    }

    /// Fold expensive values in index order with at most one buffered value per worker.
    /// A wavelength Hessian is quadratic in the number of layers.
    pub fn try_for_each<T: Send, E: Send>(
        &self,
        count: usize,
        work: impl Fn(usize) -> Result<T, E> + Sync,
        mut consume: impl FnMut(usize, T),
    ) -> Result<(), E> {
        #[cfg(not(target_arch = "wasm32"))]
        if count >= 8
            && let Some(pool) = self.pool()
        {
            use rayon::prelude::*;
            let batch = pool.current_num_threads();
            for first in (0..count).step_by(batch) {
                let end = (first + batch).min(count);
                let answers: Vec<_> =
                    pool.install(|| (first..end).into_par_iter().map(&work).collect());
                for (offset, answer) in answers.into_iter().enumerate() {
                    consume(first + offset, answer?);
                }
            }
            return Ok(());
        }
        for index in 0..count {
            consume(index, work(index)?);
        }
        Ok(())
    }

    /// Evaluate sufficiently large independent batches, retaining their original order.
    /// Return None for the caller's serial path, which can reuse its local scratch space.
    pub fn map<T: Send>(
        &self,
        count: usize,
        grain: usize,
        work: impl Fn(usize) -> T + Sync,
    ) -> Option<Vec<T>> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            use rayon::prelude::*;
            if count < 2 * grain {
                return None;
            }
            let pool = self.pool()?;
            Some(pool.install(|| {
                (0..count)
                    .into_par_iter()
                    .with_min_len(grain)
                    .map(&work)
                    .collect()
            }))
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (count, grain, work);
            None
        }
    }
}
