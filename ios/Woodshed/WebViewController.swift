import UIKit
import WebKit

// The web view, and what a page needs its app to do for it: the microphone, dialogs, links to other
// apps, and saving files.
final class WebViewController: UIViewController {
    private var webView: WKWebView!
    private var endings: [Date] = [] // when iOS ended the page, lately
    private let updates = Updates()
    private var waiting: Task<Void, Never>? // for a new version to start
    private var isStarted = false // the page
    private var saving: [ObjectIdentifier: URL] = [:] // downloads under way, and where each is going

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundledFiles(updates), forURLScheme: BundledFiles.scheme)
        config.userContentController.add(self, name: "woodshed") // (what the page tells the app: see Updates)
        config.allowsInlineMediaPlayback = true // (a take plays where it is, not full screen)
        config.mediaTypesRequiringUserActionForPlayback = [] // (replies read aloud come a while after the tap)

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.scrollView.contentInsetAdjustmentBehavior = .never // (the page uses the safe area itself)
        // The page's own background (--bg in styles.css), so there's no flash of white before it's drawn.
        let paper = UIColor { $0.userInterfaceStyle == .dark
            ? UIColor(red: 0x14 / 255, green: 0x11 / 255, blue: 0x0D / 255, alpha: 1)
            : UIColor(red: 0xF7 / 255, green: 0xF3 / 255, blue: 0xEC / 255, alpha: 1) }
        view.backgroundColor = paper
        webView.backgroundColor = paper
        webView.underPageBackgroundColor = paper
        webView.isOpaque = false
        #if DEBUG
        webView.isInspectable = true // (Safari on the Mac, Develop menu)
        #endif
        view.addSubview(webView)
        // Below the status bar, as the Home Screen app is (so the page doesn't scroll under the clock), and
        // to the other edges: the mic goes right into its corner.
        webView.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
        webView.load(URLRequest(url: BundledFiles.home))
        // (Coming to the front includes the first time.)
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(cameToFront), name: UIApplication.didBecomeActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(leftFront), name: UIApplication.willResignActiveNotification, object: nil)
    }

    /// Shows something over whatever's in front. False if it can't be shown.
    private func show(_ controller: UIViewController) -> Bool {
        guard view.window != nil else { return false }
        var top: UIViewController = self
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        controller.popoverPresentationController?.sourceView = view // (an iPad needs to know where from)
        controller.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
        top.present(controller, animated: true)
        return true
    }
}

// MARK: - New versions of the web app (see Updates)

extension WebViewController: WKScriptMessageHandler {
    @objc private func cameToFront() {
        waitForStart()
        Task {
            if await updates.fetch(), isStarted { offer() }
        }
    }
    @objc private func leftFront() { waiting?.cancel() }

    // The page loads it straight away if nothing's going on, and otherwise offers it (see main.ts). If it
    // does neither, it's used the next time the app's opened.
    private func offer() { webView.evaluateJavaScript("dispatchEvent(new Event('woodshed-update')), null") }

    // The page has started.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == BundledFiles.scheme, origin.host == BundledFiles.host, message.body as? String == "started" else { return }
        waiting?.cancel()
        isStarted = true
        updates.started()
        if updates.isWaiting { offer() } // (fetched while the page was loading)
    }

    // A new version gets 20 seconds in front to start; then it's back to the last one that did.
    private func waitForStart() {
        waiting?.cancel()
        guard updates.onTrial else { return }
        waiting = Task {
            try? await Task.sleep(for: .seconds(20))
            guard !Task.isCancelled else { return }
            updates.giveUp()
            webView.load(URLRequest(url: BundledFiles.home))
        }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        isStarted = false
        waitForStart()
    }
}

// MARK: - Links, and coming back to life

extension WebViewController: WKNavigationDelegate {
    // The app's own page stays here; anything else opens in its app, or the browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if action.shouldPerformDownload { return decisionHandler(.download) }
        if BundledFiles.isOurs(url) { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated { UIApplication.shared.open(url) }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    // iOS can end the page to get memory back (usually while the app's in the background), which leaves
    // it blank: load it again. (Everything's saved as you go.) If it keeps happening, something's wrong
    // with the page: stop, and say so, rather than go round forever.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        endings = endings.filter { $0.timeIntervalSinceNow > -60 } + [Date()]
        guard endings.count > 3 else { webView.load(URLRequest(url: BundledFiles.home)); return }
        let alert = UIAlertController(title: "Woodshed keeps stopping", message: "Your practice data is still on this phone. Don’t delete the app: that would delete it too.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Try again", style: .default) { [weak self] _ in
            self?.endings = []
            self?.webView.load(URLRequest(url: BundledFiles.home))
        })
        _ = show(alert)
    }
}

// MARK: - The microphone and camera, dialogs, and links to a new window

extension WebViewController: WKUIDelegate {
    // iOS asks once, for the app; the web view would ask again each time. For our own page only.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        let ours = origin.protocol == BundledFiles.scheme && origin.host == BundledFiles.host
        decisionHandler(ours ? .grant : .deny)
    }

    // target="_blank": in its app, or the browser.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, !BundledFiles.isOurs(url) { UIApplication.shared.open(url) }
        return nil
    }

    // (Each must answer the page exactly once, shown or not: it's waiting.)
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        if !show(alert) { completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        if !show(alert) { completionHandler(false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor (String?) -> Void) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in completionHandler(alert?.textFields?.first?.text ?? "") })
        if !show(alert) { completionHandler(nil) }
    }
}

// MARK: - Saving files

// A download link (used where the page can't open the share sheet itself): the file, then the share sheet.
extension WebViewController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping @MainActor (URL?) -> Void) {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appending(path: suggestedFilename)
        saving[ObjectIdentifier(download)] = file
        completionHandler(file)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = saving.removeValue(forKey: ObjectIdentifier(download)) else { return }
        _ = show(UIActivityViewController(activityItems: [file], applicationActivities: nil))
    }

    func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
        saving.removeValue(forKey: ObjectIdentifier(download))
        let alert = UIAlertController(title: "Couldn’t save the file", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        _ = show(alert)
    }
}
