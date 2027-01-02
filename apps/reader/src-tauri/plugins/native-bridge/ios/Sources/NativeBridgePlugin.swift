import AVFoundation
import Network
import Tauri
import UIKit
import UniformTypeIdentifiers
import WebKit

class CaptureWebviewRegionArgs: Decodable {
  let x: Double
  let y: Double
  let width: Double
  let height: Double
  let cover: Bool?
  let prepare: Bool?
}

class CoverProgressArgs: Decodable {
  let progress: Double
  let forward: Bool
  let duration: Int64?
  let fromProgress: Double?
  let controlX1: Double?
  let controlY1: Double?
  let controlX2: Double?
  let controlY2: Double?
}

class SaveTextFileArgs: Decodable {
  let filename: String
  let content: String
}

class SaveStagedFileArgs: Decodable {
  let sourcePath: String
  let filename: String
}

class SetSystemBarsArgs: Decodable {
  let background: String
  let dark: Bool
}

class SetScreenBrightnessArgs: Decodable {
  let brightness: Double?
}

class ReadStagedFileArgs: Decodable {
  let token: String
}

class LookupExternalDictionaryArgs: Decodable {
  let word: String
  let mode: String?
  let urlTemplate: String?
}

class NativeBridgePlugin: Plugin {
  private weak var webView: WKWebView?
  private var coverContainer: UIView?
  private var coverSheet: UIView?
  private var coverShadow: CAGradientLayer?
  private var coverShadowForward: Bool?
  private var coverAnimator: UIViewPropertyAnimator?
  private var coverAnimatorCompletion: (() -> Void)?
  private var coverWidth: CGFloat = 0
  private var preparedSnapshot: UIView?
  private var preparedRect: CGRect?
  private var appStoreURL = URL(string: "https://apps.apple.com/app/id6805425493")!
  private var activeFolderPickerDelegate: FolderPickerDelegate?
  private var activeBooksPickerDelegate: MultiDocumentPickerDelegate?
  private var activeBackupPickerDelegate: FolderPickerDelegate?
  private let stagedImportLock = NSLock()
  private var stagedImportURLs: [String: URL] = [:]
  private var stagedSecurityScopedURLs: [URL] = []
  private var stagedImportSeq: UInt64 = 1
  private var savedSystemBrightness: CGFloat?
  private var activeCustomBrightness: CGFloat?
  private var brightnessObservers: [NSObjectProtocol] = []
  private lazy var ttsManager = NativeTtsManager { [weak self] payload in
    self?.trigger("ttsEvent", data: payload)
  }

  deinit {
    releaseStagedImports()
    for observer in brightnessObservers {
      NotificationCenter.default.removeObserver(observer)
    }
  }

  private func releaseStagedImports() {
    stagedImportLock.lock()
    let scoped = stagedSecurityScopedURLs
    stagedSecurityScopedURLs.removeAll()
    stagedImportURLs.removeAll()
    stagedImportLock.unlock()
    for url in scoped {
      url.stopAccessingSecurityScopedResource()
    }
  }

  private func replaceStagedImports(
    securityScopedRoots: [URL],
    entries: [(name: String, relativePath: [String], url: URL)]
  ) -> [[String: Any]] {
    let ts = UInt64(Date().timeIntervalSince1970 * 1000)
    stagedImportLock.lock()
    let oldScoped = stagedSecurityScopedURLs
    stagedSecurityScopedURLs = securityScopedRoots
    stagedImportURLs.removeAll()
    var result: [[String: Any]] = []
    result.reserveCapacity(entries.count)
    for entry in entries {
      let seq = stagedImportSeq
      stagedImportSeq &+= 1
      let token = "ios-import-\(ts)-\(seq)"
      stagedImportURLs[token] = entry.url
      var item: [String: Any] = [
        "name": entry.name,
        "token": token,
      ]
      if !entry.relativePath.isEmpty {
        item["relativePath"] = entry.relativePath
      }
      result.append(item)
    }
    stagedImportLock.unlock()
    for url in oldScoped {
      url.stopAccessingSecurityScopedResource()
    }
    return result
  }

  @objc public override func load(webview: WKWebView) {
    self.webView = webview
    // Let CSS own safe-area padding via viewport-fit=cover + env(safe-area-inset-*).
    // With UIScrollView's default .automatic adjustment, WKWebView shrinks viewport
    // height by the top + bottom safe-area insets and leaves an empty bottom band.
    webview.scrollView.contentInsetAdjustmentBehavior = .never
    webview.scrollView.automaticallyAdjustsScrollIndicatorInsets = false
    webview.scrollView.pinchGestureRecognizer?.isEnabled = false
    registerBrightnessLifecycleObservers()
  }

  private func currentScreen() -> UIScreen {
    webView?.window?.windowScene?.screen ?? UIScreen.main
  }

