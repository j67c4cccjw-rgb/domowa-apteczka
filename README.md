# Domowa apteczka

Bezpłatny organizer domowych leków. Działa w przeglądarce, na iPhonie i Androidzie, także bez internetu.

- Skanuje kod kreskowy lub kwadratowy (DataMatrix) i rozpoznaje lek w Rejestrze Produktów Leczniczych.
- Z kodu DataMatrix odczytuje termin ważności.
- Dawkowanie przepisuje dosłownie z ulotki: próbuje pobrać ją z rejestru, a jeśli się nie uda, czyta PDF wskazany przez użytkownika albo zdjęcie papierowej ulotki (rozpoznawanie tekstu na urządzeniu).
- Ostrzega o terminach i o lekach z tą samą substancją czynną.

## Publikacja na GitHub Pages

1. Utwórz publiczne repozytorium i wgraj do gałęzi `main` całą zawartość tego katalogu, razem z ukrytym folderem `.github`.
2. Wejdź w **Settings → Pages** i w polu **Source** wybierz **GitHub Actions**.
3. W zakładce **Actions** uruchom „Publikacja”. Adres strony pojawi się przy zakończonym zadaniu.

Rejestr leków odświeża się codziennie. GitHub wyłącza harmonogram po 60 dniach bez zmian w repozytorium; wtedy włącz go ponownie w **Actions**.

## Bezpieczeństwo i prywatność

- Nie ma serwera, kont, kluczy ani statystyk. Spis leków i zdjęcia zostają w IndexedDB na urządzeniu.
- Content-Security-Policy pozwala kodowi strony łączyć się tylko z własnym serwerem i z rejestrem leków (ulotki).
- Skaner i czytnik PDF są w repozytorium (`site/vendor`), bez zewnętrznych CDN. Wersje: zxing-wasm 3.1.9, pdfjs-dist 6.5.438, tesseract.js 7.0.0 z danymi pol 4.0.0_best_int, Onest 6.0.1.
- Kopia zapasowa może być zaszyfrowana hasłem (PBKDF2, AES-256-GCM).
- Akcje GitHub są przypięte do konkretnych commitów i mają minimalne uprawnienia.

Każdy, kto ma odblokowany telefon, zobaczy apteczkę. Chroni ją blokada ekranu telefonu.

## Dane

Rejestr Produktów Leczniczych, dane.gov.pl, licencja CC BY 4.0, przetworzone przez `build/data.mjs`. Rejestr nie obejmuje suplementów, kosmetyków ani wyrobów medycznych. Aplikacja nie jest wyrobem medycznym i nie zastępuje porady lekarza ani farmaceuty.

## Uruchomienie lokalne

    npx serve site
    node build/data.mjs   # odświeża dane
