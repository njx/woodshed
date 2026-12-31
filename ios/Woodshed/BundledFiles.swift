import UniformTypeIdentifiers
import WebKit

// Serves the web app's files at the app's own address: from the bundle, or a newer version that's been
// fetched (see Updates.swift).
final class BundledFiles: NSObject, WKURLSchemeHandler {
    // The page's address. Its data (IndexedDB: practice, recordings, keys) belongs to it, so NEVER
    // change either of these: it would look like losing everything.
    static let scheme = "woodshed"
    static let host = "app"
    static let home = URL(string: "\(scheme)://\(host)/")!

    static func isOurs(_ url: URL) -> Bool { url.scheme == scheme && url.host() == host }

    private let updates: Updates
    init(_ updates: Updates) { self.updates = updates }

    // (Read and answered in one go: the files are small, and a task mustn't be answered once it's stopped.)
    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        let url = task.request.url!
        let path = url.path().removingPercentEncoding ?? ""
        if url == Self.home, task.request.mainDocumentURL == url { updates.pick() } // (the page itself, loading)
        let folder = updates.folder
        let file = folder.appending(path: path == "/" || path.isEmpty ? "index.html" : String(path.dropFirst())).standardizedFileURL
        guard Self.isOurs(url), file.path().hasPrefix(folder.path()), let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!)
            task.didFinish()
            return
        }
        let headers = ["Content-Type": Self.type(of: file), "Content-Length": String(data.count), "Cache-Control": "no-cache"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}

    private static func type(of file: URL) -> String {
        switch file.pathExtension {
        case "html": "text/html; charset=utf-8"
        case "js": "text/javascript; charset=utf-8" // (a module only runs with a script's type)
        case "css": "text/css; charset=utf-8"
        case "webmanifest": "application/manifest+json"
        default: UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        }
    }
}
