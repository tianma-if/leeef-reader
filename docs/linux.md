# Linux x64 AppImage Guide

Leeef Reader ships an x86_64 AppImage on Linux-enabled formal GitHub Releases. The package is built and verified on Ubuntu 22.04 to hold a glibc 2.35 baseline, targeting Ubuntu 22.04+, Debian 12+, Fedora, and current rolling distributions.

## Download and Verify

Download `Leeef-Reader-<version>-linux-x64.AppImage` and `SHA256SUMS-linux.txt` from the same official GitHub Release, then run:

```bash
sha256sum --check SHA256SUMS-linux.txt
chmod +x Leeef-Reader-*-linux-x64.AppImage
./Leeef-Reader-*-linux-x64.AppImage
```

Do not download from third-party mirrors. The SHA-256 checksum detects corrupted or mismatched downloads, while in-app automatic updates verify the `.AppImage.sig` Ed25519 signature against the client's embedded public key.

## In-App Automatic Updates

Leeef Reader checks `latest.json` on formal GitHub Releases, downloads newer AppImages in the background, verifies the Ed25519 signature, and replaces the running AppImage in place when you choose to restart.

In-place replacement requires write access to both the AppImage file and its containing directory:

- Keeping the AppImage in a user-owned folder such as `~/Applications` or `~/Downloads` allows seamless updates.
- A copy stored in a read-only system directory such as `/opt` must be replaced manually or granted appropriate ownership.

## Troubleshooting

### 1. Cannot Mount AppImage (Missing FUSE 2)

Some newer distributions only ship FUSE 3 by default. Install `libfuse2` (`libfuse2t64` on Ubuntu 24.04), or run without FUSE:

```bash
./Leeef-Reader-*-linux-x64.AppImage --appimage-extract-and-run
```

### 2. Desktop Entry and Default Reader Associations

An AppImage does not install a `.desktop` entry or MIME associations by itself. To launch from your desktop menu, handle `leeef-reader://` links, or enable "Set as Default Reader" in Settings, integrate the AppImage with a desktop integration tool such as AppImageLauncher or Gear Lever.

### 3. Blank Window or Wayland Protocol Errors on NVIDIA / WebKitGTK

When the NVIDIA kernel module (`/sys/module/nvidia`) is present and `WEBKIT_DISABLE_DMABUF_RENDERER` is unset, Leeef Reader automatically sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` to avoid known WebKitGTK DMA-BUF failures. If you hit a blank window or compositor error on another GPU/compositor, try:

```bash
WEBKIT_DISABLE_DMABUF_RENDERER=1 ./Leeef-Reader-*-linux-x64.AppImage
```

To explicitly opt back into DMA-BUF rendering on NVIDIA, launch with `WEBKIT_DISABLE_DMABUF_RENDERER=0`.

When reporting Linux-specific issues, include your distribution, desktop environment, display server (Wayland or X11), GPU driver, and the diagnostic details from Settings.
