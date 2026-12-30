import UserNotifications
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
        try await until("!document.getElementById('bar').hidden", 180) // pierwszy start w zimnym symulatorze trwa długo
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
    // Czeka na świeże podpowiedzi i wybiera pierwszą, tak jak palcem: tylko z widocznej listy
    private func pick(_ word: String, line: UInt = #line) async throws {
        let h = "document.getElementById('hits')"
        try await until("!\(h).hidden&&\(h).querySelector('button').textContent.toLowerCase().includes('\(word)')", line: line)
        try await Task.sleep(nanoseconds: 400_000_000)
        try await js("document.querySelector('#hits button').click()")
    }
    private let done = "st.textContent&&!st.className.includes('spin')"
    private func log(_ s: String) { print("APTECZKA OK: " + s) }

    func test1Podstawy() async throws {
        let s = try await text("[isSecureContext,!!crypto.subtle,!!indexedDB,location.origin,!!navigator.mediaDevices?.getUserMedia,!!navigator.canShare,document.getElementById('ver').textContent,document.getElementById('inst').hidden]")
        log(s)
        let w = try XCTUnwrap(c.view.window)
        log("ekran \(w.bounds.size), marginesy \(w.safeAreaInsets), kolor ekranu startowego: \(UIColor(named: "Tlo") != nil), styl paska: \(w.windowScene?.statusBarManager?.statusBarStyle.rawValue ?? -1), motyw: \(w.traitCollection.userInterfaceStyle.rawValue)")
        XCTAssertTrue(s.hasPrefix("true,true,true,"), s)
        XCTAssertTrue(s.hasSuffix("(iPhone),true"), s)
        for p in ["/../Info.plist", "/%2e%2e/Info.plist", "/ema/../x", "/status", "/.git"] {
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
        try await pick("nexium")
        try await until("document.getElementById('fullt').value.length>1000", 60)
        log("ulotka EMA: " + (try await text("document.getElementById('fullt').value.length")))
        try await js("document.getElementById('save').click()")
        try await until("[...document.querySelectorAll('.row')].some(x=>/Nexium/i.test(x.textContent))")
        // Producent: Polpharma
        try await js("document.getElementById('hand').click()")
        try await type("laremid")
        try await pick("laremid")
        try await until("document.getElementById('fullt').value.length>1000", 60)
        log("ulotka Polpharma: " + (try await text("document.getElementById('fullt').value.length")))
        try await js("document.querySelector('#form [data-x]').click()")
        // Rejestr może odmówić serwerowi testowemu, ale formularz musi pokazać zrozumiały komunikat
        try await js("document.getElementById('hand').click()")
        try await type("magne b6")
        try await pick("magne")
        try await until(done, 60)
        log("rejestr: " + (try await text("st.textContent")) + " / znaków: " + (try await text("document.getElementById('fullt').value.length")))
        try await js("document.getElementById('save').click()")
        try await until("[...document.querySelectorAll('.row')].some(x=>/Magne/i.test(x.textContent))")
    }

    func test3SuplementZeZdjecia() async throws {
        try await js("document.getElementById('hand').click();document.querySelector('[data-kind=sup]').click()")
        try await type("molekin d3")
        try await pick("molekin")
        try await photo("lph", "etykieta")
        try await until("/tabletki/.test(document.getElementById('fullt').value)", 90)
        log("etykieta: " + (try await text("document.getElementById('fullt').value.replace(/\\n/g,' ')")))
        try await js("document.getElementById('save').click()")
        try await until("[...document.querySelectorAll('.row')].some(x=>/Molekin/i.test(x.textContent))")
    }

    func test3bSuplementOdProducenta() async throws {
        try await js("document.getElementById('hand').click();document.querySelector('[data-kind=sup]').click()")
        try await type("zuravit forte")
        try await pick("uravit")
        try await until("/1 kapsułka raz dziennie/.test(document.getElementById('fullt').value)", 60)
        log("suplement Polpharma: " + (try await text("st.textContent")))
        try await js("document.querySelector('#form [data-x]').click()")
    }

    func test4KodKreskowy() async throws {
        try await js("document.getElementById('scan').click()")
        try await photo("vf", "sup")
        try await until("document.getElementById('eh').textContent==='Nowy suplement'&&/Tego kodu nie ma/.test(st.textContent)")
        try await until("!document.getElementById('por').hidden")
        log("kod: " + (try await text("st.textContent")))
        try await js("document.querySelector('#form [data-x]').click()")
    }

    func test5KopiaZapasowa() async throws {
        // Okna navigator.share nie da się obsłużyć w teście, więc sprawdzana jest druga droga: zapis pliku
        try await js("Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true});document.getElementById('more').click();document.getElementById('pw').value='test-haslo-123';document.querySelector('[data-exp]').click()")
        let end = Date().addingTimeInterval(120) // zimny symulator otwiera to okno nawet minutę
        while c.presentedViewController == nil, Date() < end { try await Task.sleep(nanoseconds: 200_000_000) }
        XCTAssertTrue(c.presentedViewController is UIActivityViewController)
        log("okno zapisu kopii")
        await withCheckedContinuation { k in c.dismiss(animated: false) { k.resume() } }
        try await js("document.querySelector('#s [data-x]').click()")
    }

    func test7Synchronizacja() async throws {
        // Prawdziwy serwer, dane wymyślone. Na końcu skrytka jest usuwana.
        try await js("document.getElementById('more').click();document.querySelector('[data-syon]').click()")
        try await until("document.querySelector('.kod')&&/przed chwilą/.test(document.getElementById('syt').textContent)", 90)
        let r = try await text("""
        await (async()=>{const S=await import('./sync.js'),c=await S.code();
        const n=[...document.querySelectorAll('.row')].length,ok=S.state.on&&!S.state.bad&&S.state.at>0;
        await S.off();await S.join(c);const po=[...document.querySelectorAll('.row')].length,ok2=S.state.on&&!S.state.bad&&S.state.at>0;
        await S.off(true);const k=await S.join(c).then(()=>'jest',e=>e.gone?'usunieta':'blad '+e.t);return [ok,ok2,n===po,k,S.state.on].join()})()
        """)
        log("synchronizacja: " + r)
        XCTAssertEqual(r, "true,true,true,usunieta,false")
        try await js("document.querySelector('#s [data-x]').click()")
        var q = URLRequest(url: URL(string: "apteczka://app/sync/" + String(repeating: "a", count: 64))!)
        XCTAssertNil(Files.sync(q), "bez klucza")
        q.setValue("Bearer " + String(repeating: "b", count: 43), forHTTPHeaderField: "Authorization")
        XCTAssertNotNil(Files.sync(q))
        q.url = URL(string: "apteczka://app/sync/../status"); XCTAssertNil(Files.sync(q))
    }

    func test8Przypomnienia() async throws {
        let n = UNUserNotificationCenter.current()
        let t = Date().addingTimeInterval(86_400 * 3).timeIntervalSince1970 * 1000
        let r = try await js("return await webkit.messageHandlers.przypomnienia.postMessage({daty:[t,1],pytaj:false})", ["t": t]) as? String
        XCTAssertEqual(r, "ok")
        let a = await n.pendingNotificationRequests()
        log("przypomnienia: \(a.count), " + (a.first?.content.body ?? ""))
        // Bez zgody użytkownika system może odrzucić wpis, więc sprawdzana jest też sama treść i data
        let x = WebController.reminder(Date(timeIntervalSince1970: t / 1000))
        XCTAssertNotNil((x.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate())
        XCTAssertLessThanOrEqual(a.count, 1)
        n.removeAllPendingNotificationRequests()
        c.showExpiring()
        try await until("location.hash===''&&document.querySelectorAll('[data-f]').length===3")
    }

    func test6DaneZostajaPoPonownymOtwarciu() async throws {
        let n = try await text("document.querySelectorAll('.row').length")
        c.web.load(URLRequest(url: WebController.home))
        try await Task.sleep(nanoseconds: 1_000_000_000)
        try await until("document.querySelectorAll('.row').length===\(n)&&\(n)>=3")
        log("po ponownym otwarciu wpisów: " + n)
    }
}
