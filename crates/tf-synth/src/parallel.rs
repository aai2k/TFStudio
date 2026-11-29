//! Independent refinements run side by side: the candidates of a batch, the rungs of a thin-start
//! restart and the seeds of a smart seed each start from the same design and share nothing, so each
//! gets a thread. The answers come back in the order
//! of the items, so a run gives the same answer however many threads it has.

/// `work` on every item, `threads` at a time, the answers in the order of the items. A panic in
/// `work` goes on to the caller.
pub(crate) fn map_parallel<T, R, F>(items: &[T], threads: usize, work: F) -> Vec<R>
where
    T: Sync,
    R: Send,
    F: Fn(&T) -> R + Sync,
{
    if cfg!(target_arch = "wasm32") {
        return items.iter().map(work).collect();
    }
    let mut answers = Vec::with_capacity(items.len());
    for chunk in items.chunks(threads.max(1)) {
        if let [only] = chunk {
            answers.push(work(only));
            continue;
        }
        std::thread::scope(|scope| {
            let handles: Vec<_> = chunk
                .iter()
                .map(|item| scope.spawn(|| work(item)))
                .collect();
            for handle in handles {
                match handle.join() {
                    Ok(answer) => answers.push(answer),
                    Err(panic) => std::panic::resume_unwind(panic),
                }
            }
        });
    }
    answers
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answers_follow_the_order_of_the_items_whatever_the_threads() {
        let items: Vec<u64> = (0..23).collect();
        let squares: Vec<u64> = items.iter().map(|x| x * x).collect();
        for threads in [0, 1, 4, 100] {
            assert_eq!(map_parallel(&items, threads, |x| x * x), squares);
        }
        assert!(map_parallel(&[] as &[u64], 4, |x| *x).is_empty());
    }
}
