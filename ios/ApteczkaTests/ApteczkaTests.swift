import WebKit
import XCTest
@testable import Apteczka

/// Sprawdza prawdziwą aplikację w symulatorze: ta sama strona, ten sam silnik co na iPhonie.
@MainActor
final class ApteczkaTests: XCTestCase {
    private var c: WebController!

    override func setUp() async throws {
        continueAfterFailure = false
        let w = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.windows.first }.first)
        c = try XCTUnwrap(w.rootViewController as? WebController)
        try await until("!document.getElementById('bar').hidden")
    }
    @discardableResult private func js(_ s: String, _ a: [String: Any] = [:]) async throws -> Any? { try await c.web.callAsyncJavaScript(s, arguments: a, contentWorld: .page) }
    private func until(_ s: String, _ sec: Double = 40, line: UInt = #line) async throws {
        let end = Date().addingTimeInterval(sec)
        while Date() < end {
            if (try? await js("return !!(\(s))")) as? Bool == true { return }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        let st = try? await js("return [document.getElementById('st')?.textContent,document.getElementById('msg')?.textContent,location.href].join(' | ')")
        XCTFail("Nie doczekano: \(s). Stan: \(String(describing: st))", line: line)
    }
    private func text(_ s: String) async throws -> String { try await js("return String(\(s))") as? String ?? "" }
    private func type(_ v: String) async throws { try await js("const n=document.getElementById('name');n.value=v;n.dispatchEvent(new Event('input',{bubbles:true}))", ["v": v]) }
    private func photo(_ id: String, _ name: String) async throws {
        let d = try Data(contentsOf: XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "png")))
        try await js("const b=Uint8Array.from(atob(d),x=>x.charCodeAt(0)),t=new DataTransfer();t.items.add(new File([b],'z.png',{type:'image/png'}));const i=document.getElementById(id);i.files=t.files;i.dispatchEvent(new Event('change',{bubbles:true}))", ["d": d.base64EncodedString(), "id": id])
    }
    private let done = "st.textContent&&!st.className.includes('spin')"
    private func log(_ s: String) { print("APTECZKA OK: " + s) }

    func test1Podstawy() async throws {
        let s = try await text("[isSecureContext,!!crypto.subtle,!!indexedDB,location.origin,!!navigator.mediaDevices?.getUserMedia,!!navigator.canShare,document.getElementById('ver').textContent,document.getElementById('inst').hidden]")
        log(s)
        XCTAssertTrue(s.hasPrefix("true,true,true,"), s)
        XCTAssertTrue(s.hasSuffix("(iPhone),true"), s)
        for p in ["/../Info.plist", "/%2e%2e/Info.plist", "/ema/../x", "/status", "/_headers/..", "/.git"] {
            let r = try await js("return (await fetch('apteczka://app'+p)).status", ["p": p]) as? Int
            XCTAssertNotEqual(r, 200, p)
        }
        XCTAssertNil(Files.remote("/ema/a/../../b")); XCTAssertNil(Files.remote("/rejestr/1/inne")); XCTAssertNil(Files.remote("/ema/A?x=1"))
        let out = try await text("await fetch('https://example.com').then(()=>'wpuszczono',()=>'zablokowano')")
        XCTAssertEqual(out, "zablokowano")
    }

    func test2LekIUlotka() async throws {
        try await js("document.getElementById('hand').click()")
        try await type("nexium control")
        try await until("document.querySelector('#hits button')")
        try await Task.sleep(nanoseconds: 500_000_000)
        try await js("document.querySelector('#hits button').click()")
        try await until("document.getElementById('fullt').value.length>1000", 60)
        log("ulotka EMA: " + (try await text("document.getElementById('fullt').value.length")))
        try await js("document.getElementById('save').click()")
        try await until("[...document.querySelectorAll('.row')].some(x=>/Nexium/i.test(x.textContent))")
        // Producent: Polpharma
        try await js("document.getElementById('hand').click()")
        try await type("laremid")
        try await until("document.querySelector('#hits button')")
        try await Task.sleep(nanoseconds: 500_000_000)
        try await js("document.querySelector('#hits button').click()")
        try await until("document.getElementById('fullt').value.length>1000", 60)
        log("ulotka Polpharma: " + (try await text("document.getElementById('fullt').value.length")))
        try await js("document.querySelector('#form [data-x]').click()")
        // Rejestr może odmówić serwerowi testowemu, ale formularz musi pokazać zrozumiały komunikat
        try await js("document.getElementById('hand').click()")
        try await type("magne b6")
        try await until("document.querySelector('#hits button')")
        try await Task.sleep(nanoseconds: 500_000_000)
        try await js("document.querySelector('#hits button').click()")
        try await until(done, 60)
        log("rejestr: " + (try await text("st.textContent")) + " / znaków: " + (try await text("document.getElementById('fullt').value.length")))
        try await js("document.getElementById('save').click()")
        try await until("[...document.querySelectorAll('.row')].some(x=>/Magne/i.test(x.textContent))")
    }

    func test3SuplementZeZdjecia() async throws {
        try await js("document.getElementById('hand').click();document.querySelector('[data-kind=sup]').click()")
        try await type("molekin d3")
        try await until("document.querySelector('#hits button')")
        try await js("document.querySelector('#hits button').click()")
        try await photo("lph", "etykieta")
        try await until("/tabletki/.test(document.getElementById('fullt').value)", 90)
        log("etykieta: " + (try await text("document.getElementById('fullt').value.replace(/\\n/g,' ')")))
        try await js("document.getElementById('save').click()")
        try await until("[...document.querySelectorAll('.row')].some(x=>/Molekin/i.test(x.textContent))")
    }

    func test3bSuplementOdProducenta() async throws {
        try await js("document.getElementById('hand').click();document.querySelector('[data-kind=sup]').click()")
        try await type("zuravit forte")
        try await until("document.querySelector('#hits small')")
        try await js("document.querySelector('#hits button').click()")
        try await until("/1 kapsułka raz dziennie/.test(document.getElementById('fullt').value)", 60)
        log("suplement Polpharma: " + (try await text("st.textContent")))
        try await js("document.querySelector('#form [data-x]').click()")
    }

    func test4KodKreskowy() async throws {
        try await js("document.getElementById('scan').click()")
        try await photo("vf", "sup")
        try await until("document.getElementById('eh').textContent==='Nowy suplement'")
        log("kod: " + (try await text("st.textContent")))
        try await js("document.querySelector('#form [data-x]').click()")
    }

    func test5KopiaZapasowa() async throws {
        // Okna navigator.share nie da się obsłużyć w teście, więc sprawdzana jest druga droga: zapis pliku
        try await js("Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true});document.getElementById('more').click();document.getElementById('pw').value='test-haslo-123';document.querySelector('[data-exp]').click()")
        let end = Date().addingTimeInterval(30)
        while c.presentedViewController == nil, Date() < end { try await Task.sleep(nanoseconds: 200_000_000) }
        XCTAssertTrue(c.presentedViewController is UIActivityViewController)
        log("okno zapisu kopii")
        await withCheckedContinuation { k in c.dismiss(animated: false) { k.resume() } }
        try await js("document.querySelector('#s [data-x]').click()")
    }

    func test6DaneZostajaPoPonownymOtwarciu() async throws {
        let n = try await text("document.querySelectorAll('.row').length")
        c.web.load(URLRequest(url: WebController.home))
        try await Task.sleep(nanoseconds: 1_000_000_000)
        try await until("document.querySelectorAll('.row').length===\(n)&&\(n)>=3")
        log("po ponownym otwarciu wpisów: " + n)
    }
}
