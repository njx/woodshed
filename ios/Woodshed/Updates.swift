import CryptoKit
import Foundation

// Newer versions of the web app, fetched from the site it's published at, so it doesn't take a rebuild.
// One is used once all of it is here and every file's checksum is right, from the next time the page
// loads. If it doesn't start, it's given up, and the last one that did is used again. The version in the
// app itself (`web`, see build-web.sh) is there from the first launch, and whatever happens.
//
// What's fetched runs with everything the page has (the data, the keys), so it comes only from there,
// over HTTPS: the same trust as opening the web app.
@MainActor
final class Updates {
    nonisolated static let site = URL(string: "https://njx.github.io/woodshed/")!

    /// The files of the version the page is running.
    private(set) var folder: URL

    private let bundled = Bundle.main.resourceURL!.appending(path: "web", directoryHint: .isDirectory).standardizedFileURL
    private let store = URL.applicationSupportDirectory.appending(path: "web", directoryHint: .isDirectory).standardizedFileURL
    private let bundledBuilt: Int
    private var checking = false

    // Versions go by when they were built. (0: none.)
    private var good: Int { get { get("update-good") } set { set("update-good", newValue) } } // the last one fetched that started
    private var new: Int { get { get("update-new") } set { set("update-new", newValue) } } // fetched, and hasn't started yet
    private var tries: Int { get { get("update-tries") } set { set("update-tries", newValue) } } // times it was loaded
    private var bad: Int { get { get("update-bad") } set { set("update-bad", newValue) } } // the last one given up
    private func get(_ key: String) -> Int { UserDefaults.standard.integer(forKey: key) }
    private func set(_ key: String, _ value: Int) { UserDefaults.standard.set(value, forKey: key) }

    init() {
        folder = bundled
        bundledBuilt = Release.of(bundled)?.built ?? 0
        // One whose files are gone is forgotten, so it can be fetched again. (They aren't in the phone's
        // backup, but these numbers are: a phone restored from one has only the numbers.) Here, as the
        // first look at the site comes before the page loads.
        if new > 0, Release.of(folder(new)) == nil { (new, tries) = (0, 0) }
        if good > 0, Release.of(folder(good)) == nil { good = 0 }
    }

    /// Whether the page is running a version that hasn't started yet.
    var onTrial: Bool { new > 0 && folder == folder(new) }

    /// Whether there's a new version the page isn't running yet.
    var isWaiting: Bool { new > 0 && !onTrial }

    /// Picks the version to use. Called as the page loads (while it runs, it goes on getting files from its own).
    func pick() {
        // (Twice: the first time might have been cut short, by closing the app say.)
        if new > 0, tries >= 2 { giveUp() }
        // The app was installed again since, with something newer.
        if new <= bundledBuilt { new = 0 }
        if good <= bundledBuilt { good = 0 }
        folder = bundled
        if new > 0, Release.of(folder(new)) != nil {
            tries += 1
            folder = folder(new)
        } else if good > 0, Release.of(folder(good)) != nil {
            folder = folder(good)
        }
        for old in (try? FileManager.default.contentsOfDirectory(at: store, includingPropertiesForKeys: nil)) ?? []
        where ![String(good), String(new)].contains(old.lastPathComponent) {
            try? FileManager.default.removeItem(at: old)
        }
        // Shown in iOS's Settings → Apps → Woodshed (see build-web.sh).
        if let release = Release.of(folder) {
            let date = Date(timeIntervalSince1970: TimeInterval(release.built)).formatted(date: .abbreviated, time: .shortened)
            UserDefaults.standard.set("\(date) (\(release.commit))", forKey: "web-version")
        }
    }

    /// The page has started: this is the version to go back to from now on.
    func started() {
        guard onTrial else { return }
        good = new
        new = 0
        tries = 0
    }

    /// The new version doesn't start: not used again, nor fetched.
    func giveUp() {
        bad = new
        new = 0
        tries = 0
    }

    /// Fetches the site's version if it's a newer one. True if there's now one to load.
    func fetch() async -> Bool {
        guard !checking else { return false }
        checking = true
        defer { checking = false }
        do {
            let release = try JSONDecoder().decode(Release.self, from: try await Self.get("release.json"))
            guard release.built > max(bundledBuilt, good, new, bad) else { return false }
            try await Self.fetch(release, to: folder(release.built), having: folder)
            (new, tries) = (release.built, 0)
            return true
        } catch {
            NSLog("Update: %@", String(describing: error)) // (offline, say: the next time)
            return false
        }
    }

    private func folder(_ built: Int) -> URL { store.appending(path: String(built), directoryHint: .isDirectory) }

    // MARK: Fetching (away from the main thread: there are checksums to work out)

    private nonisolated static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral // (no cookies, nothing cached)
        config.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        return URLSession(configuration: config)
    }()

    @concurrent private nonisolated static func get(_ path: String) async throws -> Data {
        var from = site
        #if DEBUG
        if let test = ProcessInfo.processInfo.environment["UPDATE_SITE"] { from = URL(string: test)! } // (test-updates.sh)
        #endif
        let (data, response) = try await session.data(from: from.appending(path: path))
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Problem.missing(path) }
        return data
    }

    // The whole version, into `folder`, or nothing. having: the version in use, for the files that are the same.
    @concurrent private nonisolated static func fetch(_ release: Release, to folder: URL, having current: URL) async throws {
        try release.check()
        let files = FileManager.default
        let part = folder.deletingLastPathComponent().appending(path: "part", directoryHint: .isDirectory)
        try? files.removeItem(at: part)
        try files.createDirectory(at: part, withIntermediateDirectories: true)
        defer { try? files.removeItem(at: part) }
        for (path, file) in release.files {
            var data = try? Data(contentsOf: current.appending(path: path))
            if data.map(file.matches) != true { data = try await get(path) }
            guard let data, file.matches(data) else { throw Problem.wrong(path) } // (also when a new one's being published)
            let to = part.appending(path: path)
            try files.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: to)
        }
        try JSONEncoder().encode(release).write(to: part.appending(path: Release.file))
        try? files.removeItem(at: folder)
        try files.moveItem(at: part, to: folder)
        // (It can be fetched again: not for the phone's backup.)
        var store = folder.deletingLastPathComponent(), values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? store.setResourceValues(values)
    }

    fileprivate enum Problem: Error { case missing(String), wrong(String), odd(String) }
}

/// What's in a version of the web app: its release.json (made by scripts/release.js).
private struct Release: Codable {
    struct File: Codable {
        let sha256: String, size: Int
        func matches(_ data: Data) -> Bool {
            data.count == size && SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() == sha256
        }
    }
    let built: Int, commit: String, files: [String: File]

    static let file = "release.json"
    static func of(_ folder: URL) -> Release? {
        try? JSONDecoder().decode(Release.self, from: Data(contentsOf: folder.appending(path: file)))
    }

    /// Throws unless its files are ones to write: plain names inside its own folder, and not too much.
    func check() throws {
        guard files["index.html"] != nil else { throw Updates.Problem.odd("no index.html") }
        guard files.values.allSatisfy({ $0.size >= 0 && $0.size < 100_000_000 }), files.values.reduce(0, { $0 + $1.size }) < 200_000_000 else { throw Updates.Problem.odd("too big") }
        for path in files.keys where path.wholeMatch(of: /\w[\w.\-]*(\/\w[\w.\-]*)*/) == nil { throw Updates.Problem.odd(path) }
    }
}
