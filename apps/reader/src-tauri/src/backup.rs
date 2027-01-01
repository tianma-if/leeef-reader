use crate::{
    db::{self, AppState},
    library_sync::{self, Asset, Record},
};
use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File},
    io::{self, BufReader, BufWriter, Read, Write},
    path::{Path, PathBuf},
};

const AAD: &[u8] = b"leeef-library-backup-v1";
const MAGIC_V2: &[u8; 8] = b"LEEFBAK2";
const V2_HEADER_LEN: usize = 8 + 16 + 8 + 4;
const DEFAULT_V2_CHUNK_SIZE: usize = 1024 * 1024;
const MIN_V2_CHUNK_SIZE: usize = 1024;
const MAX_V2_CHUNK_SIZE: usize = 16 * 1024 * 1024;
const MAX_V2_MANIFEST_BYTES: usize = 64 * 1024 * 1024;
const STREAM_BUF_BYTES: usize = 64 * 1024;

const FRAME_END: u8 = 0x00;
const FRAME_MANIFEST: u8 = 0x01;
const FRAME_OBJECT: u8 = 0x02;

// Legacy v1 text-bridge backups remain bounded to prevent OOM when decoding v1 envelopes.
const MAX_CONTENT_BYTES: usize = 128 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
struct Backup {
    version: u8,
    records: Vec<Record>,
    assets: Vec<Asset>,
    objects: BTreeMap<String, String>,
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    format: String,
    version: u8,
    salt: String,
    nonce: String,
    ciphertext: String,
}

#[derive(Serialize, Deserialize)]
struct ManifestV2 {
    version: u8,
    records: Vec<Record>,
    assets: Vec<Asset>,
    objects: BTreeMap<String, u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub books: usize,
    pub excerpts: usize,
    pub bookmarks: usize,
    pub bytes: u64,
    pub matching_books: usize,
}

struct TempRestoreDir {
    path: PathBuf,
}

impl TempRestoreDir {
    fn create(root: &Path) -> Result<Self, String> {
        let path = root
            .join("tmp-backup-restore")
            .join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(&path).map_err(|e| e.to_string())?;
        Ok(Self { path })
    }
}

impl Drop for TempRestoreDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn derive(password: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    if password.chars().count() < 12 {
        return Err("备份密码至少需要 12 个字符".into());
    }
    let mut key = [0; 32];
    let params = Params::new(32 * 1024, 3, 1, Some(32)).map_err(|e| e.to_string())?;
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| e.to_string())?;
    Ok(key)
}

fn v2_chunk_nonce(nonce_prefix: &[u8; 8], chunk_index: u32) -> [u8; 12] {
    let mut nonce = [0u8; 12];
    nonce[..8].copy_from_slice(nonce_prefix);
    nonce[8..12].copy_from_slice(&chunk_index.to_le_bytes());
    nonce
}

fn v2_chunk_aad(header: &[u8; V2_HEADER_LEN], chunk_index: u32, is_final: u8) -> [u8; V2_HEADER_LEN + 5] {
    let mut aad = [0u8; V2_HEADER_LEN + 5];
    aad[..V2_HEADER_LEN].copy_from_slice(header);
    aad[V2_HEADER_LEN..V2_HEADER_LEN + 4].copy_from_slice(&chunk_index.to_le_bytes());
    aad[V2_HEADER_LEN + 4] = is_final;
    aad
}

struct ChunkedEncryptWriter<W: Write> {
    writer: W,
    cipher: Aes256Gcm,
    header: [u8; V2_HEADER_LEN],
    nonce_prefix: [u8; 8],
    chunk_size: usize,
    chunk_index: u32,
    buf: Vec<u8>,
}

impl<W: Write> ChunkedEncryptWriter<W> {
    fn new(mut writer: W, password: &str, chunk_size: usize) -> Result<Self, String> {
        if !(MIN_V2_CHUNK_SIZE..=MAX_V2_CHUNK_SIZE).contains(&chunk_size) {
            return Err("不支持此备份版本".into());
        }
        let mut salt = [0u8; 16];
        let mut nonce_prefix = [0u8; 8];
        rand::thread_rng().fill_bytes(&mut salt);
        rand::thread_rng().fill_bytes(&mut nonce_prefix);
        let key = derive(password, &salt)?;
        let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;

        let mut header = [0u8; V2_HEADER_LEN];
        header[..8].copy_from_slice(MAGIC_V2);
        header[8..24].copy_from_slice(&salt);
        header[24..32].copy_from_slice(&nonce_prefix);
        header[32..36].copy_from_slice(&(chunk_size as u32).to_le_bytes());
        writer.write_all(&header).map_err(|e| e.to_string())?;

        Ok(Self {
            writer,
            cipher,
            header,
            nonce_prefix,
            chunk_size,
            chunk_index: 0,
            buf: Vec::with_capacity(chunk_size),
        })
    }

