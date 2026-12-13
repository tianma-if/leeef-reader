import AVFoundation
import Foundation
import MediaPlayer
import Tauri
import UIKit

final class TtsSpeakArgs: Decodable {
  let utteranceId: String
  let text: String
  let lang: String?
  let voiceId: String?
  let rate: Double
  let queue: Bool?
  let title: String?
  let subtitle: String?
  let author: String?
}

final class TtsMetadataArgs: Decodable {
  let title: String?
  let subtitle: String?
  let author: String?
  let playing: Bool?
  let rate: Double?
}

final class NativeTtsManager: NSObject, AVSpeechSynthesizerDelegate {
  private let synthesizer = AVSpeechSynthesizer()
  private let emitEvent: (JSObject) -> Void

  private var utteranceIds: [ObjectIdentifier: String] = [:]
  private var activeUtteranceId: String?
  private var isSpeakingOrPaused = false
  private var isPaused = false
  private var interruptedWhilePlaying = false
  private var currentTitle: String?
  private var currentSubtitle: String?
  private var currentAuthor: String?
  private var currentRate: Double = 1.0

  private var audioSessionActive = false
  private var remoteCommandsConfigured = false
  private var remoteTargets: [(MPRemoteCommand, Any)] = []
  private var notificationObservers: [NSObjectProtocol] = []

  init(emitEvent: @escaping (JSObject) -> Void) {
    self.emitEvent = emitEvent
    super.init()
    synthesizer.delegate = self
    registerAudioObservers()
  }

  deinit {
    for observer in notificationObservers {
      NotificationCenter.default.removeObserver(observer)
    }
    teardownRemoteCommands()
    deactivateAudioSession()
  }

