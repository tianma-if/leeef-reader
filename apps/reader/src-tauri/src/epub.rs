use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Cursor, Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use roxmltree::Document;
use serde::Serialize;
use zip::ZipArchive;

use crate::cfi;

pub(crate) const MEDIA_TYPE: &str = "application/epub+zip";
const PACKAGE_MEDIA_TYPE: &str = "application/oebps-package+xml";
const NCX_MEDIA_TYPE: &str = "application/x-dtbncx+xml";
const DC_NS: &str = "http://purl.org/dc/elements/1.1/";
const MAX_XML_BYTES: u64 = 4 * 1024 * 1024;
const MAX_PREFETCH_CHAPTER_BYTES: u64 = 2 * 1024 * 1024;
const MAX_COVER_BYTES: u64 = 16 * 1024 * 1024;
const MAX_ENTRY_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Clone, Default)]
pub(crate) struct EpubCache {
    inner: Arc<Mutex<Option<CachedEpub>>>,
}

struct CachedEpub {
    book_id: String,
    archive: ZipArchive<BufReader<File>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct EpubBootstrap {
    pub sizes: HashMap<String, u64>,
    pub prefetched: HashMap<String, String>,
}

impl EpubCache {
    pub(crate) fn open(
        &self,
        book_id: &str,
        path: &Path,
        locator: Option<&str>,
    ) -> Result<EpubBootstrap, String> {
        let file = File::open(path).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(BufReader::new(file)).map_err(|e| e.to_string())?;
        let sizes = read_central_directory_sizes(path, archive.central_directory_start())
            .filter(|map| map.len() == archive.len())
            .unwrap_or_else(|| {
                let mut fallback = HashMap::with_capacity(archive.len());
                for index in 0..archive.len() {
                    if let Ok(entry) = archive.by_index_raw(index) {
                        fallback.insert(entry.name().to_owned(), entry.size());
                    }
                }
                fallback
            });

        let mut prefetched = HashMap::new();
        for optional in [
            "META-INF/container.xml",
            "META-INF/encryption.xml",
            "META-INF/com.apple.ibooks.display-options.xml",
            "META-INF/com.kobobooks.display-options.xml",
        ] {
            prefetch_xml(&mut archive, &sizes, &mut prefetched, optional, MAX_XML_BYTES);
        }

        if let Some(container_xml) = prefetched.get("META-INF/container.xml").cloned() {
            if let Some(opf_path) = parse_opf_path(&container_xml) {
                prefetch_xml(&mut archive, &sizes, &mut prefetched, &opf_path, MAX_XML_BYTES);
                if let Some(opf_xml) = prefetched.get(&opf_path).cloned() {
                    for extra in bootstrap_opf_paths(&opf_path, &opf_xml, locator) {
                        let limit = if extra.is_chapter {
                            MAX_PREFETCH_CHAPTER_BYTES
                        } else {
                            MAX_XML_BYTES
                        };
                        prefetch_xml(&mut archive, &sizes, &mut prefetched, &extra.path, limit);
                    }
                }
            }
        }

        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        *guard = Some(CachedEpub {
            book_id: book_id.to_owned(),
            archive,
        });
        Ok(EpubBootstrap { sizes, prefetched })
    }

