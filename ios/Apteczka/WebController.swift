import UIKit
import WebKit

/// Pokazuje aplikację z plików zapisanych w środku (folder site). Żadna strona z internetu nie otwiera się w tym oknie.
final class WebController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    // Tło strony, widoczne pod paskiem stanu i przy dolnej krawędzi
    static let tlo = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 13 / 255, green: 16 / 255, blue: 32 / 255, alpha: 1) : .white }
    static let home = URL(string: "apteczka://app/")!
    private(set) var web: WKWebView!
    private var saved: [ObjectIdentifier: URL] = [:]

    override func loadView() {
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Files(), forURLScheme: "apteczka")
        c.allowsInlineMediaPlayback = true // podgląd aparatu w oknie skanera
        c.mediaTypesRequiringUserActionForPlayback = []
        c.preferences.javaScriptCanOpenWindowsAutomatically = false
        web = WKWebView(frame: .zero, configuration: c)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false
        web.backgroundColor = Self.tlo
        web.scrollView.backgroundColor = Self.tlo
        #if DEBUG
        web.isInspectable = true
        #endif
        view = UIView()
        view.backgroundColor = Self.tlo
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        // Pasek stanu zostaje nad stroną. Dół strona obsługuje sama (safe-area-inset-bottom).
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor), web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor), web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
    }
    override func viewDidLoad() {
        super.viewDidLoad()
        web.load(URLRequest(url: Self.home))
    }

    private func ours(_ u: URL?) -> Bool { u?.scheme == Self.home.scheme && u?.host == Self.home.host }

    func webView(_ webView: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if a.shouldPerformDownload, a.request.url?.scheme == "blob" { return decisionHandler(.download) }
        if ours(a.request.url) { return decisionHandler(.allow) }
        // Linki target="_blank" przechodzą dalej do createWebViewWith, a stamtąd do Safari
        decisionHandler(a.targetFrame == nil ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url, u.scheme == "https" { UIApplication.shared.open(u) }
        return nil
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: Self.home)) }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        // O zgodę na aparat pyta system iOS. Mikrofonu aplikacja nie używa.
        decisionHandler(type == .camera && origin.protocol == Self.home.scheme ? .grant : .deny)
    }

    // Kopia zapasowa i arkusz: plik trafia do systemowego okna „Udostępnij”, np. „Zachowaj w Plikach”
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.complete])
        let f = dir.appendingPathComponent((suggestedFilename as NSString).lastPathComponent)
        saved[ObjectIdentifier(download)] = f
        completionHandler(f)
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let f = saved.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let s = UIActivityViewController(activityItems: [f], applicationActivities: nil)
        s.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: f.deletingLastPathComponent()) }
        s.popoverPresentationController?.sourceView = view
        s.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
        present(s, animated: true)
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let f = saved.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: f.deletingLastPathComponent()) }
    }
}
