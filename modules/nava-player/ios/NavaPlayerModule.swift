import ExpoModulesCore
import AVFoundation
import MediaPlayer
import UIKit

/// Native audio player for FairPlay-protected HLS streams (Nemzeti Archívum).
///
/// Playback goes through AVPlayer and the keys are requested from the same
/// license server the official web player uses. Because nothing is rendered
/// in a web view, Screen Time treats it as part of the (allowed) app.
public final class NavaPlayerModule: Module {
  private var player: AVPlayer?
  private var keySession: AVContentKeySession?
  private var keyDelegate: FairPlayKeyDelegate?
  private var timeObserver: Any?
  private var endObserver: NSObjectProtocol?
  private var statusObservation: NSKeyValueObservation?
  private var controlObservation: NSKeyValueObservation?
  private var nowPlaying: [String: Any] = [:]
  private var remoteCommandsSetUp = false

  public func definition() -> ModuleDefinition {
    Name("NavaPlayer")

    Events("onStatus", "onProgress", "onEnded", "onError", "onRemote")

    AsyncFunction("load") { (url: String, certificateUrl: String, licenseUrl: String, title: String, artist: String, artworkUrl: String?) in
      try self.load(url: url, certificateUrl: certificateUrl, licenseUrl: licenseUrl,
                    title: title, artist: artist, artworkUrl: artworkUrl)
    }.runOnQueue(.main)

    AsyncFunction("play") {
      self.player?.play()
      self.updateNowPlayingTime()
    }.runOnQueue(.main)

    AsyncFunction("pause") {
      self.player?.pause()
      self.updateNowPlayingTime()
    }.runOnQueue(.main)

    AsyncFunction("seekTo") { (seconds: Double) in
      let t = CMTime(seconds: max(0, seconds), preferredTimescale: 600)
      self.player?.seek(to: t) { _ in self.updateNowPlayingTime() }
    }.runOnQueue(.main)

    AsyncFunction("stop") {
      self.teardown()
      MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }.runOnQueue(.main)

    OnDestroy {
      DispatchQueue.main.async { self.teardown() }
    }
  }

  // MARK: - Loading

  private func load(url: String, certificateUrl: String, licenseUrl: String,
                    title: String, artist: String, artworkUrl: String?) throws {
    guard let streamURL = URL(string: url),
          let certURL = URL(string: certificateUrl),
          let licURL = URL(string: licenseUrl) else {
      throw Exception(name: "BadURL", description: "Invalid stream, certificate or license URL")
    }
    teardown()

    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .spokenAudio, options: [])
    try? session.setActive(true)

    let asset = AVURLAsset(url: streamURL)
    let delegate = FairPlayKeyDelegate(certificateURL: certURL, licenseURL: licURL) { [weak self] message in
      DispatchQueue.main.async { self?.sendEvent("onError", ["message": message]) }
    }
    let keySession = AVContentKeySession(keySystem: .fairPlayStreaming)
    keySession.setDelegate(delegate, queue: delegate.queue)
    keySession.addContentKeyRecipient(asset)
    self.keyDelegate = delegate
    self.keySession = keySession

    let item = AVPlayerItem(asset: asset)
    let player = AVPlayer(playerItem: item)
    player.automaticallyWaitsToMinimizeStalling = true
    self.player = player

    statusObservation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
      DispatchQueue.main.async {
        guard let self else { return }
        if item.status == .failed {
          self.sendEvent("onError", ["message": item.error?.localizedDescription ?? "Playback failed"])
        } else if item.status == .readyToPlay {
          self.updateNowPlayingTime()
        }
      }
    }
    controlObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self] p, _ in
      DispatchQueue.main.async {
        guard let self else { return }
        let state: String
        switch p.timeControlStatus {
        case .playing: state = "playing"
        case .paused: state = "paused"
        default: state = "loading"
        }
        self.sendEvent("onStatus", ["state": state])
        self.updateNowPlayingTime()
      }
    }
    timeObserver = player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 0.5, preferredTimescale: 600),
                                                  queue: .main) { [weak self] time in
      guard let self, let item = self.player?.currentItem else { return }
      let dur = item.duration.seconds
      self.sendEvent("onProgress", [
        "position": time.seconds.isFinite ? time.seconds : 0,
        "duration": dur.isFinite ? dur : 0,
      ])
    }
    endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime,
                                                         object: item, queue: .main) { [weak self] _ in
      self?.sendEvent("onEnded", [:])
    }

    setUpRemoteCommands()
    nowPlaying = [
      MPMediaItemPropertyTitle: title,
      MPMediaItemPropertyArtist: artist,
      MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
    ]
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlaying
    if let artworkUrl, let artURL = URL(string: artworkUrl) {
      loadArtwork(artURL)
    }

    player.play()
  }

  private func teardown() {
    if let timeObserver, let player { player.removeTimeObserver(timeObserver) }
    timeObserver = nil
    if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
    endObserver = nil
    statusObservation?.invalidate(); statusObservation = nil
    controlObservation?.invalidate(); controlObservation = nil
    player?.pause()
    player?.replaceCurrentItem(with: nil)
    player = nil
    keySession = nil
    keyDelegate = nil
  }

  // MARK: - Lock screen / Control Center

  private func setUpRemoteCommands() {
    guard !remoteCommandsSetUp else { return }
    remoteCommandsSetUp = true
    let center = MPRemoteCommandCenter.shared()
    center.playCommand.addTarget { [weak self] _ in
      self?.player?.play(); self?.updateNowPlayingTime(); return .success
    }
    center.pauseCommand.addTarget { [weak self] _ in
      self?.player?.pause(); self?.updateNowPlayingTime(); return .success
    }
    center.togglePlayPauseCommand.addTarget { [weak self] _ in
      guard let p = self?.player else { return .commandFailed }
      if p.timeControlStatus == .paused { p.play() } else { p.pause() }
      self?.updateNowPlayingTime(); return .success
    }
    center.nextTrackCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemote", ["action": "next"]); return .success
    }
    center.previousTrackCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemote", ["action": "previous"]); return .success
    }
    center.changePlaybackPositionCommand.addTarget { [weak self] event in
      guard let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
      self?.player?.seek(to: CMTime(seconds: e.positionTime, preferredTimescale: 600)) { _ in
        self?.updateNowPlayingTime()
      }
      return .success
    }
  }

  private func updateNowPlayingTime() {
    guard let player, let item = player.currentItem else { return }
    let dur = item.duration.seconds
    if dur.isFinite { nowPlaying[MPMediaItemPropertyPlaybackDuration] = dur }
    let pos = player.currentTime().seconds
    nowPlaying[MPNowPlayingInfoPropertyElapsedPlaybackTime] = pos.isFinite ? pos : 0
    nowPlaying[MPNowPlayingInfoPropertyPlaybackRate] = player.timeControlStatus == .playing ? 1.0 : 0.0
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlaying
  }

  private func loadArtwork(_ url: URL) {
    URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
      guard let data, let image = UIImage(data: data) else { return }
      DispatchQueue.main.async {
        guard let self else { return }
        self.nowPlaying[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = self.nowPlaying
      }
    }.resume()
  }
}