    pub(crate) fn read_entry(
        &self,
        book_id: &str,
        path_lookup: impl FnOnce() -> Result<PathBuf, String>,
        name: &str,
    ) -> Result<Vec<u8>, String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        let needs_open = guard
            .as_ref()
            .is_none_or(|cached| cached.book_id != book_id);
        if needs_open {
            let path = path_lookup()?;
            let file = File::open(&path).map_err(|e| e.to_string())?;
            let archive = ZipArchive::new(BufReader::new(file)).map_err(|e| e.to_string())?;
            *guard = Some(CachedEpub {
                book_id: book_id.to_owned(),
                archive,
            });
        }
        let cached = guard
            .as_mut()
            .ok_or_else(|| "EPUB 缓存不可用".to_string())?;
        read_entry(&mut cached.archive, name, MAX_ENTRY_BYTES)
            .ok_or_else(|| format!("EPUB 条目不存在或过大: {name}"))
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

struct PrefetchTarget {
    path: String,
    is_chapter: bool,
}

fn read_central_directory_sizes(path: &Path, cd_start: u64) -> Option<HashMap<String, u64>> {
    let mut file = File::open(path).ok()?;
    file.seek(std::io::SeekFrom::Start(cd_start)).ok()?;
    let mut buf = Vec::new();
    file.take(16 * 1024 * 1024).read_to_end(&mut buf).ok()?;
    let mut sizes = HashMap::new();
    let mut pos = 0usize;
    while pos + 46 <= buf.len() {
        if &buf[pos..pos + 4] != b"PK\x01\x02" {
            break;
        }
        let uncompressed = u32::from_le_bytes([buf[pos + 24], buf[pos + 25], buf[pos + 26], buf[pos + 27]]);
        if uncompressed == u32::MAX {
            return None;
        }
        let name_len = u16::from_le_bytes([buf[pos + 28], buf[pos + 29]]) as usize;
        let extra_len = u16::from_le_bytes([buf[pos + 30], buf[pos + 31]]) as usize;
        let comment_len = u16::from_le_bytes([buf[pos + 32], buf[pos + 33]]) as usize;
        let name_end = pos + 46 + name_len;
        let next = name_end + extra_len + comment_len;
        if next > buf.len() {
            return None;
        }
        let name = String::from_utf8(buf[pos + 46..name_end].to_vec()).ok()?;
        sizes.insert(name, u64::from(uncompressed));
        pos = next;
    }
    Some(sizes)
}

fn prefetch_xml(
    archive: &mut ZipArchive<impl Read + Seek>,
    sizes: &HashMap<String, u64>,
    prefetched: &mut HashMap<String, String>,
    path: &str,
    limit: u64,
) {
    if !sizes.contains_key(path) || prefetched.contains_key(path) {
        return;
    }
    if let Some(bytes) = read_entry(archive, path, limit) {
        if let Ok(text) = String::from_utf8(bytes) {
            prefetched.insert(path.to_owned(), text);
        }
    }
}

fn parse_opf_path(container_xml: &str) -> Option<String> {
    let container = Document::parse(container_xml).ok()?;
    let rootfiles = || {
        container
            .descendants()
            .filter(|node| node.has_tag_name("rootfile"))
    };
    rootfiles()
        .find(|node| node.attribute("media-type") == Some(PACKAGE_MEDIA_TYPE))
        .or_else(|| rootfiles().next())?
        .attribute("full-path")
        .map(str::to_owned)
}

fn bootstrap_opf_paths(
    opf_path: &str,
    opf_xml: &str,
    locator: Option<&str>,
) -> Vec<PrefetchTarget> {
    let Ok(opf) = Document::parse(opf_xml) else {
        return Vec::new();
    };
    let package = opf.root_element();
    let Some(manifest) = package
        .children()
        .find(|node| node.has_tag_name("manifest"))
    else {
        return Vec::new();
    };
    let mut by_id: HashMap<&str, &str> = HashMap::new();
    let mut nav_href: Option<&str> = None;
    let mut fallback_ncx_href: Option<&str> = None;
    for item in manifest.children().filter(|node| node.has_tag_name("item")) {
        let Some(href) = item.attribute("href") else {
            continue;
        };
        if let Some(id) = item.attribute("id") {
            by_id.insert(id, href);
        }
        if nav_href.is_none()
            && item.attribute("properties").is_some_and(|props| {
                props.split_ascii_whitespace().any(|prop| prop == "nav")
            })
        {
            nav_href = Some(href);
        }
        if fallback_ncx_href.is_none() && item.attribute("media-type") == Some(NCX_MEDIA_TYPE) {
            fallback_ncx_href = Some(href);
        }
    }

    let mut targets = Vec::new();
    if let Some(path) = nav_href.and_then(|href| resolve_href(opf_path, href)) {
        targets.push(PrefetchTarget {
            path,
            is_chapter: false,
        });
    }

    let spine = package.children().find(|node| node.has_tag_name("spine"));
    let ncx_href = spine
        .and_then(|node| node.attribute("toc"))
        .and_then(|id| by_id.get(id).copied())
        .or(fallback_ncx_href);
    if let Some(path) = ncx_href.and_then(|href| resolve_href(opf_path, href)) {
        targets.push(PrefetchTarget {
            path,
            is_chapter: false,
        });
    }

    if let Some(spine) = spine {
        let itemrefs: Vec<_> = spine
            .children()
            .filter(|node| node.has_tag_name("itemref"))
            .collect();
        let target_itemref = locator
            .and_then(spine_index_from_locator)
            .and_then(|index| itemrefs.get(index).copied())
            .or_else(|| {
                itemrefs
                    .iter()
                    .copied()
                    .find(|node| node.attribute("linear") != Some("no"))
            });
        if let Some(path) = target_itemref
            .and_then(|node| node.attribute("idref"))
            .and_then(|idref| by_id.get(idref).copied())
            .and_then(|href| resolve_href(opf_path, href))
        {
            targets.push(PrefetchTarget {
                path,
                is_chapter: true,
            });
        }
    }

    targets
}

fn spine_index_from_locator(locator: &str) -> Option<usize> {
    let pos = cfi::position(locator)?;
    let steps = pos.start.first()?;
    let (step, _) = *steps.get(1)?;
    if step >= 2 && step % 2 == 0 {
        Some((step / 2 - 1) as usize)
    } else {
        None
    }
}

pub(crate) struct Package<R> {
    archive: ZipArchive<R>,
    title: Option<String>,
    author: Option<String>,
    cover_path: Option<String>,
}

impl<'a> Package<Cursor<&'a [u8]>> {
    pub(crate) fn open(bytes: &'a [u8], media_type: &str) -> Option<Self> {
        if media_type != MEDIA_TYPE {
            return None;
        }
        let archive = ZipArchive::new(Cursor::new(bytes)).ok()?;
        Self::from_archive(archive)
    }
}

impl Package<BufReader<File>> {
    pub(crate) fn open_file(path: &Path, media_type: &str) -> Option<Self> {
        if media_type != MEDIA_TYPE {
            return None;
        }
        let file = File::open(path).ok()?;
        let archive = ZipArchive::new(BufReader::new(file)).ok()?;
        Self::from_archive(archive)
    }
}

impl<R: Read + Seek> Package<R> {
    fn from_archive(mut archive: ZipArchive<R>) -> Option<Self> {
        let container = read_xml(&mut archive, "META-INF/container.xml")?;
        let container = Document::parse(&container).ok()?;
        let rootfiles = || {
            container
                .descendants()
                .filter(|node| node.has_tag_name("rootfile"))
        };
        let opf_path = rootfiles()
            .find(|node| node.attribute("media-type") == Some(PACKAGE_MEDIA_TYPE))
            .or_else(|| rootfiles().next())?
            .attribute("full-path")?;
        let opf = read_xml(&mut archive, opf_path)?;
        let opf = Document::parse(&opf).ok()?;
        let package = opf.root_element();
        let metadata = package
            .children()
            .find(|node| node.has_tag_name("metadata"));
        let dc_text = |name| {
            metadata?
                .children()
                .filter(|node| node.has_tag_name((DC_NS, name)))
                .filter_map(|node| node.text().map(str::trim))
                .find(|text| !text.is_empty())
                .map(str::to_owned)
        };
        let legacy_cover_id = metadata
            .and_then(|node| {
                node.children().find(|child| {
                    child.has_tag_name("meta") && child.attribute("name") == Some("cover")
                })
            })
            .and_then(|node| node.attribute("content"));
        let cover_path = package
            .children()
            .find(|node| node.has_tag_name("manifest"))
            .and_then(|manifest| {
                let items = || manifest.children().filter(|node| node.has_tag_name("item"));
                items()
                    .find(|node| {
                        node.attribute("properties").is_some_and(|properties| {
                            properties
                                .split_ascii_whitespace()
                                .any(|p| p == "cover-image")
                        })
                    })
                    .or_else(|| {
                        let id = legacy_cover_id.unwrap_or("cover");
                        items().find(|node| node.attribute("id") == Some(id))
                    })?
                    .attribute("href")
            })
            .and_then(|href| resolve_href(opf_path, href));
        Some(Self {
            archive,
            title: dc_text("title"),
            author: dc_text("creator"),
            cover_path,
        })
    }

