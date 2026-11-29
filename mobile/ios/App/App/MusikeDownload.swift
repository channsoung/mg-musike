import Capacitor
import Foundation

/// Saves files into the app's Documents folder for offline playback (web/src/native/downloads.ts). The iPhone twin of
/// Android's MusikeDownloadPlugin.java: the same commands and "progress" events, so the JavaScript is shared.
///
/// YouTube's audio comes in pieces: googlevideo slows down one long request for a whole file, so a "ranged" download
/// asks for 1 MB at a time with its own range parameter, appending each piece to a ".part" file. A download that stops
/// (no network, an expired link) resumes from the bytes already there the next time it is asked for, and the finished
/// file replaces the ".part" in one step, so a half-written file never counts as downloaded.
///
/// Documents is where Capacitor's Filesystem plugin keeps Directory.Data, so the paths match the JavaScript's.
@objc(MusikeDownloadPlugin)
public class MusikeDownloadPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MusikeDownloadPlugin"
    public let jsName = "MusikeDownload"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "download", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
    ]

    private static let chunk: Int64 = 1_048_576
    private static let tries = 4
    /// What the native player sends too (MusikeAudio.swift), for links resolved by MusikeYouTube.swift.
    private static let userAgent = "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)"

    private let state = DownloadState()

    private enum Failure: Error {
        case http(Int)
        case cancelled
        case empty
    }

    @objc func download(_ call: CAPPluginCall) {
        guard let id = call.getString("id"),
              let link = call.getString("url"),
              let path = call.getString("path"),
              !path.contains(".."),
              let url = URL(string: link),
              let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
        else {
            call.reject("id, url and a path inside the app's storage are required")
            return
        }
        let ranged = call.getBool("ranged") ?? false
        let target = documents.appendingPathComponent(path)
        let part = URL(fileURLWithPath: target.path + ".part")

        Task {
            await state.start(id)
            do {
                try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                if ranged {
                    try await fetchRanged(id: id, url: url, part: part)
                } else {
                    try await fetchWhole(id: id, url: url, part: part)
                }
                if FileManager.default.fileExists(atPath: target.path) {
                    try FileManager.default.removeItem(at: target)
                }
                try FileManager.default.moveItem(at: part, to: target)
                // Kept on the phone, but out of iCloud backups: they can always be downloaded again.
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                var saved = target
                try? saved.setResourceValues(values)
                call.resolve(["size": Self.size(of: target)])
            } catch Failure.http(let status) {
                call.reject("HTTP \(status)", "HTTP_\(status)")
            } catch Failure.cancelled {
                // Paused: the bytes so far stay, and the next download of this file carries on from them.
                if await state.wasPaused(id) {
                    call.reject("Paused", "PAUSED")
                } else {
                    try? FileManager.default.removeItem(at: part)
                    call.reject("Cancelled", "CANCELLED")
                }
            } catch {
                call.reject(error.localizedDescription, "IO")
            }
            await state.finish(id)
        }
    }

    /// Stops a download. With keep: true it's a pause (the partial file stays, to resume); otherwise it's discarded.
    @objc func cancel(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        let keep = call.getBool("keep") ?? false
        Task {
            await state.cancel(id, keep: keep)
            call.resolve()
        }
    }

    // MARK: - Fetching

    private func fetchRanged(id: String, url: URL, part: URL) async throws {
        let total = Self.totalOf(url)
        var done = Self.size(of: part)
        if total > 0, done > total {
            try? FileManager.default.removeItem(at: part)
            done = 0
        }
        if !FileManager.default.fileExists(atPath: part.path) {
            FileManager.default.createFile(atPath: part.path, contents: nil)
        }
        while total < 0 || done < total {
            var end = done + Self.chunk - 1
            if total > 0 { end = min(end, total - 1) }
            let data = try await fetchChunk(id: id, url: Self.withRange(url, from: done, to: end))
            try Self.append(data, to: part)
            done += Int64(data.count)
            notifyListeners("progress", data: ["id": id, "done": done, "total": total])
            // Without a known size, a short (or empty) piece is the last one.
            if total < 0, Int64(data.count) < Self.chunk { break }
            if data.isEmpty { throw Failure.empty }
        }
    }

    /// One piece. Network errors are retried; HTTP errors (an expired link) are not: the JavaScript gets a fresh link.
    private func fetchChunk(id: String, url: URL) async throws -> Data {
        var last: Error = Failure.empty
        for attempt in 0..<Self.tries {
            if await state.isCancelled(id) { throw Failure.cancelled }
            do {
                return try await get(url)
            } catch let failure as Failure {
                throw failure
            } catch {
                last = error
                try await Task.sleep(nanoseconds: UInt64(attempt + 1) * 1_000_000_000)
            }
        }
        throw last
    }

    private func fetchWhole(id: String, url: URL, part: URL) async throws {
        if await state.isCancelled(id) { throw Failure.cancelled }
        let data = try await get(url)
        try data.write(to: part, options: .atomic)
    }

    private func get(_ url: URL) async throws -> Data {
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.setValue(Self.userAgent, forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw Failure.http(status) }
        return data
    }

    // MARK: - Helpers

    /// The whole size, from googlevideo's own "clen" parameter; -1 when the link doesn't say.
    private static func totalOf(_ url: URL) -> Int64 {
        let value = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "clen" }?.value
        return value.flatMap { Int64($0) } ?? -1
    }

    private static func withRange(_ url: URL, from: Int64, to: Int64) -> URL {
        let link = url.absoluteString
        return URL(string: link + (link.contains("?") ? "&" : "?") + "range=\(from)-\(to)") ?? url
    }

    private static func append(_ data: Data, to file: URL) throws {
        let handle = try FileHandle(forWritingTo: file)
        defer { try? handle.close() }
        handle.seekToEndOfFile()
        handle.write(data)
    }

    private static func size(of file: URL) -> Int64 {
        let attributes = try? FileManager.default.attributesOfItem(atPath: file.path)
        return (attributes?[.size] as? NSNumber)?.int64Value ?? 0
    }
}

/// Which downloads were cancelled, shared safely between the requests running at the same time.
private actor DownloadState {
    private var cancelled = Set<String>()
    /// Stopped to be resumed later: their partial files stay.
    private var paused = Set<String>()

    func start(_ id: String) {
        cancelled.remove(id)
        paused.remove(id)
    }
    func cancel(_ id: String, keep: Bool) {
        cancelled.insert(id)
        if keep { paused.insert(id) } else { paused.remove(id) }
    }
    func finish(_ id: String) {
        cancelled.remove(id)
        paused.remove(id)
    }
    func isCancelled(_ id: String) -> Bool { cancelled.contains(id) }
    func wasPaused(_ id: String) -> Bool { paused.contains(id) }
}
