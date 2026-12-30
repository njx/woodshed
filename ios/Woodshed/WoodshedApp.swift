import SwiftUI

// Woodshed's iPhone app: the web app (its built files, in the bundle) in a web view, which can do what
// Safari won't let a Home Screen app do. See README.md in this folder.
@main
struct WoodshedApp: App {
    var body: some Scene {
        WindowGroup {
            WebApp().ignoresSafeArea() // (the view controller sees to the edges)
        }
    }
}

private struct WebApp: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> WebViewController { WebViewController() }
    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}
