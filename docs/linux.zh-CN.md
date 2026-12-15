# Linux x64 AppImage 使用说明

Leeef Reader 在支持 Linux 桌面端的正式 GitHub Release 中提供 x86_64 AppImage。产物固定在 Ubuntu 22.04 构建并校验，以确保二进制不超过 glibc 2.35 基线，兼容 Ubuntu 22.04+、Debian 12+、Fedora 与主流滚动发行版。

## 下载与校验

从同一个官方 GitHub Release 下载 `Leeef-Reader-<version>-linux-x64.AppImage` 与 `SHA256SUMS-linux.txt`，然后执行：

```bash
sha256sum --check SHA256SUMS-linux.txt
chmod +x Leeef-Reader-*-linux-x64.AppImage
./Leeef-Reader-*-linux-x64.AppImage
```

请勿从第三方镜像下载。校验和用于发现下载损坏或文件版本不匹配；应用内自动更新则通过内置 Ed25519 公钥校验 `.AppImage.sig` 签名。

## 应用内自动更新

Leeef Reader 会定期检查正式 GitHub Release 的 `latest.json`，在后台下载新版 AppImage 并校验 Ed25519 签名，用户点击“立即重启”后原地替换当前 AppImage 并重启。

自动替换要求当前用户对 AppImage 文件及其所在目录具有写权限：

- 放在 `~/Applications` 或 `~/Downloads` 等用户目录中时可直接完成原地更新；
- 若放在 `/opt` 等系统只读目录中，需要管理员手动替换或调整权限。

## 常见问题

### 1. 无法挂载 AppImage（缺少 FUSE 2）

部分较新发行版默认只安装 FUSE 3。可安装 `libfuse2`（Ubuntu 24.04 为 `libfuse2t64`），或直接解包运行：

```bash
./Leeef-Reader-*-linux-x64.AppImage --appimage-extract-and-run
```

### 2. 桌面图标与默认阅读器关联

AppImage 本身不会自动写入系统桌面启动器或 MIME 文件关联。如需在应用菜单启动、响应 `leeef-reader://` 链接或在设置中启用“设为默认阅读器”，可使用 AppImageLauncher（或 Gear Lever 等桌面集成工具）集成当前 AppImage。

### 3. Wayland / NVIDIA 显卡白屏或协议错误

Leeef Reader 检测到 NVIDIA 内核模块（`/sys/module/nvidia`）且用户未显式设置时，会自动设置 `WEBKIT_DISABLE_DMABUF_RENDERER=1` 以规避 WebKitGTK 的 DMA-BUF 渲染兼容问题。如在特定显卡或合成器上仍遇到白屏、闪烁或 Wayland 协议错误，可手动尝试：

```bash
WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Leeef-Reader-*-linux-x64.AppImage
```

如需强制关闭该兜底以启用硬件 DMA-BUF 渲染，可设置 `WEBKIT_DISABLE_DMABUF_RENDERER=0`。

反馈 Linux 专属问题时，请通过设置页的反馈入口附上发行版、桌面环境、显示协议（Wayland 或 X11）、显卡驱动与系统诊断信息。
