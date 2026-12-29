//! The app's memory. All that a PS5 app gets from `malloc` comes from one heap of the system,
//! which is small: on firmware 13.60 it was used up before the app's scripts were read, and
//! others have seen a second block of 9 MB refused. So the app has a heap of its own, in pages
//! straight from the kernel, as in ORION, and large blocks are pages of their own. Only if the
//! kernel gives no pages at all is the system's heap used.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::UnsafeCell;
use std::hint::spin_loop;
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst};
use std::thread::{sleep, yield_now};
use std::time::Duration;

use dlmalloc::{Allocator, Dlmalloc};

#[global_allocator]
static MEMORY: Memory = Memory::new();

/// Blocks from this size on have pages of their own.
const LARGE: usize = 256 << 10;
/// The console's pages. Those of a desktop are as large or smaller.
const PAGE: usize = 16 << 10;
/// Every page of any of them begins at a multiple of this.
const ALIGN: usize = 4 << 10;
/// Pages that were given back are kept for the next block of the same size, up to this one:
/// the shelf makes a new picture of the whole screen for each frame.
const KEPT: usize = 9 << 20;
/// How often the kernel is asked for a large block, a moment apart: what another thread is
/// giving back just now may be all that is missing.
const TRIES: usize = 20;
/// How much more the app's heap asks for at a time.
const MORE: usize = 1 << 20;

/// Where the heap has its pages from.
struct Pages;

// SAFETY: what it gives are pages that nobody else has, all zero, and it takes back no others.
unsafe impl Allocator for Pages {
    fn alloc(&self, size: usize) -> (*mut u8, usize, u32) {
        (map(whole(size)), whole(size), 0)
    }

    fn remap(&self, _: *mut u8, _: usize, _: usize, _: bool) -> *mut u8 {
        null_mut()
    }

    fn free_part(&self, _: *mut u8, _: usize, _: usize) -> bool {
        false
    }

    fn free(&self, at: *mut u8, size: usize) -> bool {
        give_back(at, size);
        true
    }

    fn can_release_part(&self, _: u32) -> bool {
        false
    }

    fn allocates_zeros(&self) -> bool {
        true
    }

    fn page_size(&self) -> usize {
        PAGE
    }
}

/// The app's own heap, for one thread at a time.
struct Heap {
    busy: AtomicBool,
    inner: UnsafeCell<Dlmalloc<Pages>>,
}

// SAFETY: `with` lets one thread in at a time.
unsafe impl Sync for Heap {}

impl Heap {
    const fn new() -> Heap {
        let mut inner = Dlmalloc::new_with_allocator(Pages);
        assert!(inner.set_granularity(MORE));
        Heap {
            busy: AtomicBool::new(false),
            inner: UnsafeCell::new(inner),
        }
    }

    /// `f` must not ask for memory.
    fn with<T>(&self, f: impl FnOnce(&mut Dlmalloc<Pages>) -> T) -> T {
        let mut waits = 0;
        while self.busy.swap(true, SeqCst) {
            waits += 1;
            match waits {
                ..64 => spin_loop(),
                ..256 => yield_now(),
                // A thread that goes before the one inside would keep it from ever leaving.
                _ => sleep(Duration::from_micros(50)),
            }
        }
        // SAFETY: whoever sets `busy` is alone here until it is unset.
        let out = f(unsafe { &mut *self.inner.get() });
        self.busy.store(false, SeqCst);
        out
    }
}

/// Fresh pages, all zero.
fn map(size: usize) -> *mut u8 {
    if size == 0 {
        return null_mut();
    }
    // SAFETY: asks for new pages, wherever there is room.
    let at = unsafe {
        libc::mmap(
            null_mut(),
            size,
            libc::PROT_READ | libc::PROT_WRITE,
            libc::MAP_PRIVATE | libc::MAP_ANON,
            -1,
            0,
        )
    };
    if at == libc::MAP_FAILED {
        return null_mut();
    }
    at.cast()
}

pub struct Memory {
    /// Pages to use again: where they begin, plus how many they are.
    kept: [AtomicUsize; 2],
    next: AtomicUsize,
    /// The kernel has given pages before, so it is worth asking again.
    gives: AtomicBool,
    heap: Heap,
    /// Whose heap it is, from the first block on: 1 is the app's own, 2 the system's.
    whose: AtomicUsize,
    /// Large blocks that came from the heap, and how many there are.
    heaped: [AtomicUsize; 1024],
    heaped_count: AtomicUsize,
    /// Only for tests: the kernel gives no pages.
    dry: AtomicBool,
}

