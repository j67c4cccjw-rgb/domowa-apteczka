# Domowa apteczka

Bezpłatny organizer domowych leków. Działa w przeglądarce, na iPhonie i Androidzie, także bez internetu.

- Skanuje kod kreskowy lub kwadratowy (DataMatrix) i rozpoznaje lek w Rejestrze Produktów Leczniczych.
- Z kodu DataMatrix odczytuje termin ważności.
- Dawkowanie przepisuje dosłownie z ulotki: próbuje pobrać ją z rejestru, a jeśli się nie uda, czyta PDF wskazany przez użytkownika albo zdjęcie papierowej ulotki (rozpoznawanie tekstu na urządzeniu).
- Opcjonalnie, z własnym kluczem API użytkownika, Claude zbiera dawkowanie z internetu i podaje źródła. Klucz zostaje w przeglądarce.
- Suplementy: podpowiada nazwy z rejestru GIS, a porcję, składniki i ostrzeżenia przepisuje ze zdjęcia etykiety na urządzeniu.
- Ostrzega o terminach i o produktach z tą samą substancją czynną lub tym samym składnikiem (np. witamina D w leku i suplemencie).

## Publikacja w Cloudflare (główny adres)

Aplikacja działa pod adresem https://domowa-apteczka.artursykut.workers.dev/. Worker wydaje pliki z `site/` i pobiera ulotki. Cloudflare wdraża go sam po każdej zmianie w `main` (**Workers & Pages → Create → Import a repository**, polecenie `npx wrangler deploy`). Strona `/status` pokazuje, które źródła ulotek działają.

GitHub Pages musi zostać włączone: codziennie odświeża listę leków, którą Worker stamtąd pobiera.

## Publikacja na GitHub Pages

1. Utwórz publiczne repozytorium i wgraj do gałęzi `main` całą zawartość tego katalogu, razem z ukrytym folderem `.github`.
2. Wejdź w **Settings → Pages** i w polu **Source** wybierz **GitHub Actions**.
3. W zakładce **Actions** uruchom „Publikacja”. Adres strony pojawi się przy zakończonym zadaniu.

Rejestr leków odświeża się codziennie. GitHub wyłącza harmonogram po 60 dniach bez zmian w repozytorium; wtedy włącz go ponownie w **Actions**.

## Bezpieczeństwo i prywatność

- Nie ma kont ani statystyk, a spis leków nie trafia na serwer. W repozytorium nie ma żadnych kluczy. Spis leków i zdjęcia zostają w IndexedDB na urządzeniu.
- Content-Security-Policy pozwala kodowi strony łączyć się tylko z własnym serwerem, z rejestrem leków (ulotki) z Workerem (ulotki EMA) i z api.anthropic.com (tylko po dodaniu własnego klucza).
- Skaner i czytnik PDF są w repozytorium (`site/vendor`), bez zewnętrznych CDN. Wersje: zxing-wasm 3.1.9, pdfjs-dist 6.5.438, @anthropic-ai/sdk 1.25.0 (spakowany esbuild), tesseract.js 7.0.0 z danymi pol 4.0.0_best_int, Onest 6.0.1.
- Kopia zapasowa może być zaszyfrowana hasłem (PBKDF2, AES-256-GCM).
- Akcje GitHub są przypięte do konkretnych commitów i mają minimalne uprawnienia.

Każdy, kto ma odblokowany telefon, zobaczy apteczkę. Chroni ją blokada ekranu telefonu.

## Dane

Rejestr Produktów Leczniczych, dane.gov.pl, licencja CC BY 4.0, przetworzone przez `build/data.mjs`. Nazwy suplementów: rejestr produktów objętych powiadomieniem (GIS), dane.gov.pl, zbiór 3472, CC0 1.0. Zgłoszenie do GIS nie potwierdza działania ani bezpieczeństwa produktu. Rejestr leków nie obejmuje suplementów, kosmetyków ani wyrobów medycznych. Aplikacja nie jest wyrobem medycznym i nie zastępuje porady lekarza ani farmaceuty.

## Uruchomienie lokalne

    npx serve site
    node build/data.mjs   # odświeża dane

## Worker z ulotkami

`worker/index.js` przekazuje aplikacji ulotki z Europejskiej Agencji Leków (EMA) i ze strony Polpharmy (niekomercyjnie, po sprawdzeniu kodu kreskowego). Przyjmuje tylko adresy ulotek i tylko z tej aplikacji, niczego nie zapisuje na stałe i nie prowadzi logów. Ulotki z polskiego rejestru też obsługuje, ale rejestr obecnie odrzuca takie zapytania.

Jeden dokument EMA może zawierać kilka ulotek. `site/ulotka.js` wybiera tę o pasującej nazwie, mocy i postaci, a przy wątpliwości nic nie wpisuje.

Porcje suplementów Polpharmy aplikacja pobiera na żądanie ze strony producenta. Spis tych stron tworzy `build/suplementy-pol.mjs`.

Aplikacja na iPhone'a: [ios/README.md](ios/README.md).