    fn flush_chunk(&mut self, is_final: bool) -> Result<(), String> {
        let index = self.chunk_index;
        let next_index = if is_final {
            index
        } else {
            index
                .checked_add(1)
                .ok_or_else(|| "备份过大".to_string())?
        };
        let final_flag = u8::from(is_final);
        let nonce = v2_chunk_nonce(&self.nonce_prefix, index);
        let aad = v2_chunk_aad(&self.header, index, final_flag);
        let ciphertext = self
            .cipher
            .encrypt(
                Nonce::from_slice(&nonce),
                Payload {
                    msg: &self.buf,
                    aad: &aad,
                },
            )
            .map_err(|_| "备份加密失败".to_string())?;
        let ct_len = u32::try_from(ciphertext.len()).map_err(|_| "备份加密失败".to_string())?;
        self.writer
            .write_all(&ct_len.to_le_bytes())
            .map_err(|e| e.to_string())?;
        self.writer
            .write_all(&[final_flag])
            .map_err(|e| e.to_string())?;
        self.writer
            .write_all(&ciphertext)
            .map_err(|e| e.to_string())?;
        self.buf.clear();
        self.chunk_index = next_index;
        Ok(())
    }

    fn write_all_checked(&mut self, mut data: &[u8]) -> Result<(), String> {
        while !data.is_empty() {
            let space = self.chunk_size - self.buf.len();
            let take = space.min(data.len());
            self.buf.extend_from_slice(&data[..take]);
            data = &data[take..];
            if self.buf.len() == self.chunk_size {
                self.flush_chunk(false)?;
            }
        }
        Ok(())
    }

    fn finish(mut self) -> Result<(), String> {
        self.flush_chunk(true)?;
        self.writer.flush().map_err(|e| e.to_string())
    }
}

struct ChunkedDecryptReader<R: Read> {
    reader: R,
    cipher: Aes256Gcm,
    header: [u8; V2_HEADER_LEN],
    nonce_prefix: [u8; 8],
    chunk_size: usize,
    chunk_index: u32,
    plain: Vec<u8>,
    plain_pos: usize,
    finished: bool,
}

impl<R: Read> ChunkedDecryptReader<R> {
    fn new(mut reader: R, password: &str) -> Result<Self, String> {
        let mut header = [0u8; V2_HEADER_LEN];
        reader
            .read_exact(&mut header)
            .map_err(|_| "不是有效的书库备份文件".to_string())?;
        if &header[..8] != MAGIC_V2 {
            return Err("不是有效的书库备份文件".to_string());
        }
        let mut salt = [0u8; 16];
        let mut nonce_prefix = [0u8; 8];
        salt.copy_from_slice(&header[8..24]);
        nonce_prefix.copy_from_slice(&header[24..32]);
        let chunk_size = u32::from_le_bytes(header[32..36].try_into().unwrap()) as usize;
        if !(MIN_V2_CHUNK_SIZE..=MAX_V2_CHUNK_SIZE).contains(&chunk_size) {
            return Err("不支持此备份版本".to_string());
        }
        let key = derive(password, &salt)?;
        let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
        Ok(Self {
            reader,
            cipher,
            header,
            nonce_prefix,
            chunk_size,
            chunk_index: 0,
            plain: Vec::new(),
            plain_pos: 0,
            finished: false,
        })
    }