fn is_large(layout: &Layout) -> bool {
    layout.size() >= LARGE && layout.align() <= ALIGN
}

/// Whole pages, or 0 for more than there can be.
fn whole(size: usize) -> usize {
    size.checked_next_multiple_of(PAGE).unwrap_or(0)
}

impl Memory {
    pub const fn new() -> Memory {
        Memory {
            kept: [const { AtomicUsize::new(0) }; 2],
            next: AtomicUsize::new(0),
            gives: AtomicBool::new(false),
            heap: Heap::new(),
            whose: AtomicUsize::new(0),
            heaped: [const { AtomicUsize::new(0) }; 1024],
            heaped_count: AtomicUsize::new(0),
            dry: AtomicBool::new(false),
        }
    }

    /// Fresh pages, all zero.
    fn map(&self, size: usize) -> *mut u8 {
        if self.dry.load(SeqCst) {
            return null_mut();
        }
        let at = map(size);
        if !at.is_null() {
            self.gives.store(true, SeqCst);
        }
        at
    }

    /// Whether the heap is the app's own. The first block settles it for all of them.
    fn own(&self) -> bool {
        match self.whose.load(SeqCst) {
            0 => {
                let page = self.map(PAGE);
                if !page.is_null() {
                    give_back(page, PAGE);
                }
                let whose = if page.is_null() { 2 } else { 1 };
                match self.whose.compare_exchange(0, whose, SeqCst, SeqCst) {
                    Ok(_) => whose == 1,
                    Err(first) => first == 1,
                }
            }
            whose => whose == 1,
        }
    }

    /// Pages that were used before, with whatever is in them.
    fn reuse(&self, size: usize) -> *mut u8 {
        for slot in &self.kept {
            let at = slot.load(SeqCst);
            // Whoever swaps it out has it. It cannot have changed hands unseen: what is in the
            // slot says all there is to know about the pages.
            if at != 0
                && at % ALIGN * PAGE == size
                && slot.compare_exchange(at, 0, SeqCst, SeqCst).is_ok()
            {
                return (at - at % ALIGN) as *mut u8;
            }
        }
        null_mut()
    }

    /// Gives pages back to the kernel, except for the last few.
    fn unmap(&self, at: *mut u8, size: usize) {
        if size > KEPT {
            return give_back(at, size);
        }
        let slot = self.next.fetch_add(1, SeqCst) % self.kept.len();
        self.drop_kept(self.kept[slot].swap(at as usize + size / PAGE, SeqCst));
    }

    fn drop_kept(&self, at: usize) {
        if at != 0 {
            give_back((at - at % ALIGN) as *mut u8, at % ALIGN * PAGE);
        }
    }

    /// Whether there was anything to give back.
    fn drop_all_kept(&self) -> bool {
        let mut any = false;
        for slot in &self.kept {
            let at = slot.swap(0, SeqCst);
            any |= at != 0;
            self.drop_kept(at);
        }
        any
    }

    fn large(&self, layout: Layout, zeroed: bool) -> *mut u8 {
        let size = whole(layout.size());
        let used = if zeroed || size > KEPT {
            null_mut()
        } else {
            self.reuse(size)
        };
        if !used.is_null() {
            return used;
        }
        for again in 0..TRIES {
            if again > 1 {
                sleep(Duration::from_millis(1));
            }
            let at = self.map(size);
            if !at.is_null() {
                return at;
            }
            if size == 0 || !self.gives.load(SeqCst) {
                break;
            }
            self.drop_all_kept();
        }
        self.large_from_heap(layout, zeroed)
    }

    /// A block of the heap.
    fn get(&self, layout: Layout, zeroed: bool) -> *mut u8 {
        let (size, align) = (layout.size(), layout.align());
        // SAFETY: the layout is the caller's, and not empty.
        unsafe {
            match (self.own(), zeroed) {
                (true, true) => self.heap.with(|h| h.calloc(size, align)),
                (true, false) => self.heap.with(|h| h.malloc(size, align)),
                (false, true) => System.alloc_zeroed(layout),
                (false, false) => System.alloc(layout),
            }
        }
    }

    /// Gives a block back to the heap.
    ///
    /// # Safety
    /// It came from `get` or `resize`, with this layout.
    unsafe fn put(&self, at: *mut u8, layout: Layout) {
        // SAFETY: as above.
        unsafe {
            if self.own() {
                self.heap
                    .with(|h| h.free(at, layout.size(), layout.align()));
            } else {
                System.dealloc(at, layout);
            }
        }
    }

