use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const ENTITY_BOOK_EXCERPTS: &str = "book_excerpts";
pub const ENTITY_READING_STATS: &str = "reading_stats";
pub const STATS_ENTITY_ID: &str = "global";
pub const LEGACY_EDGEEVER_ID: &str = "legacy-edgeever";

fn default_true() -> bool {
    true
}

fn default_obsidian_folder() -> String {
    "Leeef Reader".into()
}

fn default_obsidian_stats_file() -> String {
    "Leeef Reader/阅读统计.md".into()
}

fn default_filename_template() -> ObsidianFilenameTemplate {
    ObsidianFilenameTemplate::Title
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ConnectorProvider {
    Edgeever,
    Obsidian,
    Notion,
}

impl ConnectorProvider {
    pub fn is_portable(self) -> bool {
        match self {
            Self::Edgeever | Self::Notion => true,
            Self::Obsidian => false,
        }
    }

    pub fn is_desktop_only(self) -> bool {
        match self {
            Self::Obsidian => true,
            Self::Edgeever | Self::Notion => false,
        }
    }

    pub fn default_name(self) -> &'static str {
        match self {
            Self::Edgeever => "EdgeEver",
            Self::Obsidian => "Obsidian",
            Self::Notion => "Notion",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ObsidianFilenameTemplate {
    Title,
    TitleAuthor,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NotionTargetType {
    Database,
    Page,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeEverConnectorConfig {
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub sync_excerpts: bool,
    #[serde(default)]
    pub sync_stats: bool,
    #[serde(default)]
    pub endpoint: String,
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub notebook_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notebook_name: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ObsidianConnectorConfig {
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub sync_excerpts: bool,
    #[serde(default)]
    pub sync_stats: bool,
    #[serde(default)]
    pub vault_path: String,
    #[serde(default = "default_obsidian_folder")]
    pub excerpts_folder: String,
    #[serde(default = "default_obsidian_stats_file")]
    pub stats_file_path: String,
    #[serde(default = "default_filename_template")]
    pub filename_template: ObsidianFilenameTemplate,
    #[serde(default = "default_true")]
    pub include_frontmatter: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotionConnectorConfig {
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub sync_excerpts: bool,
    #[serde(default)]
    pub sync_stats: bool,
    #[serde(default)]
    pub token: String,
    #[serde(default = "default_notion_target_type")]
    pub target_type: NotionTargetType,
    #[serde(default)]
    pub target_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stats_parent_page_id: Option<String>,
    /// Optional API base URL override used in tests.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_base_url: Option<String>,
}

fn default_notion_target_type() -> NotionTargetType {
    NotionTargetType::Database
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "provider", rename_all = "kebab-case")]
pub enum ConnectorConfig {
    Edgeever(EdgeEverConnectorConfig),
    Obsidian(ObsidianConnectorConfig),
    Notion(NotionConnectorConfig),
}

impl ConnectorConfig {
    pub fn id(&self) -> &str {
        match self {
            Self::Edgeever(cfg) => &cfg.id,
            Self::Obsidian(cfg) => &cfg.id,
            Self::Notion(cfg) => &cfg.id,
        }
    }

    pub fn provider(&self) -> ConnectorProvider {
        match self {
            Self::Edgeever(_) => ConnectorProvider::Edgeever,
            Self::Obsidian(_) => ConnectorProvider::Obsidian,
            Self::Notion(_) => ConnectorProvider::Notion,
        }
    }

    pub fn name(&self) -> &str {
        let trimmed = match self {
            Self::Edgeever(cfg) => cfg.name.trim(),
            Self::Obsidian(cfg) => cfg.name.trim(),
            Self::Notion(cfg) => cfg.name.trim(),
        };
        if trimmed.is_empty() {
            self.provider().default_name()
        } else {
            trimmed
        }
    }

    pub fn sync_excerpts(&self) -> bool {
        match self {
            Self::Edgeever(cfg) => cfg.sync_excerpts,
            Self::Obsidian(cfg) => cfg.sync_excerpts,
            Self::Notion(cfg) => cfg.sync_excerpts,
        }
    }

    pub fn sync_stats(&self) -> bool {
        match self {
            Self::Edgeever(cfg) => cfg.sync_stats,
            Self::Obsidian(cfg) => cfg.sync_stats,
            Self::Notion(cfg) => cfg.sync_stats,
        }
    }

    pub fn any_enabled(&self) -> bool {
        self.sync_excerpts() || self.sync_stats()
    }

    pub fn is_portable(&self) -> bool {
        self.provider().is_portable()
    }

    pub fn is_desktop_only(&self) -> bool {
        self.provider().is_desktop_only()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCapabilities {
    pub provider: ConnectorProvider,
    pub supports_excerpts: bool,
    pub supports_stats: bool,
    pub supports_target_discovery: bool,
    pub portable: bool,
    pub desktop_only: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorTarget {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncAttempt {
    pub finished_at: u64,
    pub succeeded: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorStatus {
    pub id: String,
    pub provider: ConnectorProvider,
    pub name: String,
    pub portable: bool,
    pub desktop_only: bool,
    pub enabled: bool,
    pub excerpts_enabled: bool,
    pub stats_enabled: bool,
    pub configured: bool,
    pub target_summary: Option<String>,
    pub pending_books: usize,
    pub error_count: usize,
    pub last_attempt: Option<SyncAttempt>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorSyncResult {
    pub configured: bool,
    pub synced: usize,
    pub skipped: usize,
    pub failed: usize,
    pub errors: Vec<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsLinkMetadata {
    #[serde(default)]
    pub data_fingerprint: String,
    #[serde(default)]
    pub synced_day: String,
    #[serde(default)]
    pub synced_at_unix: i64,
}

pub fn sha256_hex(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}