    fn read_next_chunk(&mut self) -> Result<bool, String> {
        if self.finished {
            return Ok(false);
        }
        let mut prefix = [0u8; 5];
        match self.reader.read_exact(&mut prefix) {
            Ok(()) => {}
            Err(err) if err.kind() == io::ErrorKind::UnexpectedEof => {
                return Err("密码错误或备份已损坏".into());
            }
            Err(err) => return Err(err.to_string()),
        }
        let ct_len = u32::from_le_bytes(prefix[..4].try_into().unwrap()) as usize;
        let final_flag = prefix[4];
        if (final_flag != 0 && final_flag != 1)
            || ct_len < 16
            || ct_len > self.chunk_size + 16
        {
            return Err("密码错误或备份已损坏".into());
        }
        let mut ciphertext = vec![0u8; ct_len];
        self.reader
            .read_exact(&mut ciphertext)
            .map_err(|_| "密码错误或备份已损坏".to_string())?;

        let nonce = v2_chunk_nonce(&self.nonce_prefix, self.chunk_index);
        let aad = v2_chunk_aad(&self.header, self.chunk_index, final_flag);
        let plaintext = self
            .cipher
            .decrypt(
                Nonce::from_slice(&nonce),
                Payload {
                    msg: &ciphertext,
                    aad: &aad,
                },
            )
            .map_err(|_| "密码错误或备份已损坏".to_string())?;

        if final_flag == 1 {
            let mut trailing = [0u8; 1];
            if self.reader.read(&mut trailing).map_err(|e| e.to_string())? != 0 {
                return Err("密码错误或备份已损坏".into());
            }
            self.finished = true;
        } else {
            self.chunk_index = self
                .chunk_index
                .checked_add(1)
                .ok_or_else(|| "备份过大".to_string())?;
        }
        self.plain = plaintext;
        self.plain_pos = 0;
        Ok(true)
    }

    fn read_exact_checked(&mut self, mut out: &mut [u8]) -> Result<(), String> {
        while !out.is_empty() {
            if self.plain_pos == self.plain.len() && !self.read_next_chunk()? {
                return Err("密码错误或备份已损坏".into());
            }
            let avail = &self.plain[self.plain_pos..];
            let take = avail.len().min(out.len());
            out[..take].copy_from_slice(&avail[..take]);
            self.plain_pos += take;
            out = &mut out[take..];
        }
        Ok(())
    }

    fn finish_eof(&mut self) -> Result<(), String> {
        if self.plain_pos < self.plain.len() {
            return Err("备份数据格式无效".into());
        }
        while !self.finished {
            if !self.read_next_chunk()? {
                return Err("密码错误或备份已损坏".into());
            }
            if !self.plain.is_empty() {
                return Err("备份数据格式无效".into());
            }
        }
        Ok(())
    }
}

fn validate_metadata_records(
    records: &[Record],
    assets: &[Asset],
    has_object: &dyn Fn(&str) -> bool,
) -> Result<(), String> {
    for asset in assets {
        if !library_sync::valid_hash(&asset.book_hash)
            || !has_object(&asset.book_hash)
            || asset
                .cover_hash
                .as_ref()
                .is_some_and(|hash| !library_sync::valid_hash(hash) || !has_object(hash))
        {
            return Err("备份缺少书籍或封面文件".into());
        }
    }
    for record in records {
        if record.table == "books"
            && !record.deleted
            && record.data["is_deleted"].as_i64() != Some(1)
        {
            let hash = record.data["sha256"].as_str().ok_or("书籍缺少文件标识")?;
            if !assets.iter().any(|asset| asset.book_hash == hash) {
                return Err("书库文件不完整，无法备份或恢复".into());
            }
        }
    }
    Ok(())
}

pub fn export(state: &AppState, password: &str) -> Result<String, String> {
    let mut salt = [0; 16];
    let mut nonce = [0; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce);
    let key = derive(password, &salt)?;
    let records = library_sync::records(state)?;
    let mut objects = BTreeMap::new();
    let mut assets = Vec::new();
    let mut total = 0;
    for (asset, paths) in library_sync::local_assets(state)? {
        for (hash, path) in paths {
            if objects.contains_key(&hash) {
                continue;
            }
            let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
            if size > MAX_CONTENT_BYTES as u64 || total as u64 + size > MAX_CONTENT_BYTES as u64 {
                return Err(
                    "当前备份支持总计 128 MiB 的书籍与封面，请使用书库同步保存更大的书库".into(),
                );
            }
            let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
            if db::sha256_hex(&bytes) != hash {
                return Err("书籍文件已变化，无法生成完整备份".into());
            }
            total += bytes.len();
            objects.insert(hash, STANDARD.encode(bytes));
        }
        assets.push(asset);
    }
    if serde_json::to_vec(&records).map_err(|e| e.to_string())?
        != serde_json::to_vec(&library_sync::records(state)?).map_err(|e| e.to_string())?
    {
        return Err("备份期间书库发生变化，请重试".into());
    }
    let backup = Backup {
        version: 1,
        records,
        assets,
        objects,
    };
    validate(&backup)?;
    let plaintext = serde_json::to_vec(&backup).map_err(|e| e.to_string())?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &plaintext,
                aad: AAD,
            },
        )
        .map_err(|_| "备份加密失败")?;
    serde_json::to_string(&Envelope {
        format: "leeef-library-backup".into(),
        version: 1,
        salt: STANDARD.encode(salt),
        nonce: STANDARD.encode(nonce),
        ciphertext: STANDARD.encode(ciphertext),
    })
    .map_err(|e| e.to_string())
}

