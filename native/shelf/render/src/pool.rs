//! A fixed set of render threads that all run the same closure once per frame.
//! Threads are unnamed on purpose: naming one hangs on the console.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::{Builder, JoinHandle};

type Job = &'static (dyn Fn() + Sync);

#[derive(Default)]
struct State {
    job: Option<Job>,
    round: u64,
    running: usize,
    stop: bool,
}

#[derive(Default)]
struct Shared {
    state: Mutex<State>,
    start: Condvar,
    done: Condvar,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }
}

pub struct Pool {
    shared: Arc<Shared>,
    threads: Vec<JoinHandle<()>>,
}

impl Pool {
    /// `threads` includes the calling thread.
    pub fn new(threads: usize) -> Pool {
        let shared = Arc::new(Shared::default());
        let threads = (1..threads.max(1))
            .filter_map(|_| {
                let shared = shared.clone();
                Builder::new()
                    .stack_size(1 << 20)
                    .spawn(move || worker(&shared))
                    .ok()
            })
            .collect();
        Pool { shared, threads }
    }

    /// Runs `job` on every thread, including this one, and waits for all of them.
    pub fn run(&self, job: &(dyn Fn() + Sync)) {
        // SAFETY: the borrow is only used by workers between here and the wait
        // below, which returns after every worker has finished with it (`Finish`
        // waits even when `job` panics on this thread).
        let job: Job = unsafe { std::mem::transmute::<&(dyn Fn() + Sync), Job>(job) };
        {
            let mut s = self.shared.lock();
            s.job = Some(job);
            s.round += 1;
            s.running = self.threads.len();
        }
        self.shared.start.notify_all();
        let _finish = Finish(&self.shared);
        job();
    }
}

struct Finish<'a>(&'a Shared);

impl Drop for Finish<'_> {
    fn drop(&mut self) {
        let mut s = self.0.lock();
        while s.running > 0 {
            s = self.0.done.wait(s).unwrap_or_else(|e| e.into_inner());
        }
        s.job = None;
    }
}

fn worker(shared: &Shared) {
    let mut seen = 0;
    loop {
        let job = {
            let mut s = shared.lock();
            while !s.stop && s.round == seen {
                s = shared.start.wait(s).unwrap_or_else(|e| e.into_inner());
            }
            if s.stop {
                return;
            }
            seen = s.round;
            s.job
        };
        if let Some(job) = job {
            let _ = catch_unwind(AssertUnwindSafe(job));
        }
        let mut s = shared.lock();
        s.running -= 1;
        if s.running == 0 {
            shared.done.notify_all();
        }
    }
}

impl Drop for Pool {
    fn drop(&mut self) {
        self.shared.lock().stop = true;
        self.shared.start.notify_all();
        for t in self.threads.drain(..) {
            let _ = t.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn every_thread_runs_every_round() {
        let pool = Pool::new(4);
        for _ in 0..200 {
            let n = AtomicUsize::new(0);
            pool.run(&|| {
                n.fetch_add(1, Ordering::Relaxed);
            });
            assert_eq!(n.load(Ordering::Relaxed), 4);
        }
    }
}
