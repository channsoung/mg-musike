import AVFoundation
import AVKit
import UIKit
import WebKit

/// "Show video" on the iPhone: the video itself, full screen, in Apple's own player.
///
/// On Android the picture is laid over the sound inside the web view, but on iOS the web view's media stack is cut
/// off by YouTube after a few hundred kilobytes, and a video starting there can take the audio session away from the
/// native audio player. Instead, YouTube's HLS stream (picture and sound together, quality chosen by the player as
/// the connection allows) plays in AVPlayerViewController: full screen, with picture in picture.
///
/// The web app asks with `musikeVideo` {cmd: "open", id, at, lang, region} after pausing its audio, and gets
/// `window.__musikeVideoClosed(position)` back when the video is closed, so the audio carries on from there.
final class MusikeVideo: NSObject, WKScriptMessageHandler, AVPlayerViewControllerDelegate {
    private weak var webView: WKWebView?
    private let youtube: MusikeYouTube
    private var controller: VideoController?
    private var player: AVPlayer?
    private var inPictureInPicture = false

    init(youtube: MusikeYouTube) {
        self.youtube = youtube
        super.init()
    }

    func attach(_ webView: WKWebView?) {
        self.webView = webView
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "musikeVideo",
              let body = message.body as? [String: Any],
              body["cmd"] as? String == "open",
              let id = body["id"] as? String
        else { return }
        let at = (body["at"] as? NSNumber)?.doubleValue ?? 0
        youtube.hlsURL(
            videoId: id,
            lang: body["lang"] as? String ?? "en",
            region: body["region"] as? String ?? "US"
        ) { [weak self] link in
            DispatchQueue.main.async {
                guard let self else { return }
                guard let link, let url = URL(string: link) else {
                    self.closed(at: at, failed: true)
                    return
                }
                self.present(url, at: at)
            }
        }
    }

    // MARK: - Showing it

    private func present(_ url: URL, at: Double) {
        tearDown()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)

        let player = AVPlayer(url: url)
        let controller = VideoController()
        controller.player = player
        controller.delegate = self
        controller.allowsPictureInPicturePlayback = true
        controller.canStartPictureInPictureAutomaticallyFromInline = true
        controller.onGone = { [weak self] in self?.controllerGone() }
        self.player = player
        self.controller = controller

        if at > 1 {
            player.seek(to: CMTime(seconds: at, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
        }
        guard let host = Self.topController(from: webView?.window?.rootViewController) else {
            closed(at: at, failed: true)
            return
        }
        host.present(controller, animated: true) { player.play() }
    }

    /// The full-screen player went away: done, unless it only made way for picture in picture.
    private func controllerGone() {
        guard !inPictureInPicture else { return }
        finish()
    }

    private func finish() {
        let position = player.map { CMTimeGetSeconds($0.currentTime()) } ?? 0
        tearDown()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        closed(at: position.isFinite ? position : 0, failed: false)
    }

    private func tearDown() {
        player?.pause()
        player = nil
        controller?.onGone = nil
        controller = nil
        inPictureInPicture = false
    }

    private func closed(at position: Double, failed: Bool) {
        webView?.evaluateJavaScript("window.__musikeVideoClosed && window.__musikeVideoClosed(\(position), \(failed))")
    }

    private static func topController(from root: UIViewController?) -> UIViewController? {
        var top = root
        while let presented = top?.presentedViewController { top = presented }
        return top
    }

    // MARK: - Picture in picture

    func playerViewControllerWillStartPictureInPicture(_ playerViewController: AVPlayerViewController) {
        inPictureInPicture = true
    }

    func playerViewControllerDidStopPictureInPicture(_ playerViewController: AVPlayerViewController) {
        inPictureInPicture = false
        // Closed from the floating window (not brought back to full screen): the audio takes over again.
        if controller?.presentingViewController == nil { finish() }
    }

    func playerViewController(
        _ playerViewController: AVPlayerViewController,
        restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void
    ) {
        guard let controller, controller.presentingViewController == nil,
              let host = Self.topController(from: webView?.window?.rootViewController)
        else {
            completionHandler(true)
            return
        }
        host.present(controller, animated: true) { completionHandler(true) }
    }
}

/// Apple's player, telling when it has been dismissed (swiped down or closed with its ✕).
private final class VideoController: AVPlayerViewController {
    var onGone: (() -> Void)?

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || presentingViewController == nil { onGone?() }
    }
}