  private func registerBrightnessLifecycleObservers() {
    guard brightnessObservers.isEmpty else { return }
    let center = NotificationCenter.default
    let resign = center.addObserver(
      forName: UIApplication.willResignActiveNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      guard let self, self.activeCustomBrightness != nil, let saved = self.savedSystemBrightness else {
        return
      }
      self.currentScreen().brightness = saved
    }
    let active = center.addObserver(
      forName: UIApplication.didBecomeActiveNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      guard let self, let custom = self.activeCustomBrightness else { return }
      let screen = self.currentScreen()
      self.savedSystemBrightness = screen.brightness
      screen.brightness = custom
    }
    brightnessObservers = [resign, active]
  }

  @objc public func device_info(_ invoke: Invoke) {
    let resolveInfo = {
      let device = UIDevice.current
      var systemInfo = utsname()
      uname(&systemInfo)
      let machine = withUnsafePointer(to: &systemInfo.machine) {
        $0.withMemoryRebound(to: CChar.self, capacity: 1) {
          String(validatingUTF8: $0)
        }
      }
      let model: String
      if let machine, !machine.isEmpty, machine != "arm64", machine != "x86_64" {
        model = machine
      } else {
        model = device.model
      }
      invoke.resolve([
        "name": device.name,
        "model": model,
        "osVersion": device.systemVersion,
      ])
    }
    if Thread.isMainThread {
      resolveInfo()
    } else {
      DispatchQueue.main.async(execute: resolveInfo)
    }
  }

