# Leeef Reader 巡检触发入口与排程

巡检规则全部维护在仓库文档中，不绑定具体 Agent 客户端或调度工具（任意支持定时的 Agent、自动化或 cron + CLI 均可触发并无缝交接）。

- **共享状态与隔离**：各调度器共用 `$(git rev-parse --git-common-dir)/agent-patrol/<仓库目录>/` 状态与锁；代码写入使用独立 `git worktree`，禁止改动主工作区，见 [AGENTS.md](../AGENTS.md#巡检共用约定)。
- **薄入口原则**：调度器中只填写下方极薄标准入口提示词（仅指定任务类型与规则文档），授权边界、标签、分支、worktree 与流程细节全部落在仓库文档中，避免调整规则时同步改调度器。

## 标准入口提示词

### Issue 巡检与修复

```text
执行本仓库的 Issue 定时巡检。
读取仓库根目录 AGENTS.md 和 docs/agent-issue-patrol.zh-CN.md，严格按其中规则与默认授权边界执行。
```

## 参考排程（北京时间 Asia/Shanghai）

| 巡检 | 建议频率 | 规则文档 |
| --- | --- | --- |
| Issue 巡检与修复 | 活跃时段每 2 小时一次（10:30–22:30：10:30、12:30、14:30、16:30、18:30、20:30、22:30，与 EdgeEver 巡检错峰） | [Issue 巡检细则](agent-issue-patrol.zh-CN.md) |

实际触发时间与承载工具由维护者在外部调度器中自行配置。