pub fn export_v2_to_path(state: &AppState, password: &str, dest: &Path) -> Result<(), String> {
    export_v2_to_path_with_chunk_size(state, password, dest, DEFAULT_V2_CHUNK_SIZE)
}

fn export_v2_to_path_with_chunk_size(
    state: &AppState,
    password: &str,
    dest: &Path,
    chunk_size: usize,
) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let records = library_sync::records(state)?;
    let mut object_paths = BTreeMap::<String, PathBuf>::new();
    let mut object_sizes = BTreeMap::<String, u64>::new();
    let mut assets = Vec::new();
    for (asset, paths) in library_sync::local_assets(state)? {
        for (hash, path) in paths {
            if !library_sync::valid_hash(&hash) {
                return Err("备份对象标识无效".into());
            }
            if object_paths.contains_key(&hash) {
                continue;
            }
            let size = fs::metadata(&path).map_err(|e| e.to_string())?.len();
            object_paths.insert(hash.clone(), path);
            object_sizes.insert(hash, size);
        }
        assets.push(asset);
    }
    validate_metadata_records(&records, &assets, &|hash| object_sizes.contains_key(hash))?;
    let initial_records_json = serde_json::to_vec(&records).map_err(|e| e.to_string())?;
    let manifest = ManifestV2 {
        version: 2,
        records,
        assets,
        objects: object_sizes,
    };
    let manifest_bytes = serde_json::to_vec(&manifest).map_err(|e| e.to_string())?;
    let manifest_len =
        u32::try_from(manifest_bytes.len()).map_err(|_| "备份过大".to_string())?;

    let result = (|| -> Result<(), String> {
        let file = File::create(dest).map_err(|e| e.to_string())?;
        let mut enc = ChunkedEncryptWriter::new(BufWriter::new(file), password, chunk_size)?;
        enc.write_all_checked(&[FRAME_MANIFEST])?;
        enc.write_all_checked(&manifest_len.to_le_bytes())?;
        enc.write_all_checked(&manifest_bytes)?;

        let mut buf = vec![0u8; STREAM_BUF_BYTES];
        for (hash, path) in &object_paths {
            let expected_len = manifest.objects[hash];
            enc.write_all_checked(&[FRAME_OBJECT])?;
            enc.write_all_checked(hash.as_bytes())?;
            enc.write_all_checked(&expected_len.to_le_bytes())?;

            let mut src = BufReader::new(File::open(path).map_err(|e| e.to_string())?);
            let mut hasher = Sha256::new();
            let mut written: u64 = 0;
            loop {
                let n = src.read(&mut buf).map_err(|e| e.to_string())?;
                if n == 0 {
                    break;
                }
                written = written
                    .checked_add(n as u64)
                    .ok_or_else(|| "备份过大".to_string())?;
                if written > expected_len {
                    return Err("书籍文件已变化，无法生成完整备份".into());
                }
                hasher.update(&buf[..n]);
                enc.write_all_checked(&buf[..n])?;
            }
            if written != expected_len || hex::encode(hasher.finalize()) != *hash {
                return Err("书籍文件已变化，无法生成完整备份".into());
            }
        }

        if initial_records_json
            != serde_json::to_vec(&library_sync::records(state)?).map_err(|e| e.to_string())?
        {
            return Err("备份期间书库发生变化，请重试".into());
        }

        enc.write_all_checked(&[FRAME_END])?;
        enc.finish()
    })();

    if result.is_err() {
        let _ = fs::remove_file(dest);
    }
    result
}