    /// Makes a block of the heap longer or shorter. When that is refused it is left as it is.
    ///
    /// # Safety
    /// As for `put`, and the new size is not 0.
    unsafe fn resize(&self, at: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        // SAFETY: as above.
        unsafe {
            if self.own() {
                self.heap
                    .with(|h| h.realloc(at, layout.size(), layout.align(), size))
            } else {
                System.realloc(at, layout, size)
            }
        }
    }

    /// A block that is not large. What is kept may be just what the heap is missing.
    fn small(&self, get: impl Fn() -> *mut u8) -> *mut u8 {
        let at = get();
        if at.is_null() && self.drop_all_kept() {
            get()
        } else {
            at
        }
    }

    /// A large block from the heap, which has to be known when it is given back.
    fn large_from_heap(&self, layout: Layout, zeroed: bool) -> *mut u8 {
        let at = self.get(layout, zeroed);
        if at.is_null() {
            return at;
        }
        self.heaped_count.fetch_add(1, SeqCst);
        for slot in &self.heaped {
            if slot
                .compare_exchange(0, at as usize, SeqCst, SeqCst)
                .is_ok()
            {
                return at;
            }
        }
        self.heaped_count.fetch_sub(1, SeqCst);
        // SAFETY: it was made with this layout just now.
        unsafe { self.put(at, layout) };
        null_mut()
    }

    /// Where it says that this large block came from the heap, if it did.
    fn heaped(&self, at: *mut u8) -> Option<&AtomicUsize> {
        if self.heaped_count.load(SeqCst) == 0 {
            return None;
        }
        self.heaped
            .iter()
            .find(|slot| slot.load(SeqCst) == at as usize)
    }
}

fn give_back(at: *mut u8, size: usize) {
    // SAFETY: these pages came from `map`, and nobody has them any more.
    unsafe { libc::munmap(at.cast(), size) };
}

/// Rust ends the app when there is no memory left. Nothing else would say why it closed.
#[cfg(target_vendor = "sie")]
pub fn tell_when_out() {
    std::alloc::set_alloc_error_hook(|_| {
        pk_platform::ps5::notify(
            "Kura Launcher ran out of memory. Hold L2 while it opens to start without 3D cases.",
        );
    });
}

