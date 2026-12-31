# 笔记连接器（EdgeEver / Obsidian / Notion）

Leeef Reader 提供统一的**笔记连接器**机制，支持同时配置多个连接器实例，将书摘批注与阅读统计自动同步到不同的知识库：

- **[EdgeEver](https://github.com/tianma-if/edgeever)**（云端 · 支持可信设备多端同步）：按书在目标笔记本中维护书摘笔记（受管分隔线内增量更新，保留用户手记），可选按天低频更新 `1080×1440`「阅读统计」海报笔记。
- **Obsidian / 本地 Markdown**（本机专属 · 仅当前设备生效）：直接写入本地 Vault 目录的 `.md` 文件，支持自定义子目录与文件名格式（仅书名 / 书名 - 作者），自动合并 YAML Frontmatter（保留你在 Obsidian 中新增的自定义属性）并仅替换 `<!-- leeef-reader:excerpts:start -->` 至 `<!-- leeef-reader:excerpts:end -->` 之间的书摘区，保留双链和个人笔记；阅读统计输出带 Dataview 友好 Frontmatter 的 Markdown 页面。
- **Notion**（云端 · 支持可信设备多端同步）：使用 Notion Internal Integration Token 零中转直连，支持自动发现已授权的 Database 或父级 Page；写入 Database 时自动适配目标数据库的 Title 列与可选属性（Author / 作者、Progress / 进度、Excerpts / 书摘数、Rating / 评分、Leeef ID / SHA256），正文仅替换受管分隔线区间内的 Block，保留用户在书摘区前后追加的内容。

## 配置隔离与平滑迁移

- **云端 vs 本机隔离**：云端连接器（EdgeEver / Notion）保存在 `noteConnectors` 中，会通过可信设备同步自动同步到手机端并在手机设置页展示状态；本地目录连接器（Obsidian）保存在 `localNoteConnectors` 中，不参与多端配置覆盖，避免不同设备路径冲突。
- **独立队列与重试**：每个连接器实例拥有独立的同步映射（`connector_sync_links`）与待同步队列（`connector_pending_jobs`），单个连接器失败或限流不会阻塞其他连接器。
- **无损迁移**：从旧版升级时，原有 EdgeEver 配置、历史笔记关联（`edgeever_excerpt_notes` / `edgeever_stats_notes`）与待同步队列会自动迁移为默认 EdgeEver 连接器实例，不丢失历史映射，不重复创建笔记。