  @objc public func browse_pairing_devices(_ invoke: Invoke) {
    DispatchQueue.main.async {
      let browser = NWBrowser(for: .bonjourWithTXTRecord(type: "_leeef-pair._tcp", domain: "local."), using: .tcp)
      var devices: [[String: Any]] = []
      var denied = false
      browser.stateUpdateHandler = { state in
        if case .waiting(.dns(let code)) = state, code == -65570 {
          denied = true
        } else if case .ready = state {
          denied = false
        }
      }
      browser.browseResultsChangedHandler = { results, _ in
        devices = results.compactMap { result in
          guard case .bonjour(let txt) = result.metadata,
            let name = txt["name"], let id = txt["id"], let key = txt["key"],
            let expiry = txt["expires"].flatMap(UInt64.init),
            let port = txt["port"].flatMap(UInt16.init),
            let addresses = txt["addresses"]
          else { return nil }
          return [
            "name": name, "sessionId": id, "hostPublicKey": key,
            "expiresAt": expiry, "port": port,
            "addresses": addresses.split(separator: ",").map(String.init),
          ]
        }
      }
      browser.start(queue: .main)
      DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) {
        browser.cancel()
        if denied && devices.isEmpty {
          invoke.reject("请在 iPhone 设置中允许 Leeef 访问局域网，或导入配置文件。")
        } else {
          invoke.resolve(["devices": devices])
        }
      }
    }
  }

  @objc public func scan_pairing_qr(_ invoke: Invoke) {
    let openScanner = { [weak self] (allowed: Bool) in
      DispatchQueue.main.async {
        guard allowed else {
          return invoke.reject("请在系统设置中允许 Leeef 使用相机，或选择导入配置文件。")
        }
        guard var presenter = self?.webView?.window?.rootViewController else {
          return invoke.reject("无法打开相机。")
        }
        while let presented = presenter.presentedViewController { presenter = presented }
        let scanner = PairingQrScanner { text, error in
          if let error { invoke.reject(error) }
          else { invoke.resolve(["text": text as Any? ?? NSNull()]) }
        }
        scanner.modalPresentationStyle = .fullScreen
        presenter.present(scanner, animated: true)
      }
    }
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized: openScanner(true)
    case .notDetermined: AVCaptureDevice.requestAccess(for: .video, completionHandler: openScanner)
    default: openScanner(false)
    }
  }

  @objc public func resolve_staged_import_file(_ invoke: Invoke) {
    guard let args = try? invoke.parseArgs(ReadStagedFileArgs.self) else {
      return invoke.reject("Failed to parse arguments")
    }
    stagedImportLock.lock()
    let url = stagedImportURLs[args.token]
    stagedImportLock.unlock()
    guard let url else {
      return invoke.reject("导入文件已失效，请重新选择")
    }
    DispatchQueue.global(qos: .userInitiated).async {
      let fm = FileManager.default
      let tempDir = fm.temporaryDirectory.appendingPathComponent("leeef-staged-imports", isDirectory: true)
      do {
        try fm.createDirectory(at: tempDir, withIntermediateDirectories: true)
      } catch {
        return invoke.reject("读取导入文件失败：\(error.localizedDescription)")
      }
      let cutoff = Date().addingTimeInterval(-24 * 60 * 60)
      if let items = try? fm.contentsOfDirectory(
        at: tempDir,
        includingPropertiesForKeys: [.contentModificationDateKey],
        options: []
      ) {
        for item in items {
          if let modified = (try? item.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate,
             modified < cutoff
          {
            try? fm.removeItem(at: item)
          }
        }
      }
      let destURL = tempDir.appendingPathComponent("\(UUID().uuidString).tmp")
      var coordinatorError: NSError?
      var copyError: Error?
      let coordinator = NSFileCoordinator()
      coordinator.coordinate(readingItemAt: url, options: [], error: &coordinatorError) { actualURL in
        do {
          try fm.copyItem(at: actualURL, to: destURL)
        } catch {
          copyError = error
        }
      }
      if copyError == nil && coordinatorError == nil && fm.fileExists(atPath: destURL.path) {
        invoke.resolve([
          "path": destURL.path,
          "deleteAfterImport": true,
        ])
      } else {
        try? fm.removeItem(at: destURL)
        let message = copyError?.localizedDescription ?? coordinatorError?.localizedDescription ?? "无法读取文件"
        invoke.reject("读取导入文件失败：\(message)")
      }
    }
  }

  @objc public func read_staged_import_file(_ invoke: Invoke) {
    guard let args = try? invoke.parseArgs(ReadStagedFileArgs.self) else {
      return invoke.reject("Failed to parse arguments")
    }
    stagedImportLock.lock()
    let url = stagedImportURLs[args.token]
    stagedImportLock.unlock()
    guard let url else {
      return invoke.reject("导入文件已失效，请重新选择")
    }
    DispatchQueue.global(qos: .userInitiated).async {
      var coordinatorError: NSError?
      var readData: Data?
      var readError: Error?
      let coordinator = NSFileCoordinator()
      coordinator.coordinate(readingItemAt: url, options: [], error: &coordinatorError) { actualURL in
        do {
          readData = try Data(contentsOf: actualURL)
        } catch {
          readError = error
        }
      }
      if let data = readData {
        invoke.resolve(["data": data.base64EncodedString()])
      } else {
        let message = readError?.localizedDescription ?? coordinatorError?.localizedDescription ?? "无法读取文件"
        invoke.reject("读取导入文件失败：\(message)")
      }
    }
  }

  @objc public func pick_books(_ invoke: Invoke) {
    DispatchQueue.main.async { [weak self] in
      guard let self, var presenter = self.webView?.window?.rootViewController else {
        return invoke.reject("无法打开文件选择器。")
      }
      while let presented = presenter.presentedViewController { presenter = presented }
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: false)
      picker.allowsMultipleSelection = true
      let delegate = MultiDocumentPickerDelegate { [weak self] urls in
        self?.activeBooksPickerDelegate = nil
        guard let self, !urls.isEmpty else {
          invoke.resolve(["files": [] as [Any]])
          return
        }
        DispatchQueue.global(qos: .userInitiated).async {
          let supportedExtensions: Set<String> = ["epub", "txt", "mobi", "azw3", "fb2", "pdf"]
          var scopedRoots: [URL] = []
          var entries: [(name: String, relativePath: [String], url: URL)] = []
          for url in urls {
            let ext = url.pathExtension.lowercased()
            if !ext.isEmpty && !supportedExtensions.contains(ext) {
              continue
            }
            if url.startAccessingSecurityScopedResource() {
              scopedRoots.append(url)
            }
            entries.append((name: url.lastPathComponent, relativePath: [], url: url))
          }
          let staged = self.replaceStagedImports(securityScopedRoots: scopedRoots, entries: entries)
          invoke.resolve(["files": staged])
        }
      }
      self.activeBooksPickerDelegate = delegate
      picker.delegate = delegate
      presenter.present(picker, animated: true)
    }
  }

  @objc public func pick_backup_file(_ invoke: Invoke) {
    DispatchQueue.main.async { [weak self] in
      guard let self, var presenter = self.webView?.window?.rootViewController else {
        return invoke.reject("无法打开文件选择器。")
      }
      while let presented = presenter.presentedViewController { presenter = presented }
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.data, .item], asCopy: false)
      picker.allowsMultipleSelection = false
      let delegate = FolderPickerDelegate { [weak self] url in
        self?.activeBackupPickerDelegate = nil
        guard let self, let url else {
          invoke.resolve(["file": NSNull()])
          return
        }
        DispatchQueue.global(qos: .userInitiated).async {
          let granted = url.startAccessingSecurityScopedResource()
          let scopedRoots = granted ? [url] : []
          let staged = self.replaceStagedImports(
            securityScopedRoots: scopedRoots,
            entries: [(name: url.lastPathComponent, relativePath: [], url: url)]
          )
          invoke.resolve(["file": staged.first as Any? ?? NSNull()])
        }
      }
      self.activeBackupPickerDelegate = delegate
      picker.delegate = delegate
      presenter.present(picker, animated: true)
    }
  }

  @objc public func pick_book_folder(_ invoke: Invoke) {
    DispatchQueue.main.async { [weak self] in
      guard let self, var presenter = self.webView?.window?.rootViewController else {
        return invoke.reject("无法打开目录选择器。")
      }
      while let presented = presenter.presentedViewController { presenter = presented }
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
      picker.allowsMultipleSelection = false
      let delegate = FolderPickerDelegate { [weak self] folderURL in
        self?.activeFolderPickerDelegate = nil
        guard let self, let folderURL else {
          invoke.resolve(["folderName": NSNull(), "files": [] as [Any]])
          return
        }
        DispatchQueue.global(qos: .userInitiated).async {
          let granted = folderURL.startAccessingSecurityScopedResource()
          let folderName = folderURL.lastPathComponent
          let baseComponents = folderURL.standardizedFileURL.pathComponents
          let supportedExtensions: Set<String> = ["epub", "txt", "mobi", "azw3", "fb2", "pdf"]
          var entries: [(name: String, relativePath: [String], url: URL)] = []
          if let enumerator = FileManager.default.enumerator(
            at: folderURL,
            includingPropertiesForKeys: [.isRegularFileKey],
            options: [.skipsHiddenFiles]
          ) {
            for case let fileURL as URL in enumerator {
              guard supportedExtensions.contains(fileURL.pathExtension.lowercased()) else { continue }
              if let values = try? fileURL.resourceValues(forKeys: [.isRegularFileKey]),
                 values.isRegularFile == true
              {
                let parentComponents = fileURL.standardizedFileURL.deletingLastPathComponent().pathComponents
                let relPath: [String]
                if parentComponents.count > baseComponents.count &&
                   Array(parentComponents.prefix(baseComponents.count)) == baseComponents
                {
                  relPath = Array(parentComponents.dropFirst(baseComponents.count))
                    .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                    .filter { !$0.isEmpty && !$0.hasPrefix(".") }
                } else {
                  relPath = []
                }
                entries.append((name: fileURL.lastPathComponent, relativePath: relPath, url: fileURL))
              }
            }
          }
          entries.sort { lhs, rhs in
            let lKey = (lhs.relativePath + [lhs.name]).joined(separator: "/").lowercased()
            let rKey = (rhs.relativePath + [rhs.name]).joined(separator: "/").lowercased()
            return lKey < rKey
          }
          let scopedRoots = granted ? [folderURL] : []
          let staged = self.replaceStagedImports(securityScopedRoots: scopedRoots, entries: entries)
          invoke.resolve([
            "folderName": folderName,
            "files": staged,
          ])
        }
      }
      self.activeFolderPickerDelegate = delegate
      picker.delegate = delegate
      presenter.present(picker, animated: true)
    }
  }

  @objc public func save_text_file(_ invoke: Invoke) {
    guard let args = try? invoke.parseArgs(SaveTextFileArgs.self) else {
      return invoke.reject("Failed to parse arguments")
    }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(args.filename)
    do {
      try args.content.write(to: url, atomically: true, encoding: .utf8)
    } catch {
      return invoke.reject("无法准备导出文件：\(error.localizedDescription)")
    }
    DispatchQueue.main.async { [weak self] in
      guard let controller = self?.webView?.window?.rootViewController else {
        return invoke.reject("View controller not available")
      }
      let activity = UIActivityViewController(activityItems: [url], applicationActivities: nil)
      if let popover = activity.popoverPresentationController {
        popover.sourceView = self?.webView
        popover.sourceRect = self?.webView?.bounds ?? .zero
      }
      activity.completionWithItemsHandler = { _, completed, _, _ in
        try? FileManager.default.removeItem(at: url)
        invoke.resolve(["saved": completed])
      }
      controller.present(activity, animated: true)
    }
  }

  @objc public func save_staged_file(_ invoke: Invoke) {
    guard let args = try? invoke.parseArgs(SaveStagedFileArgs.self) else {
      return invoke.reject("Failed to parse arguments")
    }
    let sourceURL = URL(fileURLWithPath: args.sourcePath)
    let destURL = FileManager.default.temporaryDirectory.appendingPathComponent(args.filename)
    do {
      if FileManager.default.fileExists(atPath: destURL.path) {
        try FileManager.default.removeItem(at: destURL)
      }
      try FileManager.default.moveItem(at: sourceURL, to: destURL)
    } catch {
      try? FileManager.default.removeItem(at: sourceURL)
      return invoke.reject("无法准备导出文件：\(error.localizedDescription)")
    }
    DispatchQueue.main.async { [weak self] in
      guard let controller = self?.webView?.window?.rootViewController else {
        try? FileManager.default.removeItem(at: destURL)
        return invoke.reject("View controller not available")
      }
      let activity = UIActivityViewController(activityItems: [destURL], applicationActivities: nil)
      if let popover = activity.popoverPresentationController {
        popover.sourceView = self?.webView
        popover.sourceRect = self?.webView?.bounds ?? .zero
      }
      activity.completionWithItemsHandler = { _, completed, _, _ in
        try? FileManager.default.removeItem(at: destURL)
        invoke.resolve(["saved": completed])
      }
      controller.present(activity, animated: true)
    }
  }
  /// WKWebView snapshot for the captured slide pipeline.
  /// When `cover` is true, keeps the snapshot natively on top of the WKWebView
  /// (zero JPEG/Base64/IPC/Canvas round trips) using GPU snapshotView with
  /// takeSnapshot fallback.
  @objc public func capture_webview_region(_ invoke: Invoke) {
    guard let args = try? invoke.parseArgs(CaptureWebviewRegionArgs.self) else {
      return invoke.reject("Failed to parse arguments")
    }
    let useCover = args.cover ?? false
    let prepareOnly = args.prepare ?? false
    DispatchQueue.main.async { [weak self] in
      guard let self, let webView = self.webView else {
        return invoke.reject("WebView not available")
      }
      let captureRect = CGRect(x: args.x, y: args.y, width: args.width, height: args.height)
      if useCover {
        if !prepareOnly, let warm = self.takePreparedSnapshot(matching: captureRect) {
          self.showCoverView(warm, rect: captureRect, in: webView)
          return invoke.resolve(["data": ""])
        }
        if let fast = self.makeFastSnapshot(webView: webView, rect: captureRect) {
          if prepareOnly {
            self.storePreparedSnapshot(fast, rect: captureRect)
          } else {
            self.clearPreparedSnapshot()
            self.showCoverView(fast, rect: captureRect, in: webView)
          }
          return invoke.resolve(["data": ""])
        }
        let config = WKSnapshotConfiguration()
        config.rect = captureRect
        webView.takeSnapshot(with: config) { [weak self] image, error in
          guard let self, let image else {
            return invoke.reject(error?.localizedDescription ?? "Snapshot failed")
          }
          let imageView = UIImageView(image: image)
          imageView.frame = CGRect(origin: .zero, size: captureRect.size)
          imageView.contentMode = .scaleToFill
          if prepareOnly {
            self.storePreparedSnapshot(imageView, rect: captureRect)
          } else {
            self.clearPreparedSnapshot()
            self.showCoverView(imageView, rect: captureRect, in: webView)
          }
          invoke.resolve(["data": ""])
        }
        return
      }
      let config = WKSnapshotConfiguration()
      config.rect = captureRect
      let scale = webView.window?.screen.scale ?? UIScreen.main.scale
      if scale > 2 {
        config.snapshotWidth = NSNumber(value: args.width * 2.0 / scale)
      }
      webView.takeSnapshot(with: config) { image, error in
        guard let image = image else {
          return invoke.reject(error?.localizedDescription ?? "Snapshot failed")
        }
        DispatchQueue.global(qos: .userInteractive).async {
          guard let data = image.jpegData(compressionQuality: 0.9) else {
            return invoke.reject("JPEG encoding failed")
          }
          invoke.resolve(["data": data.base64EncodedString()])
        }
      }
    }
  }

  @objc public func set_cover_progress(_ invoke: Invoke) {
    guard let args = try? invoke.parseArgs(CoverProgressArgs.self) else {
      return invoke.resolve()
    }
    DispatchQueue.main.async { [weak self] in
      guard let self, let sheet = self.coverSheet, let container = self.coverContainer, !container.isHidden else {
        return invoke.resolve()
      }
      let width = self.coverWidth
      let scale = max(1.0, self.currentScreen().scale)
      let snap: (CGFloat) -> CGFloat = { value in
        (value * scale).rounded() / scale
      }
      let progress = CGFloat(max(0.0, min(1.0, args.progress)))
      let rawShift = (args.forward ? -progress : progress) * width
      let durationMs = args.duration ?? 0
      let shift = durationMs <= 0 ? snap(rawShift) : rawShift
      self.updateCoverShadow(forward: args.forward)
      self.cancelCoverAnimator()
      sheet.layer.removeAllAnimations()
      if let rawFrom = args.fromProgress {
        let from = CGFloat(max(0.0, min(1.0, rawFrom)))
        let fromShift = snap((args.forward ? -from : from) * width)
        sheet.transform = CGAffineTransform(translationX: fromShift, y: 0)
      }
      if durationMs <= 0 {
        sheet.transform = CGAffineTransform(translationX: shift, y: 0)
        invoke.resolve()
      } else {
        let seconds = Double(min(durationMs, 450)) / 1000.0
        let (cp1, cp2) = Self.resolveCubicControlPoints(
          x1: args.controlX1,
          y1: args.controlY1,
          x2: args.controlX2,
          y2: args.controlY2
        )
        var finished = false
        let finish = { [weak self] in
          guard !finished else { return }
          finished = true
          self?.coverAnimator = nil
          self?.coverAnimatorCompletion = nil
          invoke.resolve()
        }
        let animator = UIViewPropertyAnimator(
          duration: seconds,
          controlPoint1: cp1,
          controlPoint2: cp2
        ) {
          sheet.transform = CGAffineTransform(translationX: shift, y: 0)
        }
        animator.isUserInteractionEnabled = true
        animator.addCompletion { _ in
          finish()
        }
        self.coverAnimator = animator
        self.coverAnimatorCompletion = finish
        animator.startAnimation()
      }
    }
  }

  @objc public func uncover_webview(_ invoke: Invoke) {
    DispatchQueue.main.async { [weak self] in
      self?.removeCoverView()
      self?.clearPreparedSnapshot()
      invoke.resolve()
    }
  }

  @objc public func probe_webview_ready(_ invoke: Invoke) {
    DispatchQueue.main.async {
      CATransaction.flush()
      DispatchQueue.main.async {
        invoke.resolve(["ready": true])
      }
    }
  }

  private func makeFastSnapshot(webView: WKWebView, rect: CGRect) -> UIView? {
    guard webView.window != nil, rect.width > 0, rect.height > 0 else { return nil }
    guard let snapshot = webView.snapshotView(afterScreenUpdates: false) else { return nil }
    let crop = UIView(frame: CGRect(origin: .zero, size: rect.size))
    crop.clipsToBounds = true
    crop.isUserInteractionEnabled = false
    snapshot.frame = CGRect(
      x: -rect.origin.x,
      y: -rect.origin.y,
      width: webView.bounds.width,
      height: webView.bounds.height
    )
    crop.addSubview(snapshot)
    return crop
  }

  private func storePreparedSnapshot(_ view: UIView, rect: CGRect) {
    preparedSnapshot?.removeFromSuperview()
    preparedSnapshot = view
    preparedRect = rect
  }

  private func takePreparedSnapshot(matching rect: CGRect) -> UIView? {
    guard let view = preparedSnapshot, let savedRect = preparedRect else { return nil }
    preparedSnapshot = nil
    preparedRect = nil
    if abs(savedRect.origin.x - rect.origin.x) > 1
      || abs(savedRect.origin.y - rect.origin.y) > 1
      || abs(savedRect.width - rect.width) > 1
      || abs(savedRect.height - rect.height) > 1
    {
      return nil
    }
    return view
  }

  private func clearPreparedSnapshot() {
    preparedSnapshot?.removeFromSuperview()
    preparedSnapshot = nil
    preparedRect = nil
  }

  private func showCoverView(_ content: UIView, rect: CGRect, in webView: WKWebView) {
    guard let host = webView.superview else { return }
    cancelCoverAnimator()
    let container: UIView
    if let existing = coverContainer, existing.superview === host {
      container = existing
    } else {
      coverContainer?.removeFromSuperview()
      let created = UIView()
      created.clipsToBounds = true
      created.isUserInteractionEnabled = false
      created.backgroundColor = .clear
      host.addSubview(created)
      coverContainer = created
      container = created
    }
    let frameInHost = CGRect(
      x: webView.frame.origin.x + rect.origin.x,
      y: webView.frame.origin.y + rect.origin.y,
      width: rect.width,
      height: rect.height
    )
    container.frame = frameInHost
    container.subviews.forEach { $0.removeFromSuperview() }

    let sheet = UIView(frame: CGRect(origin: .zero, size: rect.size))
    sheet.clipsToBounds = false
    sheet.isUserInteractionEnabled = false
    sheet.backgroundColor = .clear
    content.frame = CGRect(origin: .zero, size: rect.size)
    sheet.addSubview(content)

    let shadow = CAGradientLayer()
    shadow.frame = CGRect(x: rect.width, y: 0, width: 24, height: rect.height)
    shadow.colors = [UIColor.black.withAlphaComponent(0.32).cgColor, UIColor.clear.cgColor]
    shadow.startPoint = CGPoint(x: 0, y: 0.5)
    shadow.endPoint = CGPoint(x: 1, y: 0.5)
    sheet.layer.addSublayer(shadow)

    container.addSubview(sheet)
    container.isHidden = false
    host.bringSubviewToFront(container)

    coverSheet = sheet
    coverShadow = shadow
    coverShadowForward = true
    coverWidth = rect.width
  }

  private func updateCoverShadow(forward: Bool) {
    guard let shadow = coverShadow, coverShadowForward != forward else { return }
    coverShadowForward = forward
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    if forward {
      shadow.frame = CGRect(x: coverWidth, y: 0, width: 24, height: shadow.frame.height)
      shadow.startPoint = CGPoint(x: 0, y: 0.5)
      shadow.endPoint = CGPoint(x: 1, y: 0.5)
    } else {
      shadow.frame = CGRect(x: -24, y: 0, width: 24, height: shadow.frame.height)
      shadow.startPoint = CGPoint(x: 1, y: 0.5)
      shadow.endPoint = CGPoint(x: 0, y: 0.5)
    }
    CATransaction.commit()
  }

  private static func resolveCubicControlPoints(
    x1: Double?,
    y1: Double?,
    x2: Double?,
    y2: Double?
  ) -> (CGPoint, CGPoint) {
    guard
      let x1, let y1, let x2, let y2,
      x1.isFinite, y1.isFinite, x2.isFinite, y2.isFinite
    else {
      return (CGPoint(x: 0.22, y: 1.0), CGPoint(x: 0.36, y: 1.0))
    }
    let clampX: (Double) -> CGFloat = { CGFloat(max(0.01, min(0.99, $0))) }
    let clampY: (Double) -> CGFloat = { CGFloat(max(0.0, min(1.2, $0))) }
    return (
      CGPoint(x: clampX(x1), y: clampY(y1)),
      CGPoint(x: clampX(x2), y: clampY(y2))
    )
  }

  private func cancelCoverAnimator() {
    if let animator = coverAnimator {
      coverAnimator = nil
      animator.stopAnimation(true)
    }
    if let completion = coverAnimatorCompletion {
      coverAnimatorCompletion = nil
      completion()
    }
  }

  private func removeCoverView() {
    cancelCoverAnimator()
    coverSheet?.layer.removeAllAnimations()
    coverSheet?.removeFromSuperview()
    coverSheet = nil
    coverShadow = nil
    coverShadowForward = nil
    coverContainer?.isHidden = true
    coverWidth = 0
  }

  @objc public func check_mobile_update(_ invoke: Invoke) {
    guard let lookupURL = URL(string: "https://itunes.apple.com/lookup?id=6805425493") else {
      return invoke.resolve(updatePayload(state: "unavailable"))
    }
    let request = URLRequest(
      url: lookupURL,
      cachePolicy: .reloadRevalidatingCacheData,
      timeoutInterval: 15
    )
    URLSession.shared.dataTask(with: request) { [weak self] data, _, error in
      guard
        error == nil,
        let data,
        let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let results = object["results"] as? [[String: Any]],
        let result = results.first,
        let storeVersion = result["version"] as? String
      else {
        return invoke.resolve(self?.updatePayload(state: "unavailable") ?? [
          "platform": "ios",
          "state": "unavailable",
        ])
      }
      if let storeURL = result["trackViewUrl"] as? String, let url = URL(string: storeURL) {
        self?.appStoreURL = url
      }
      let currentVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0"
      let available = storeVersion.compare(currentVersion, options: .numeric) == .orderedDescending
      invoke.resolve(
        self?.updatePayload(
          state: available ? "available" : "idle",
          availableVersion: available ? storeVersion : nil
        ) ?? ["platform": "ios", "state": "unavailable"]
      )
    }.resume()
  }

  @objc public func start_mobile_update(_ invoke: Invoke) {
    openAppStore(invoke)
  }

  @objc public func complete_mobile_update(_ invoke: Invoke) {
    openAppStore(invoke)
  }

  @objc public func open_mobile_store(_ invoke: Invoke) {
    openAppStore(invoke)
  }

  @objc public func set_system_bars(_ invoke: Invoke) {
    guard let args = try? invoke.parseArgs(SetSystemBarsArgs.self) else {
      return invoke.reject("Invalid system bar arguments")
    }
    DispatchQueue.main.async { [weak self] in
      if let color = Self.parseHexColor(args.background) {
        self?.webView?.backgroundColor = color
        self?.webView?.scrollView.backgroundColor = color
        self?.webView?.window?.backgroundColor = color
      }
      invoke.resolve()
    }
  }

  @objc public func get_screen_brightness(_ invoke: Invoke) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        return invoke.resolve(["brightness": 0.5, "supported": false])
      }
      let effective = max(0.01, min(1.0, Double(self.currentScreen().brightness)))
      invoke.resolve([
        "brightness": effective,
        "supported": true,
      ])
    }
  }

  @objc public func set_screen_brightness(_ invoke: Invoke) {
    guard let args = try? invoke.parseArgs(SetScreenBrightnessArgs.self) else {
      return invoke.reject("Invalid brightness arguments")
    }
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        return invoke.resolve()
      }
      let screen = self.currentScreen()
      if let target = args.brightness, target.isFinite, target >= 0 {
        if self.activeCustomBrightness == nil {
          self.savedSystemBrightness = screen.brightness
        }
        let clamped = CGFloat(max(0.01, min(1.0, target)))
        self.activeCustomBrightness = clamped
        screen.brightness = clamped
      } else {
        self.activeCustomBrightness = nil
        if let saved = self.savedSystemBrightness {
          screen.brightness = saved
          self.savedSystemBrightness = nil
        }
      }
      invoke.resolve()
    }
  }

  @objc public func tts_list_voices(_ invoke: Invoke) {
    let voices = ttsManager.listVoices()
    invoke.resolve([
      "voices": voices,
      "supported": true,
    ])
  }

  @objc public func tts_speak(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TtsSpeakArgs.self)
    ttsManager.speak(args)
    invoke.resolve()
  }

  @objc public func tts_pause(_ invoke: Invoke) {
    ttsManager.pause()
    invoke.resolve()
  }

  @objc public func tts_resume(_ invoke: Invoke) {
    ttsManager.resume()
    invoke.resolve()
  }

  @objc public func tts_stop(_ invoke: Invoke) {
    ttsManager.stop()
    invoke.resolve()
  }

  @objc public func tts_update_metadata(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TtsMetadataArgs.self)
    ttsManager.updateMetadata(args)
    invoke.resolve()
  }

  @objc public func lookup_external_dictionary(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(LookupExternalDictionaryArgs.self)
    let word = args.word
      .trimmingCharacters(in: .whitespacesAndNewlines)
      .split(whereSeparator: { $0.isWhitespace })
      .joined(separator: " ")
    guard !word.isEmpty else {
      return invoke.reject("请选择要查询的词语")
    }
    let mode = args.mode?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? "system"
    if mode == "url" {
      let template = args.urlTemplate?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
      guard !template.isEmpty, template.contains("{word}") else {
        return invoke.reject("请先在阅读设置中填写词典 URL 模板（需包含 {word} 占位符）")
      }
      var allowed = CharacterSet.alphanumerics
      allowed.insert(charactersIn: "-._~")
      let encoded = word.addingPercentEncoding(withAllowedCharacters: allowed) ?? word
      let resolved = template.replacingOccurrences(of: "{word}", with: encoded)
      guard let url = URL(string: resolved),
            let scheme = url.scheme?.lowercased(),
            !["javascript", "data", "vbscript", "file", "content", "about", "blob", "intent", "android-app"].contains(scheme)
      else {
        return invoke.reject("不支持的词典 URL 协议")
      }
      DispatchQueue.main.async {
        UIApplication.shared.open(url, options: [:]) { opened in
          if opened {
            invoke.resolve(["launched": true, "provider": "url"])
          } else {
            invoke.reject("无法打开外部词典")
          }
        }
      }
      return
    }

    DispatchQueue.main.async { [weak self] in
      guard var presenter = self?.webView?.window?.rootViewController else {
        return invoke.reject("无法打开系统词典")
      }
      while let presented = presenter.presentedViewController { presenter = presented }
      let controller = UIReferenceLibraryViewController(term: word)
      presenter.present(controller, animated: true) {
        invoke.resolve(["launched": true, "provider": "system"])
      }
    }
  }

  private static func parseHexColor(_ raw: String) -> UIColor? {
    let hex = raw.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
    guard hex.count == 6, let value = UInt64(hex, radix: 16) else { return nil }
    let r = CGFloat((value >> 16) & 0xff) / 255.0
    let g = CGFloat((value >> 8) & 0xff) / 255.0
    let b = CGFloat(value & 0xff) / 255.0
    return UIColor(red: r, green: g, blue: b, alpha: 1.0)
  }

  private func openAppStore(_ invoke: Invoke) {
    DispatchQueue.main.async { [weak self] in
      guard let url = self?.appStoreURL else {
        return invoke.reject("App Store URL unavailable")
      }
      UIApplication.shared.open(url, options: [:]) { opened in
        if opened {
          invoke.resolve()
        } else {
          invoke.reject("无法打开 App Store")
        }
      }
    }
  }

  private func updatePayload(
    state: String,
    availableVersion: String? = nil
  ) -> [String: Any] {
    var payload: [String: Any] = [
      "platform": "ios",
      "state": state,
      "currentVersion": Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0",
    ]
    if let availableVersion {
      payload["availableVersion"] = availableVersion
    }
    return payload
  }
}

private final class MultiDocumentPickerDelegate: NSObject, UIDocumentPickerDelegate {
  private let completion: ([URL]) -> Void
  private var completed = false

  init(completion: @escaping ([URL]) -> Void) {
    self.completion = completion
  }

  private func finish(_ urls: [URL]) {
    guard !completed else { return }
    completed = true
    completion(urls)
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    finish(urls)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    finish([])
  }
}

private final class FolderPickerDelegate: NSObject, UIDocumentPickerDelegate {
  private let completion: (URL?) -> Void
  private var completed = false

  init(completion: @escaping (URL?) -> Void) {
    self.completion = completion
  }

  private func finish(_ url: URL?) {
    guard !completed else { return }
    completed = true
    completion(url)
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    finish(urls.first)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    finish(nil)
  }
}

@_cdecl("init_plugin_native_bridge")
func initPlugin() -> Plugin {
  return NativeBridgePlugin()
}