// SAFETY: a block is either from the heap, and goes back there with the same layout, or it is
// whole pages of its own. Which of them is told by its layout and `heaped`.
unsafe impl GlobalAlloc for Memory {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if is_large(&layout) {
            return self.large(layout, false);
        }
        self.small(|| self.get(layout, false))
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if is_large(&layout) {
            return self.large(layout, true);
        }
        self.small(|| self.get(layout, true))
    }

    unsafe fn dealloc(&self, at: *mut u8, layout: Layout) {
        if is_large(&layout) {
            match self.heaped(at) {
                None => return self.unmap(at, whole(layout.size())),
                Some(slot) => slot.store(0, SeqCst),
            }
            self.heaped_count.fetch_sub(1, SeqCst);
        }
        // SAFETY: it came from there, with this layout.
        unsafe { self.put(at, layout) };
    }

    unsafe fn realloc(&self, at: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        // SAFETY: the caller makes sure that this is a layout.
        let new = unsafe { Layout::from_size_align_unchecked(size, layout.align()) };
        match (is_large(&layout), is_large(&new)) {
            // SAFETY: it came from there, with this layout, and is left as it is when refused.
            (false, false) => self.small(|| unsafe { self.resize(at, layout, size) }),
            (true, true) if whole(layout.size()) == whole(size) && self.heaped(at).is_none() => at,
            _ => {
                // SAFETY: both blocks are at least as long as what is copied, and not the same.
                unsafe {
                    let to = self.alloc(new);
                    if !to.is_null() {
                        at.copy_to_nonoverlapping(to, layout.size().min(size));
                        self.dealloc(at, layout);
                    }
                    to
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread::scope;

    fn layout(size: usize) -> Layout {
        Layout::from_size_align(size, 8).unwrap()
    }

    fn fill(at: *mut u8, len: usize, with: u8) {
        assert!(!at.is_null());
        // SAFETY: the tests only pass blocks of theirs that are as long.
        unsafe { at.write_bytes(with, len) };
    }

    fn holds(at: *mut u8, len: usize, what: u8) -> bool {
        // SAFETY: as above, and all of it was written.
        unsafe { std::slice::from_raw_parts(at, len) }
            .iter()
            .all(|b| *b == what)
    }

    #[test]
    fn pages_are_used_again_and_clean_when_they_have_to_be() {
        let m = Memory::new();
        let screen = layout(1920 * 1080 * 4);
        // SAFETY: each block is given back once, with its layout.
        unsafe {
            let first = m.alloc(screen);
            fill(first, screen.size(), 7);
            m.dealloc(first, screen);
            let clean = m.alloc_zeroed(screen);
            assert!(clean != first && holds(clean, screen.size(), 0));
            assert_eq!(m.alloc(screen), first);
            // Another size has pages of its own.
            m.dealloc(first, screen);
            let other = m.alloc(layout(LARGE));
            assert!(!other.is_null() && other != first);
            m.dealloc(other, layout(LARGE));
            m.dealloc(clean, screen);
        }
        assert_eq!(m.heaped_count.load(SeqCst), 0);
    }

    #[test]
    fn a_block_keeps_what_is_in_it_when_it_grows_or_shrinks() {
        for dry in [false, true] {
            let m = Memory::new();
            m.dry.store(dry, SeqCst);
            let mut size = 1000;
            // SAFETY: each layout is that of the block at that time.
            unsafe {
                let mut at = m.alloc(layout(size));
                fill(at, 1000, 3);
                for next in [
                    LARGE - 1,
                    LARGE,
                    LARGE + 1,
                    LARGE + 9,
                    9 << 20,
                    40 << 20,
                    LARGE,
                    1000,
                ] {
                    let from = at;
                    at = m.realloc(at, layout(size), next);
                    if next == LARGE + 9 {
                        // Whole pages have room for these. A block of the heap has not.
                        assert_eq!(at == from, !dry);
                    }
                    assert!(holds(at, 1000, 3), "{size} to {next}");
                    // All of it is there to be used.
                    fill(at.add(1000), next - 1000, 9);
                    size = next;
                }
                m.dealloc(at, layout(size));
            }
            assert_eq!(m.heaped_count.load(SeqCst), 0);
            assert!(m.heaped.iter().all(|slot| slot.load(SeqCst) == 0));
        }
    }

    #[test]
    fn without_pages_they_come_from_the_heap_as_long_as_that_can_be_told() {
        let m = Memory::new();
        m.dry.store(true, SeqCst);
        let block = layout(LARGE);
        // SAFETY: each block is given back once, with its layout.
        unsafe {
            let blocks: Vec<*mut u8> = m.heaped.iter().map(|_| m.alloc(block)).collect();
            assert!(blocks.iter().all(|at| !at.is_null()));
            assert!(m.alloc(block).is_null());
            for at in blocks {
                m.dealloc(at, block);
            }
            let zeroed = m.alloc_zeroed(block);
            assert!(holds(zeroed, LARGE, 0));
            m.dealloc(zeroed, block);
        }
        assert_eq!(m.heaped_count.load(SeqCst), 0);
    }

    #[test]
    fn what_is_kept_is_given_back_when_memory_is_short() {
        let m = Memory::new();
        let screen = layout(1920 * 1080 * 4);
        let kept = || m.kept.iter().filter(|slot| slot.load(SeqCst) != 0).count();
        // SAFETY: each block is given back once, with its layout.
        unsafe {
            let two = [m.alloc(screen), m.alloc(screen)];
            two.into_iter().for_each(|at| m.dealloc(at, screen));
        }
        assert_eq!(kept(), 2);
        // The heap has one again once they are gone.
        let block = [0u8; 8];
        let got = m.small(|| {
            if kept() == 0 {
                block.as_ptr().cast_mut()
            } else {
                null_mut()
            }
        });
        assert!(!got.is_null() && kept() == 0);
    }

    #[test]
    fn a_large_block_is_asked_for_until_someone_has_given_one_back() {
        let m = Memory::new();
        // SAFETY: each block is given back once, with its layout.
        unsafe {
            m.dealloc(m.alloc(layout(LARGE)), layout(LARGE));
            m.dry.store(true, SeqCst);
            scope(|s| {
                s.spawn(|| {
                    sleep(Duration::from_millis(5));
                    m.dry.store(false, SeqCst);
                });
                let at = m.alloc(layout(LARGE + 1));
                assert!(!at.is_null() && m.heaped(at).is_none());
                m.dealloc(at, layout(LARGE + 1));
            });
        }
    }

    #[test]
    fn more_than_there_can_be_is_refused() {
        let mut all: Vec<u8> = Vec::new();
        assert!(all.try_reserve_exact(isize::MAX as usize).is_err());
    }

    #[test]
    fn small_blocks_are_in_pages_of_the_apps_own() {
        let m = Memory::new();
        let mut blocks: Vec<(*mut u8, Layout)> = Vec::new();
        // SAFETY: each block is given back once, with its layout.
        unsafe {
            for i in 1..=20_000usize {
                let block = Layout::from_size_align(i * 7 % 900 + 1, 1 << (i % 9)).unwrap();
                let at = if i % 3 == 0 {
                    let at = m.alloc_zeroed(block);
                    assert!(holds(at, block.size(), 0));
                    at
                } else {
                    m.alloc(block)
                };
                assert_eq!(at as usize % block.align(), 0);
                fill(at, block.size(), i as u8);
                blocks.push((at, block));
                // Holes, for later ones to fall into.
                if i % 4 == 0 {
                    let (at, block) = blocks.swap_remove(i * 31 % blocks.len());
                    fill(at, block.size(), 0xEE);
                    m.dealloc(at, block);
                }
            }
            assert_eq!(m.whose.load(SeqCst), 1);
            let mut spans: Vec<(usize, usize)> = blocks
                .iter()
                .map(|(at, block)| (*at as usize, *at as usize + block.size()))
                .collect();
            spans.sort();
            assert!(spans.windows(2).all(|two| two[0].1 <= two[1].0));
            blocks
                .drain(..)
                .for_each(|(at, block)| m.dealloc(at, block));
        }
    }

    #[test]
    fn whose_heap_it_is_does_not_change_later() {
        for dry in [false, true] {
            let m = Memory::new();
            m.dry.store(dry, SeqCst);
            // SAFETY: each block is given back once, with its layout.
            unsafe {
                let first = m.alloc(layout(100));
                fill(first, 100, 5);
                m.dry.store(!dry, SeqCst);
                let second = m.alloc(layout(100));
                fill(second, 100, 6);
                assert!(holds(first, 100, 5));
                assert_eq!(m.whose.load(SeqCst), if dry { 2 } else { 1 });
                m.dealloc(first, layout(100));
                m.dealloc(second, layout(100));
            }
        }
    }

    #[test]
    fn threads_share_the_heap() {
        let m = Memory::new();
        scope(|s| {
            for thread in 1..=8u8 {
                let m = &m;
                s.spawn(move || {
                    let mut mine: Vec<(*mut u8, usize)> = Vec::new();
                    // SAFETY: the blocks are this thread's alone.
                    unsafe {
                        for round in 0..20_000usize {
                            let size = (round * 37 + usize::from(thread)) % 5000 + 1;
                            let at = m.alloc(layout(size));
                            fill(at, size, thread);
                            mine.push((at, size));
                            if round % 5 == 0 {
                                let (at, size) = mine.swap_remove(round % mine.len());
                                let at = m.realloc(at, layout(size), size * 2);
                                assert!(holds(at, size, thread), "someone else wrote to it");
                                m.dealloc(at, layout(size * 2));
                            }
                            if mine.len() > 200 {
                                let (at, size) = mine.swap_remove(round % 200);
                                assert!(holds(at, size, thread), "someone else wrote to it");
                                m.dealloc(at, layout(size));
                            }
                        }
                        mine.drain(..)
                            .for_each(|(at, size)| m.dealloc(at, layout(size)));
                    }
                });
            }
        });
    }

    #[test]
    fn no_two_threads_get_the_same_pages() {
        let m = Memory::new();
        scope(|s| {
            for thread in 1..=8u8 {
                let m = &m;
                s.spawn(move || {
                    for round in 0..400usize {
                        // Now and then the kernel has none.
                        m.dry.store(thread == 1 && round % 7 == 0, SeqCst);
                        let size = LARGE + (round + usize::from(thread)) % 3 * PAGE;
                        // SAFETY: the block is this thread's alone.
                        unsafe {
                            let at = m.alloc(layout(size));
                            fill(at, size, thread);
                            assert!(holds(at, size, thread), "someone else wrote to it");
                            m.dealloc(at, layout(size));
                        }
                    }
                });
            }
        });
        assert_eq!(m.heaped_count.load(SeqCst), 0);
    }
}
