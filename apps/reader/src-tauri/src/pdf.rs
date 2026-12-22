use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;

pub(crate) const MAX_PDF_RANGE_BYTES: usize = 4 * 1024 * 1024;

#[derive(Clone, Default)]
pub(crate) struct PdfCache {
    inner: Arc<Mutex<Option<CachedPdf>>>,
}

struct CachedPdf {
    book_id: String,
    file: File,
    size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PdfBootstrap {
    pub size: u64,
}

impl PdfCache {
    pub(crate) fn open(&self, book_id: &str, path: &Path) -> Result<PdfBootstrap, String> {
        let file = File::open(path).map_err(|e| e.to_string())?;
        let size = file.metadata().map_err(|e| e.to_string())?.len();
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        *guard = Some(CachedPdf {
            book_id: book_id.to_owned(),
            file,
            size,
        });
        Ok(PdfBootstrap { size })
    }

    pub(crate) fn read_range(
        &self,
        book_id: &str,
        path_lookup: impl FnOnce() -> Result<PathBuf, String>,
        begin: u64,
        end: u64,
    ) -> Result<Vec<u8>, String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        let needs_open = guard
            .as_ref()
            .is_none_or(|cached| cached.book_id != book_id);
        if needs_open {
            let path = path_lookup()?;
            let file = File::open(&path).map_err(|e| e.to_string())?;
            let size = file.metadata().map_err(|e| e.to_string())?.len();
            *guard = Some(CachedPdf {
                book_id: book_id.to_owned(),
                file,
                size,
            });
        }
        let cached = guard
            .as_mut()
            .ok_or_else(|| "PDF 缓存不可用".to_string())?;
        let start = begin.min(cached.size);
        let stop = end.min(cached.size);
        if stop <= start {
            return Ok(Vec::new());
        }
        let target_len = ((stop - start) as usize).min(MAX_PDF_RANGE_BYTES);
        cached
            .file
            .seek(SeekFrom::Start(start))
            .map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; target_len];
        let mut filled = 0usize;
        while filled < target_len {
            let read = cached
                .file
                .read(&mut buf[filled..])
                .map_err(|e| e.to_string())?;
            if read == 0 {
                break;
            }
            filled += read;
        }
        buf.truncate(filled);
        Ok(buf)
    }

    pub(crate) fn close(&self, book_id: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            if guard
                .as_ref()
                .is_some_and(|cached| cached.book_id == book_id)
            {
                *guard = None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn open_read_range_and_close_serve_exact_slices() {
        let mut file = NamedTempFile::new().unwrap();
        let payload: Vec<u8> = (0..1024).map(|i| (i % 251) as u8).collect();
        file.write_all(&payload).unwrap();
        file.flush().unwrap();

        let cache = PdfCache::default();
        let boot = cache.open("pdf-1", file.path()).unwrap();
        assert_eq!(boot.size, 1024);

        let head = cache
            .read_range("pdf-1", || unreachable!("cache hit"), 0, 16)
            .unwrap();
        assert_eq!(head, &payload[0..16]);

        let mid = cache
            .read_range("pdf-1", || unreachable!("cache hit"), 200, 320)
            .unwrap();
        assert_eq!(mid, &payload[200..320]);

        let clamped = cache
            .read_range("pdf-1", || unreachable!("cache hit"), 1000, 2048)
            .unwrap();
        assert_eq!(clamped, &payload[1000..1024]);

        let empty = cache
            .read_range("pdf-1", || unreachable!("cache hit"), 500, 500)
            .unwrap();
        assert!(empty.is_empty());

        let past_eof = cache
            .read_range("pdf-1", || unreachable!("cache hit"), 2000, 3000)
            .unwrap();
        assert!(past_eof.is_empty());

        cache.close("pdf-1");
        let reopened = cache
            .read_range("pdf-1", || Ok(file.path().to_path_buf()), 32, 64)
            .unwrap();
        assert_eq!(reopened, &payload[32..64]);
    }
}
