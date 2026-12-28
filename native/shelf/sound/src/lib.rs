//! Reads the console's own sound files, so that the app can play them on the console they
//! came with and nothing of Sony's has to be shipped. [`rco`] finds a sound of the interface
//! in the big resource file and [`hevag`] decodes it; [`at9`] decodes the music of a game.

#![forbid(unsafe_code)]

pub mod at9;
pub mod hevag;
pub mod rco;

/// Makes such files, for the tests of this crate and of whoever plays them.
#[cfg(any(test, feature = "testing"))]
pub mod testing;

/// Why a file or a sound could not be read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// There are fewer bytes than the file says it has.
    Truncated,
    /// Not the kind of file this reads, or a version of it nobody has described.
    Unknown,
    /// The file contradicts itself.
    Damaged,
    /// Larger than anything the console ships, so not worth the memory.
    TooLarge,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::Truncated => "the data ends too early",
            Error::Unknown => "not a format this can read",
            Error::Damaged => "the data is damaged",
            Error::TooLarge => "the data is too large",
        })
    }
}

impl std::error::Error for Error {}
