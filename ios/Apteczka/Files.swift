import Foundation
import WebKit

/// Podaje stronie pliki z aplikacji oraz ulotki z trzech dozwolonych miejsc. Każdy inny adres kończy się błędem 404.
final class Files: NSObject, WKURLSchemeHandler, URLSessionTaskDelegate {
    static let worker = "https://domowa-apteczka.artursykut.workers.dev"
    static let registry = "https://rejestrymedyczne.ezdrowie.gov.pl/api/rpl/medicinal-products/"
    private static let mime = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "json": "application/json; charset=utf-8", "txt": "text/plain; charset=utf-8", "webmanifest": "application/manifest+json", "png": "image/png", "woff2": "font/woff2", "wasm": "application/wasm", "gz": "application/gzip"]
    private static let lists = ["/data/leki.json", "/data/suplementy.txt"]
    private nonisolated static let maxPDF = 20_000_000

    private let root = Bundle.main.resourceURL!.appendingPathComponent("site", isDirectory: true)
    private let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("listy", isDirectory: true)
    private lazy var net: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies = false
        c.httpCookieAcceptPolicy = .never
        c.timeoutIntervalForRequest = 35
        return URLSession(configuration: c, delegate: self, delegateQueue: nil)
    }()
    private var active = Set<ObjectIdentifier>() // tylko wątek główny
    private var refreshed = Set<String>()

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        active.insert(ObjectIdentifier(task))
        guard let u = task.request.url, u.host == "app" else { return send(task, 405, "Niedozwolone") }
        if let q = Self.sync(task.request) {
            let net = self.net
            Task { @MainActor in
                do {
                    let (d, r) = try await net.data(for: q)
                    guard let r = r as? HTTPURLResponse, d.count < 20_000_000 else { return self.send(task, 502, "błędna odpowiedź") }
                    self.send(task, r.statusCode, d, ["Content-Type": r.value(forHTTPHeaderField: "Content-Type") ?? "text/plain"])
                } catch { self.active.contains(ObjectIdentifier(task)) ? task.didFailWithError(error) : () ; self.active.remove(ObjectIdentifier(task)) }
            }
            return
        }
        guard task.request.httpMethod == "GET" else { return send(task, 405, "Niedozwolone") }
        let path = u.path.isEmpty ? "/" : u.path
        if let r = Self.remote(path) {
            let net = self.net
            Task { @MainActor in
                do {
                    let (d, h) = try await Self.fetch(r, net)
                    self.send(task, 200, d, h)
                } catch let e as Refusal { self.send(task, 502, e.text) } catch { self.send(task, 504, "brak odpowiedzi") }
            }
            return
        }
        guard let f = file(path) else { return send(task, 404, "Nie ma takiego pliku") }
        let type = Self.mime[f.pathExtension.lowercased()] ?? "application/octet-stream"
        DispatchQueue.global(qos: .userInitiated).async {
            let d = try? Data(contentsOf: f, options: .mappedIfSafe)
            DispatchQueue.main.async { d.map { self.send(task, 200, $0, ["Content-Type": type]) } ?? self.send(task, 404, "Nie ma takiego pliku") }
        }
        if Self.lists.contains(path) { refresh(path) }
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) { active.remove(ObjectIdentifier(task)) }

    private func send(_ t: WKURLSchemeTask, _ status: Int, _ text: String) { send(t, status, Data(text.utf8), ["Content-Type": "text/plain; charset=utf-8"]) }
    private func send(_ t: WKURLSchemeTask, _ status: Int, _ d: Data, _ h: [String: String]) {
        guard active.remove(ObjectIdentifier(t)) != nil, let u = t.request.url else { return }
        let all = h.merging(["Content-Length": String(d.count), "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store"]) { a, _ in a }
        t.didReceive(HTTPURLResponse(url: u, statusCode: status, httpVersion: "HTTP/1.1", headerFields: all)!)
        t.didReceive(d)
        t.didFinish()
    }

    // MARK: Pliki z aplikacji

    func file(_ path: String) -> URL? {
        let name = path == "/" ? "index.html" : String(path.dropFirst())
        guard name.range(of: #"^[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$"#, options: .regularExpression) != nil else { return nil }
        let own = root.appendingPathComponent(name)
        guard Self.lists.contains(path), let new = date(cached(path)), let old = date(own), new > old else { return own }
        return cached(path)
    }
    private func cached(_ path: String) -> URL { cache.appendingPathComponent((path as NSString).lastPathComponent) }
    private func date(_ f: URL) -> Date? { try? FileManager.default.attributesOfItem(atPath: f.path)[.modificationDate] as? Date }

    /// Raz dziennie pobiera nową listę leków lub suplementów. Działa od następnego uruchomienia.
    private func refresh(_ path: String) {
        guard refreshed.insert(path).inserted, date(cached(path)).map({ Date().timeIntervalSince($0) > 86_400 }) ?? true else { return }
        Task.detached(priority: .background) { [net, cache] in
            guard let (d, r) = try? await net.data(from: URL(string: Self.worker + path)!), (r as? HTTPURLResponse)?.statusCode == 200, d.count > 1_000_000, d.count < 40_000_000 else { return }
            if path.hasSuffix(".json") {
                guard let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let n = (o["items"] as? [Any])?.count, n > 10_000 else { return }
            } else if String(data: d, encoding: .utf8) == nil { return }
            try? FileManager.default.createDirectory(at: cache, withIntermediateDirectories: true)
            try? d.write(to: cache.appendingPathComponent((path as NSString).lastPathComponent), options: .atomic)
        }
    }

    // MARK: Synchronizacja

    /// Przekazuje na serwer dane już zaszyfrowane przez stronę. Tylko adresy skrytki, żadne inne.
    static func sync(_ r: URLRequest) -> URLRequest? {
        guard let u = r.url, let m = r.httpMethod, ["GET", "PUT", "POST", "DELETE"].contains(m),
              u.path.range(of: "^/sync/[0-9a-f]{64}(/zdjecie/[A-Za-z0-9_-]{8,64})?$", options: .regularExpression) != nil,
              u.query == nil || u.query!.range(of: "^od=[0-9]{1,15}$", options: .regularExpression) != nil,
              let key = r.value(forHTTPHeaderField: "Authorization"), key.range(of: "^Bearer [A-Za-z0-9_-]{43}$", options: .regularExpression) != nil,
              let to = URL(string: worker + u.path + (u.query.map { "?" + $0 } ?? "")) else { return nil }
        var q = URLRequest(url: to)
        q.httpMethod = m
        q.setValue("1", forHTTPHeaderField: "x-apteczka")
        q.setValue(key, forHTTPHeaderField: "Authorization")
        if m == "PUT" || m == "POST" {
            q.httpBody = r.httpBody ?? r.httpBodyStream.map(read)
            q.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        }
        return q
    }
    private static func read(_ s: InputStream) -> Data {
        var d = Data(), b = [UInt8](repeating: 0, count: 65_536)
        s.open(); defer { s.close() }
        while d.count < 3_000_000 { let n = s.read(&b, maxLength: b.count); if n <= 0 { break }; d.append(b, count: n) }
        return d
    }

    // MARK: Ulotki z internetu

    struct Refusal: Error { let text: String }
    static func remote(_ path: String) -> URLRequest? {
        let m = { (r: String) in path.range(of: r, options: .regularExpression) != nil }
        var q: URLRequest
        if path.count < 200, m(#"^/(ema|polpharma|polpharma/suplement)/[a-z0-9]+(-[a-z0-9]+){0,40}$"#) {
            q = URLRequest(url: URL(string: worker + path)!)
            q.setValue("1", forHTTPHeaderField: "x-apteczka")
        } else if m(#"^/rejestr/[0-9]{1,9}/(leaflet|package-leaflet-and-labelling|parallel-import-files/(LEAFLET|LEAFLET_AND_LABELLING)/public)$"#) {
            // iPhone pobiera ulotkę prosto z państwowego rejestru, tak samo jak po otwarciu linku w Safari
            q = URLRequest(url: URL(string: registry + path.dropFirst("/rejestr/".count))!)
        } else { return nil }
        q.setValue(path.hasPrefix("/polpharma/suplement/") ? "application/json" : "application/pdf", forHTTPHeaderField: "Accept")
        return q
    }
    private nonisolated static func fetch(_ q: URLRequest, _ net: URLSession) async throws -> (Data, [String: String]) {
        let (b, r) = try await net.bytes(for: q)
        guard let r = r as? HTTPURLResponse else { throw Refusal(text: "brak odpowiedzi") }
        guard r.statusCode == 200 else { b.task.cancel(); throw Refusal(text: "HTTP \(r.statusCode)") }
        guard r.expectedContentLength <= maxPDF else { b.task.cancel(); throw Refusal(text: "za duży plik") }
        var d = Data()
        d.reserveCapacity(max(0, Int(r.expectedContentLength)))
        for try await x in b { d.append(x); if d.count > maxPDF { b.task.cancel(); throw Refusal(text: "za duży plik") } }
        if q.value(forHTTPHeaderField: "Accept") == "application/json" { // opis suplementu
            guard d.count < 100_000, (try? JSONSerialization.jsonObject(with: d)) is [String: Any] else { throw Refusal(text: "błędny opis") }
            return (d, ["Content-Type": "application/json; charset=utf-8"])
        }
        guard d.starts(with: Data("%PDF-".utf8)) else { throw Refusal(text: "to nie PDF") }
        var h = ["Content-Type": "application/pdf"]
        if let e = r.value(forHTTPHeaderField: "x-ean"), e.range(of: "^[0-9]{13}$", options: .regularExpression) != nil { h["x-ean"] = e }
        return (d, h)
    }
    // Przekierowanie tylko w obrębie tego samego serwera
    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest q: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(q.url?.scheme == "https" && q.url?.host == task.originalRequest?.url?.host ? q : nil)
    }
}