fn open(package: &str, password: &str) -> Result<Backup, String> {
    if package.len() > MAX_CONTENT_BYTES * 3 {
        return Err("备份文件超过当前支持大小".into());
    }
    let envelope: Envelope = serde_json::from_str(package).map_err(|_| "不是有效的书库备份文件")?;
    if envelope.format != "leeef-library-backup" || envelope.version != 1 {
        return Err("不支持此备份版本".into());
    }
    let salt = STANDARD.decode(envelope.salt).map_err(|_| "备份盐值无效")?;
    let nonce = STANDARD
        .decode(envelope.nonce)
        .map_err(|_| "备份随机数无效")?;
    if salt.len() != 16 || nonce.len() != 12 {
        return Err("备份加密参数无效".into());
    }
    let key = derive(password, &salt)?;
    let ciphertext = STANDARD
        .decode(envelope.ciphertext)
        .map_err(|_| "备份内容无效")?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let plaintext = cipher
        .decrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &ciphertext,
                aad: AAD,
            },
        )
        .map_err(|_| "密码错误或备份已损坏")?;
    let backup: Backup = serde_json::from_slice(&plaintext).map_err(|_| "备份数据格式无效")?;
    validate(&backup)?;
    Ok(backup)
}

fn open_v2_streaming(
    path: &Path,
    password: &str,
    extract_dir: Option<&Path>,
) -> Result<ManifestV2, String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut dec = ChunkedDecryptReader::new(BufReader::new(file), password)?;

    let mut tag = [0u8; 1];
    dec.read_exact_checked(&mut tag)?;
    if tag[0] != FRAME_MANIFEST {
        return Err("备份数据格式无效".into());
    }
    let mut len_buf = [0u8; 4];
    dec.read_exact_checked(&mut len_buf)?;
    let manifest_len = u32::from_le_bytes(len_buf) as usize;
    if manifest_len > MAX_V2_MANIFEST_BYTES {
        return Err("备份文件超过当前支持大小".into());
    }
    let mut manifest_bytes = vec![0u8; manifest_len];
    dec.read_exact_checked(&mut manifest_bytes)?;
    let manifest: ManifestV2 =
        serde_json::from_slice(&manifest_bytes).map_err(|_| "备份数据格式无效".to_string())?;
    if manifest.version != 2 {
        return Err("不支持此书库版本".into());
    }
    for hash in manifest.objects.keys() {
        if !library_sync::valid_hash(hash) {
            return Err("备份对象标识无效".into());
        }
    }
    validate_metadata_records(&manifest.records, &manifest.assets, &|hash| {
        manifest.objects.contains_key(hash)
    })?;

    let mut seen = BTreeSet::new();
    let mut buf = vec![0u8; STREAM_BUF_BYTES];
    loop {
        dec.read_exact_checked(&mut tag)?;
        match tag[0] {
            FRAME_END => break,
            FRAME_OBJECT => {
                let mut hash_buf = [0u8; 64];
                dec.read_exact_checked(&mut hash_buf)?;
                let hash =
                    std::str::from_utf8(&hash_buf).map_err(|_| "备份对象标识无效".to_string())?;
                if !library_sync::valid_hash(hash) {
                    return Err("备份对象标识无效".into());
                }
                let expected_len = *manifest
                    .objects
                    .get(hash)
                    .ok_or_else(|| "备份数据格式无效".to_string())?;
                if !seen.insert(hash.to_string()) {
                    return Err("备份数据格式无效".into());
                }
                let mut size_buf = [0u8; 8];
                dec.read_exact_checked(&mut size_buf)?;
                let byte_len = u64::from_le_bytes(size_buf);
                if byte_len != expected_len {
                    return Err("备份对象损坏".into());
                }

                let mut out_writer = if let Some(dir) = extract_dir {
                    Some(BufWriter::new(
                        File::create(dir.join(hash)).map_err(|e| e.to_string())?,
                    ))
                } else {
                    None
                };
                let mut hasher = Sha256::new();
                let mut remaining = byte_len;
                while remaining > 0 {
                    let take = (remaining.min(buf.len() as u64)) as usize;
                    dec.read_exact_checked(&mut buf[..take])?;
                    hasher.update(&buf[..take]);
                    if let Some(writer) = out_writer.as_mut() {
                        writer.write_all(&buf[..take]).map_err(|e| e.to_string())?;
                    }
                    remaining -= take as u64;
                }
                if let Some(writer) = out_writer.as_mut() {
                    writer.flush().map_err(|e| e.to_string())?;
                }
                if hex::encode(hasher.finalize()) != hash {
                    return Err("备份文件校验失败".into());
                }
            }
            _ => return Err("备份数据格式无效".into()),
        }
    }
    if seen.len() != manifest.objects.len() {
        return Err("备份缺少书籍或封面文件".into());
    }
    dec.finish_eof()?;
    Ok(manifest)
}