// MARK: - FairPlay key delivery

/// KeyOS-style license exchange, mirroring the official web player:
/// POST "spc=<base64 SPC>&assetId=<key id from skd://>" → base64 CKC.
final class FairPlayKeyDelegate: NSObject, AVContentKeySessionDelegate {
  let queue = DispatchQueue(label: "hu.nbrt.mesedoboz.fairplay")
  private let certificateURL: URL
  private let licenseURL: URL
  private let onError: (String) -> Void
  private var certificate: Data?

  init(certificateURL: URL, licenseURL: URL, onError: @escaping (String) -> Void) {
    self.certificateURL = certificateURL
    self.licenseURL = licenseURL
    self.onError = onError
  }

  func contentKeySession(_ session: AVContentKeySession, didProvide keyRequest: AVContentKeyRequest) {
    handle(keyRequest)
  }

  func contentKeySession(_ session: AVContentKeySession, didProvideRenewingContentKeyRequest keyRequest: AVContentKeyRequest) {
    handle(keyRequest)
  }

  func contentKeySession(_ session: AVContentKeySession, contentKeyRequest keyRequest: AVContentKeyRequest, didFailWithError err: Error) {
    onError("Key request failed: \(err.localizedDescription)")
  }

  private func handle(_ keyRequest: AVContentKeyRequest) {
    guard let identifier = keyRequest.identifier as? String, identifier.hasPrefix("skd://") else {
      fail(keyRequest, "Unexpected key identifier")
      return
    }
    // Same as the web player: the asset id is the first 32 chars after skd://
    let assetId = String(identifier.dropFirst("skd://".count).prefix(32))
    guard let assetIdData = assetId.data(using: .utf8) else {
      fail(keyRequest, "Bad asset id")
      return
    }

    fetchCertificate { [weak self] cert in
      guard let self else { return }
      guard let cert else {
        self.fail(keyRequest, "Could not download the FairPlay certificate")
        return
      }
      keyRequest.makeStreamingContentKeyRequestData(forApp: cert, contentIdentifier: assetIdData, options: nil) { spc, error in
        guard let spc else {
          self.fail(keyRequest, "SPC error: \(error?.localizedDescription ?? "unknown")")
          return
        }
        self.requestLicense(spc: spc, assetId: assetId) { ckc, message in
          guard let ckc else {
            self.fail(keyRequest, message ?? "License request failed")
            return
          }
          let response = AVContentKeyResponse(fairPlayStreamingKeyResponseData: ckc)
          keyRequest.processContentKeyResponse(response)
        }
      }
    }
  }

  private func fetchCertificate(_ done: @escaping (Data?) -> Void) {
    if let certificate { done(certificate); return }
    URLSession.shared.dataTask(with: certificateURL) { [weak self] data, response, _ in
      let ok = ((response as? HTTPURLResponse)?.statusCode ?? 0) == 200
      let cert = ok ? data : nil
      self?.queue.async {
        self?.certificate = cert
        done(cert)
      }
    }.resume()
  }

  private func requestLicense(spc: Data, assetId: String, _ done: @escaping (Data?, String?) -> Void) {
    var req = URLRequest(url: licenseURL)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.httpBody = "spc=\(spc.base64EncodedString())&assetId=\(assetId)".data(using: .utf8)
    URLSession.shared.dataTask(with: req) { [weak self] data, response, error in
      self?.queue.async {
        guard let data, error == nil else {
          done(nil, "License network error: \(error?.localizedDescription ?? "no data")")
          return
        }
        let text = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if text.hasPrefix("{") {
          done(nil, "License server: \(text.prefix(200))")
          return
        }
        guard let ckc = Data(base64Encoded: text, options: .ignoreUnknownCharacters), !ckc.isEmpty else {
          let status = (response as? HTTPURLResponse)?.statusCode ?? 0
          done(nil, "Unexpected license response (HTTP \(status))")
          return
        }
        done(ckc, nil)
      }
    }.resume()
  }

  private func fail(_ keyRequest: AVContentKeyRequest, _ message: String) {
    keyRequest.processContentKeyResponseError(NSError(domain: "NavaPlayer", code: 1,
                                                      userInfo: [NSLocalizedDescriptionKey: message]))
    onError(message)
  }
}