  func listVoices() -> [[String: Any]] {
    let voices = AVSpeechSynthesisVoice.speechVoices()
    return voices.map { voice in
      var item: [String: Any] = [
        "id": voice.identifier,
        "name": voice.name,
        "lang": voice.language,
        "local": true,
      ]
      if #available(iOS 16.0, *) {
        switch voice.quality {
        case .premium:
          item["quality"] = "premium"
        case .enhanced:
          item["quality"] = "enhanced"
        default:
          item["quality"] = "default"
        }
      } else {
        item["quality"] = voice.quality == .enhanced ? "enhanced" : "default"
      }
      return item
    }
  }

  func speak(_ args: TtsSpeakArgs) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      let text = args.text.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !text.isEmpty else {
        self.emitEvent([
          "type": "finish",
          "utteranceId": args.utteranceId,
        ])
        return
      }

      self.activateAudioSession()
      self.configureRemoteCommandsIfNeeded()

      if let title = args.title { self.currentTitle = title }
      if let subtitle = args.subtitle { self.currentSubtitle = subtitle }
      if let author = args.author { self.currentAuthor = author }
      self.currentRate = args.rate.isFinite ? max(0.5, min(2.0, args.rate)) : 1.0

      if !(args.queue ?? false) {
        if self.synthesizer.isSpeaking || self.synthesizer.isPaused {
          self.synthesizer.stopSpeaking(at: .immediate)
        }
        self.utteranceIds.removeAll()
        self.activeUtteranceId = nil
      }

      let utterance = AVSpeechUtterance(string: text)
      utterance.rate = Self.mapRate(self.currentRate)
      utterance.pitchMultiplier = 1.0
      utterance.preUtteranceDelay = 0.0
      utterance.postUtteranceDelay = 0.04

      if let voiceId = args.voiceId, !voiceId.isEmpty,
        let explicit = AVSpeechSynthesisVoice(identifier: voiceId)
      {
        utterance.voice = explicit
      } else if let lang = args.lang, !lang.isEmpty,
        let byLang = AVSpeechSynthesisVoice(language: lang)
      {
        utterance.voice = byLang
      }

      self.utteranceIds[ObjectIdentifier(utterance)] = args.utteranceId
      self.isSpeakingOrPaused = true
      self.isPaused = false
      self.interruptedWhilePlaying = false
      self.updateNowPlaying(playing: true)
      self.synthesizer.speak(utterance)
    }
  }

  func pause() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      if self.synthesizer.isSpeaking && !self.synthesizer.isPaused {
        self.synthesizer.pauseSpeaking(at: .immediate)
      }
      self.isPaused = true
      self.updateNowPlaying(playing: false)
    }
  }

  func resume() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.activateAudioSession()
      if self.synthesizer.isPaused {
        self.synthesizer.continueSpeaking()
      }
      self.isPaused = false
      self.updateNowPlaying(playing: true)
    }
  }

  func stop() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.utteranceIds.removeAll()
      self.activeUtteranceId = nil
      self.isSpeakingOrPaused = false
      self.isPaused = false
      self.interruptedWhilePlaying = false
      if self.synthesizer.isSpeaking || self.synthesizer.isPaused {
        self.synthesizer.stopSpeaking(at: .immediate)
      }
      self.clearNowPlaying()
      self.teardownRemoteCommands()
      self.deactivateAudioSession()
    }
  }

  func updateMetadata(_ args: TtsMetadataArgs) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      if let title = args.title { self.currentTitle = title }
      if let subtitle = args.subtitle { self.currentSubtitle = subtitle }
      if let author = args.author { self.currentAuthor = author }
      if let rate = args.rate, rate.isFinite {
        self.currentRate = max(0.5, min(2.0, rate))
      }
      let playing = args.playing ?? (self.isSpeakingOrPaused && !self.isPaused)
      if self.isSpeakingOrPaused {
        self.updateNowPlaying(playing: playing)
      }
    }
  }

  // MARK: - AVSpeechSynthesizerDelegate

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didStart utterance: AVSpeechUtterance
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      guard let id = self.utteranceIds[ObjectIdentifier(utterance)] else { return }
      self.activeUtteranceId = id
      self.isSpeakingOrPaused = true
      self.isPaused = false
      self.updateNowPlaying(playing: true)
      self.emitEvent([
        "type": "start",
        "utteranceId": id,
      ])
    }
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didFinish utterance: AVSpeechUtterance
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      guard let id = self.utteranceIds.removeValue(forKey: ObjectIdentifier(utterance)) else {
        return
      }
      if self.activeUtteranceId == id {
        self.activeUtteranceId = nil
      }
      self.emitEvent([
        "type": "finish",
        "utteranceId": id,
      ])
    }
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didCancel utterance: AVSpeechUtterance
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      guard let id = self.utteranceIds.removeValue(forKey: ObjectIdentifier(utterance)) else {
        return
      }
      if self.activeUtteranceId == id {
        self.activeUtteranceId = nil
      }
      self.emitEvent([
        "type": "cancel",
        "utteranceId": id,
      ])
    }
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didPause utterance: AVSpeechUtterance
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.isPaused = true
      self.updateNowPlaying(playing: false)
      var payload: JSObject = ["type": "pause"]
      if let id = self.utteranceIds[ObjectIdentifier(utterance)] ?? self.activeUtteranceId {
        payload["utteranceId"] = id
      }
      self.emitEvent(payload)
    }
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didContinue utterance: AVSpeechUtterance
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.isPaused = false
      self.updateNowPlaying(playing: true)
      var payload: JSObject = ["type": "resume"]
      if let id = self.utteranceIds[ObjectIdentifier(utterance)] ?? self.activeUtteranceId {
        payload["utteranceId"] = id
      }
      self.emitEvent(payload)
    }
  }

  // MARK: - Audio Session & Remote Controls

  private func activateAudioSession() {
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .spokenAudio, options: [])
      try session.setActive(true, options: [])
      audioSessionActive = true
    } catch {
      NSLog("[LeeefTTS] Failed to activate AVAudioSession: %@", error.localizedDescription)
    }
  }

  private func deactivateAudioSession() {
    guard audioSessionActive else { return }
    audioSessionActive = false
    let session = AVAudioSession.sharedInstance()
    try? session.setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func registerAudioObservers() {
    let center = NotificationCenter.default
    let interruption = center.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance(),
      queue: .main
    ) { [weak self] notification in
      self?.handleAudioInterruption(notification)
    }
    let routeChange = center.addObserver(
      forName: AVAudioSession.routeChangeNotification,
      object: AVAudioSession.sharedInstance(),
      queue: .main
    ) { [weak self] notification in
      self?.handleRouteChange(notification)
    }
    notificationObservers = [interruption, routeChange]
  }

  private func handleAudioInterruption(_ notification: Notification) {
    guard let info = notification.userInfo,
      let rawType = info[AVAudioSessionInterruptionTypeKey] as? UInt,
      let type = AVAudioSession.InterruptionType(rawValue: rawType)
    else { return }

    switch type {
    case .began:
      if isSpeakingOrPaused && !isPaused {
        interruptedWhilePlaying = true
        synthesizer.pauseSpeaking(at: .immediate)
        isPaused = true
        updateNowPlaying(playing: false)
        emitEvent(["type": "remotePause"])
      }
    case .ended:
      let rawOptions = info[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
      let options = AVAudioSession.InterruptionOptions(rawValue: rawOptions)
      if interruptedWhilePlaying && options.contains(.shouldResume) {
        interruptedWhilePlaying = false
        emitEvent(["type": "remotePlay"])
      } else {
        interruptedWhilePlaying = false
      }
    @unknown default:
      break
    }
  }

  private func handleRouteChange(_ notification: Notification) {
    guard let info = notification.userInfo,
      let rawReason = info[AVAudioSessionRouteChangeReasonKey] as? UInt,
      let reason = AVAudioSession.RouteChangeReason(rawValue: rawReason)
    else { return }

    if reason == .oldDeviceUnavailable && isSpeakingOrPaused && !isPaused {
      synthesizer.pauseSpeaking(at: .immediate)
      isPaused = true
      updateNowPlaying(playing: false)
      emitEvent(["type": "remotePause"])
    }
  }

  private func configureRemoteCommandsIfNeeded() {
    guard !remoteCommandsConfigured else { return }
    remoteCommandsConfigured = true
    let center = MPRemoteCommandCenter.shared()

    func bind(_ command: MPRemoteCommand, eventType: String) {
      command.isEnabled = true
      let target = command.addTarget { [weak self] _ in
        self?.emitEvent(["type": eventType])
        return .success
      }
      remoteTargets.append((command, target))
    }

    bind(center.playCommand, eventType: "remotePlay")
    bind(center.pauseCommand, eventType: "remotePause")
    bind(center.togglePlayPauseCommand, eventType: "remoteToggle")
    bind(center.nextTrackCommand, eventType: "remoteNext")
    bind(center.previousTrackCommand, eventType: "remotePrev")
    bind(center.stopCommand, eventType: "remoteStop")
  }

  private func teardownRemoteCommands() {
    guard remoteCommandsConfigured else { return }
    remoteCommandsConfigured = false
    for (command, target) in remoteTargets {
      command.removeTarget(target)
      command.isEnabled = false
    }
    remoteTargets.removeAll()
  }

  private func updateNowPlaying(playing: Bool) {
    var info: [String: Any] = [
      MPMediaItemPropertyTitle: (currentTitle?.isEmpty == false ? currentTitle! : "Leeef Reader"),
      MPNowPlayingInfoPropertyPlaybackRate: playing ? currentRate : 0.0,
      MPNowPlayingInfoPropertyDefaultPlaybackRate: currentRate,
      MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
    ]
    if let subtitle = currentSubtitle, !subtitle.isEmpty {
      info[MPMediaItemPropertyArtist] = subtitle
    } else if let author = currentAuthor, !author.isEmpty {
      info[MPMediaItemPropertyArtist] = author
    }
    if let author = currentAuthor, !author.isEmpty,
      let subtitle = currentSubtitle, !subtitle.isEmpty
    {
      info[MPMediaItemPropertyAlbumTitle] = author
    }
    let center = MPNowPlayingInfoCenter.default()
    center.nowPlayingInfo = info
    center.playbackState = playing ? .playing : .paused
  }

  private func clearNowPlaying() {
    let center = MPNowPlayingInfoCenter.default()
    center.nowPlayingInfo = nil
    center.playbackState = .stopped
  }

  private static func mapRate(_ rate: Double) -> Float {
    let clamped = max(0.5, min(2.0, rate))
    let raw: Float
    if clamped <= 1.0 {
      raw = AVSpeechUtteranceDefaultSpeechRate * Float(0.5 + 0.5 * clamped)
    } else {
      raw = AVSpeechUtteranceDefaultSpeechRate + Float((clamped - 1.0) * 0.16)
    }
    return max(
      AVSpeechUtteranceMinimumSpeechRate,
      min(AVSpeechUtteranceMaximumSpeechRate, raw)
    )
  }
}