fn validate(backup: &Backup) -> Result<(), String> {
    if backup.version != 1 {
        return Err("不支持此书库版本".into());
    }
    let mut total: usize = 0;
    for (hash, encoded) in &backup.objects {
        if !library_sync::valid_hash(hash) {
            return Err("备份对象标识无效".into());
        }
        let bytes = STANDARD.decode(encoded).map_err(|_| "备份对象损坏")?;
        total = total.checked_add(bytes.len()).ok_or("备份过大")?;
        if total > MAX_CONTENT_BYTES {
            return Err("备份文件超过当前支持大小".into());
        }
        if db::sha256_hex(&bytes) != *hash {
            return Err("备份文件校验失败".into());
        }
    }
    validate_metadata_records(&backup.records, &backup.assets, &|hash| {
        backup.objects.contains_key(hash)
    })
}

fn is_v2_backup_file(path: &Path) -> Result<bool, String> {
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let mut magic = [0u8; 8];
    let n = file.read(&mut magic).map_err(|e| e.to_string())?;
    Ok(n == 8 && &magic == MAGIC_V2)
}

fn read_v1_file_to_string(path: &Path) -> Result<String, String> {
    let len = fs::metadata(path).map_err(|e| e.to_string())?.len();
    if len > (MAX_CONTENT_BYTES * 3) as u64 {
        return Err("备份文件超过当前支持大小".into());
    }
    fs::read_to_string(path).map_err(|_| "不是有效的书库备份文件".into())
}

fn build_preview(
    state: &AppState,
    records: &[Record],
    assets: &[Asset],
    bytes: u64,
) -> Result<Preview, String> {
    let local = db::list_books(state)?;
    let count = |table: &str| {
        records
            .iter()
            .filter(|r| r.table == table && !r.deleted && r.data["is_deleted"].as_i64() != Some(1))
            .count()
    };
    Ok(Preview {
        books: count("books"),
        excerpts: count("excerpts"),
        bookmarks: count("bookmarks"),
        bytes,
        matching_books: assets
            .iter()
            .filter(|asset| local.iter().any(|book| book.sha256 == asset.book_hash))
            .count(),
    })
}

pub fn preview(state: &AppState, package: &str, password: &str) -> Result<Preview, String> {
    let backup = open(package, password)?;
    let bytes = backup.objects.values().try_fold(0u64, |sum, value| {
        STANDARD
            .decode(value)
            .map(|bytes| sum + bytes.len() as u64)
            .map_err(|e| e.to_string())
    })?;
    build_preview(state, &backup.records, &backup.assets, bytes)
}

pub fn preview_path(state: &AppState, path: &Path, password: &str) -> Result<Preview, String> {
    if is_v2_backup_file(path)? {
        let manifest = open_v2_streaming(path, password, None)?;
        let bytes = manifest
            .objects
            .values()
            .try_fold(0u64, |sum, &size| sum.checked_add(size))
            .ok_or_else(|| "备份过大".to_string())?;
        return build_preview(state, &manifest.records, &manifest.assets, bytes);
    }
    let package = read_v1_file_to_string(path)?;
    preview(state, &package, password)
}

fn apply_prefer_backup_clock(state: &AppState, records: &mut [Record]) -> Result<(), String> {
    let current = library_sync::records(state)?;
    let mut clock = current
        .iter()
        .chain(records.iter())
        .map(|r| r.modified_at)
        .max()
        .unwrap_or(0)
        .max(db::now().parse::<i64>().map_err(|e| e.to_string())? * 1000);
    for record in records {
        clock = clock.checked_add(1).ok_or("备份版本无效")?;
        record.modified_at = clock;
        record.device_id = state.device_id.clone();
    }
    Ok(())
}