    pub(crate) fn cover(&mut self) -> Option<Vec<u8>> {
        let bytes = read_entry(
            &mut self.archive,
            self.cover_path.as_deref()?,
            MAX_COVER_BYTES,
        )?;
        (!bytes.is_empty()).then_some(bytes)
    }
}

pub(crate) fn import_metadata<R>(
    package: Option<&Package<R>>,
    name: &str,
    title: Option<String>,
    author: Option<String>,
) -> (String, Option<String>) {
    let title = title
        .as_deref()
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .map(str::to_owned)
        .or_else(|| package?.title.clone())
        .unwrap_or_else(|| {
            Path::new(name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(name)
                .into()
        });
    let author = author
        .filter(|author| !author.trim().is_empty())
        .or_else(|| package?.author.clone());
    (title, author)
}

pub(crate) fn read_xml(archive: &mut ZipArchive<impl Read + Seek>, path: &str) -> Option<String> {
    String::from_utf8(read_entry(archive, path, MAX_XML_BYTES)?).ok()
}

fn read_entry(
    archive: &mut ZipArchive<impl Read + Seek>,
    path: &str,
    limit: u64,
) -> Option<Vec<u8>> {
    let file = archive.by_name(path).ok()?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= limit).then_some(bytes)
}

pub(crate) fn resolve_href(opf_path: &str, href: &str) -> Option<String> {
    let mut base = tauri::Url::parse("https://book.invalid/").ok()?;
    base.set_path(&format!("/{opf_path}"));
    let url = base.join(href).ok()?;
    if url.origin() != base.origin() {
        return None;
    }
    urlencoding::decode(url.path().strip_prefix('/')?)
        .ok()
        .map(|path| path.into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn sample_epub() -> NamedTempFile {
        let mut file = NamedTempFile::new().unwrap();
        {
            let mut zip = ZipWriter::new(&mut file);
            let opts = SimpleFileOptions::default();
            zip.start_file("META-INF/container.xml", opts).unwrap();
            zip.write_all(
                br#"<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>"#,
            )
            .unwrap();
            zip.start_file("OEBPS/content.opf", opts).unwrap();
            zip.write_all(
                br#"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="c1" href="text/c1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/c2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>"#,
            )
            .unwrap();
            zip.start_file("OEBPS/toc.ncx", opts).unwrap();
            zip.write_all(br#"<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap/></ncx>"#)
                .unwrap();
            zip.start_file("OEBPS/text/c1.xhtml", opts).unwrap();
            zip.write_all(b"<html><body>Chapter 1</body></html>")
                .unwrap();
            zip.start_file("OEBPS/text/c2.xhtml", opts).unwrap();
            zip.write_all(b"<html><body>Chapter 2</body></html>")
                .unwrap();
            zip.finish().unwrap();
        }
        file
    }

    #[test]
    fn open_prefetches_metadata_and_locator_chapter_and_caches_reads() {
        let file = sample_epub();
        let cache = EpubCache::default();
        let boot = cache
            .open("book-1", file.path(), Some("epubcfi(/6/4!/4/2/1:0)"))
            .unwrap();
        assert_eq!(boot.sizes.len(), 5);
        assert!(boot.prefetched.contains_key("META-INF/container.xml"));
        assert!(boot.prefetched.contains_key("OEBPS/content.opf"));
        assert!(boot.prefetched.contains_key("OEBPS/toc.ncx"));
        assert_eq!(
            boot.prefetched.get("OEBPS/text/c2.xhtml").map(String::as_str),
            Some("<html><body>Chapter 2</body></html>")
        );
        assert!(!boot.prefetched.contains_key("OEBPS/text/c1.xhtml"));

        let c1 = cache
            .read_entry(
                "book-1",
                || panic!("should serve from cached archive"),
                "OEBPS/text/c1.xhtml",
            )
            .unwrap();
        assert_eq!(c1, b"<html><body>Chapter 1</body></html>");

        cache.close("book-1");
        let c1_reopened = cache
            .read_entry("book-1", || Ok(file.path().to_path_buf()), "OEBPS/text/c1.xhtml")
            .unwrap();
        assert_eq!(c1_reopened, b"<html><body>Chapter 1</body></html>");
    }

    #[test]
    fn package_open_file_reads_epub_metadata_from_disk() {
        let mut file = NamedTempFile::new().unwrap();
        {
            let mut zip = ZipWriter::new(&mut file);
            let opts = SimpleFileOptions::default();
            zip.start_file("META-INF/container.xml", opts).unwrap();
            zip.write_all(
                br#"<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>"#,
            )
            .unwrap();
            zip.start_file("OEBPS/content.opf", opts).unwrap();
            zip.write_all(
                br#"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Disk Book</dc:title>
    <dc:creator>Ada</dc:creator>
  </metadata>
  <manifest/>
  <spine/>
</package>"#,
            )
            .unwrap();
            zip.finish().unwrap();
        }
        let pkg = Package::open_file(file.path(), MEDIA_TYPE).expect("open epub from path");
        let (title, author) = import_metadata(Some(&pkg), "fallback.epub", None, None);
        assert_eq!(title, "Disk Book");
        assert_eq!(author.as_deref(), Some("Ada"));
    }
}