pub fn restore(
    state: &AppState,
    package: &str,
    password: &str,
    prefer_backup: bool,
) -> Result<usize, String> {
    restore_with_outcome(state, package, password, prefer_backup).map(|outcome| outcome.changed)
}

pub fn restore_with_outcome(
    state: &AppState,
    package: &str,
    password: &str,
    prefer_backup: bool,
) -> Result<library_sync::MergeOutcome, String> {
    let mut backup = open(package, password)?;
    if prefer_backup {
        apply_prefer_backup_clock(state, &mut backup.records)?;
    }
    // Verify every object before touching database rows. Staged files are harmless
    // if the transactional merge rejects a malformed record.
    for (hash, encoded) in &backup.objects {
        library_sync::store_asset(
            state,
            hash,
            &STANDARD.decode(encoded).map_err(|e| e.to_string())?,
        )?;
    }
    library_sync::merge_with_outcome(state, &backup.records, &backup.assets)
}

pub fn restore_path_with_outcome(
    state: &AppState,
    path: &Path,
    password: &str,
    prefer_backup: bool,
) -> Result<library_sync::MergeOutcome, String> {
    if !is_v2_backup_file(path)? {
        let package = read_v1_file_to_string(path)?;
        return restore_with_outcome(state, &package, password, prefer_backup);
    }

    let staged_dir = TempRestoreDir::create(&state.root)?;
    let mut manifest = open_v2_streaming(path, password, Some(&staged_dir.path))?;
    if prefer_backup {
        apply_prefer_backup_clock(state, &mut manifest.records)?;
    }
    for hash in manifest.objects.keys() {
        library_sync::store_asset_from_path(state, hash, &staged_dir.path.join(hash))?;
    }
    library_sync::merge_with_outcome(state, &manifest.records, &manifest.assets)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypted_backup_restores_files_notes_progress_and_deleted_data_on_request() {
        let a_root = tempfile::tempdir().unwrap();
        let b_root = tempfile::tempdir().unwrap();
        let a = db::open(a_root.path().into()).unwrap();
        let b = db::open(b_root.path().into()).unwrap();
        let book = db::import_book(
            &a,
            "b.txt",
            b"book",
            "Book",
            None,
            "text/plain",
            Some(b"cover"),
        )
        .unwrap();
        let note =
            db::upsert_excerpt(&a, &book.id, "loc", "quote", Some("thought"), "yellow").unwrap();
        db::save_progress(&a, &book.id, "loc", 0.4, None, None).unwrap();
        let package = export(&a, "correct horse battery").unwrap();
        assert!(!package.contains("thought"));
        assert!(restore(&b, &package, "wrong password here", false).is_err());
        assert!(db::list_books(&b).unwrap().is_empty());
        assert_eq!(
            preview(&b, &package, "correct horse battery")
                .unwrap()
                .books,
            1
        );
        restore(&b, &package, "correct horse battery", false).unwrap();
        let restored = db::list_books(&b).unwrap().remove(0);
        assert_eq!(db::book_bytes(&b, &restored.id).unwrap(), b"book");
        assert_eq!(db::book_cover(&b, &restored.id).unwrap(), b"cover");
        assert_eq!(restored.locator.as_deref(), Some("loc"));
        assert_eq!(
            db::list_excerpts(&b, Some(&restored.id)).unwrap()[0]
                .note
                .as_deref(),
            Some("thought")
        );
        assert_eq!(
            restore(&b, &package, "correct horse battery", false).unwrap(),
            0
        );
        db::delete_excerpt(&b, &note).unwrap();
        restore(&b, &package, "correct horse battery", false).unwrap();
        assert!(db::list_excerpts(&b, Some(&restored.id))
            .unwrap()
            .is_empty());
        restore(&b, &package, "correct horse battery", true).unwrap();
        assert_eq!(db::list_excerpts(&b, Some(&restored.id)).unwrap().len(), 1);
    }

    #[test]
    fn v2_streaming_backup_roundtrips_multi_chunk_and_backward_compat_v1() {
        let a_root = tempfile::tempdir().unwrap();
        let b_root = tempfile::tempdir().unwrap();
        let out_dir = tempfile::tempdir().unwrap();
        let a = db::open(a_root.path().into()).unwrap();
        let b = db::open(b_root.path().into()).unwrap();

        let payload = vec![b'A'; 4096 * 3 + 777];
        let cover = vec![b'C'; 2048];
        let book = db::import_book(
            &a,
            "large.txt",
            &payload,
            "Large Book",
            Some("Author"),
            "text/plain",
            Some(&cover),
        )
        .unwrap();
        let note =
            db::upsert_excerpt(&a, &book.id, "loc2", "quote", Some("v2-note"), "gold").unwrap();
        db::save_progress(&a, &book.id, "loc2", 0.65, None, None).unwrap();

        let v2_path = out_dir.path().join("library.leeef-backup");
        export_v2_to_path_with_chunk_size(&a, "correct horse battery", &v2_path, 2048).unwrap();
        let raw_bytes = fs::read(&v2_path).unwrap();
        assert!(raw_bytes.starts_with(MAGIC_V2));
        assert!(!raw_bytes.windows(7).any(|w| w == b"v2-note"));

        assert!(preview_path(&b, &v2_path, "wrong password here").is_err());
        assert!(restore_path_with_outcome(&b, &v2_path, "wrong password here", false).is_err());
        assert!(db::list_books(&b).unwrap().is_empty());

        let p = preview_path(&b, &v2_path, "correct horse battery").unwrap();
        assert_eq!(p.books, 1);
        assert_eq!(p.excerpts, 1);
        assert_eq!(p.bytes, (payload.len() + cover.len()) as u64);
        assert_eq!(p.matching_books, 0);

        restore_path_with_outcome(&b, &v2_path, "correct horse battery", false).unwrap();
        let restored = db::list_books(&b).unwrap().remove(0);
        assert_eq!(db::book_bytes(&b, &restored.id).unwrap(), payload);
        assert_eq!(db::book_cover(&b, &restored.id).unwrap(), cover);
        assert_eq!(restored.locator.as_deref(), Some("loc2"));
        assert_eq!(
            db::list_excerpts(&b, Some(&restored.id)).unwrap()[0]
                .note
                .as_deref(),
            Some("v2-note")
        );

        db::delete_excerpt(&b, &note).unwrap();
        restore_path_with_outcome(&b, &v2_path, "correct horse battery", false).unwrap();
        assert!(db::list_excerpts(&b, Some(&restored.id))
            .unwrap()
            .is_empty());
        restore_path_with_outcome(&b, &v2_path, "correct horse battery", true).unwrap();
        assert_eq!(db::list_excerpts(&b, Some(&restored.id)).unwrap().len(), 1);

        // Tampering (truncation, trailing byte, header bitflip) must fail authentication.
        let truncated_path = out_dir.path().join("truncated.leeef-backup");
        fs::write(&truncated_path, &raw_bytes[..raw_bytes.len() - 10]).unwrap();
        assert!(preview_path(&b, &truncated_path, "correct horse battery").is_err());

        let trailing_path = out_dir.path().join("trailing.leeef-backup");
        let mut with_trailing = raw_bytes.clone();
        with_trailing.push(0x42);
        fs::write(&trailing_path, &with_trailing).unwrap();
        assert!(preview_path(&b, &trailing_path, "correct horse battery").is_err());

        let flipped_path = out_dir.path().join("flipped.leeef-backup");
        let mut flipped = raw_bytes;
        flipped[12] ^= 0x01;
        fs::write(&flipped_path, &flipped).unwrap();
        assert!(preview_path(&b, &flipped_path, "correct horse battery").is_err());

        // Legacy v1 JSON backup file still works via preview_path / restore_path_with_outcome.
        let c_root = tempfile::tempdir().unwrap();
        let c = db::open(c_root.path().into()).unwrap();
        let v1_json = export(&a, "correct horse battery").unwrap();
        let v1_path = out_dir.path().join("legacy-v1.leeef-backup");
        fs::write(&v1_path, v1_json).unwrap();
        assert_eq!(
            preview_path(&c, &v1_path, "correct horse battery")
                .unwrap()
                .books,
            1
        );
        restore_path_with_outcome(&c, &v1_path, "correct horse battery", false).unwrap();
        assert_eq!(db::list_books(&c).unwrap().len(), 1);
    }
}
