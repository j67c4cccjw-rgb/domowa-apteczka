# Domowa apteczka na iPhone'a

Aplikacja ma w środku wszystkie pliki z folderu `site/`, więc działa bez internetu. Sieci używa tylko do ulotek (EMA, Polpharma, rejestr leków), do odświeżania list leków i suplementów oraz do Claude, jeśli dodasz własny klucz. Wymaga iOS 16.4 lub nowszego.

GitHub buduje ją i testuje w symulatorze po każdej zmianie. Gotowy plik `Apteczka.ipa` jest w [Releases](../../../releases).

## Instalacja

Apple pozwala zainstalować tylko aplikację podpisaną kontem Apple. Plik z Releases nie jest podpisany.

**Mac i zwykłe konto Apple, bez opłat.** Taka instalacja działa 7 dni, potem trzeba ją powtórzyć z Maca. Dane zostają, jeśli nie usuniesz aplikacji z telefonu.

1. Zainstaluj Xcode z App Store i pobierz to repozytorium.
2. Otwórz `ios/Apteczka.xcodeproj`. W Xcode → Settings → Accounts dodaj swoje konto Apple.
3. Kliknij projekt Apteczka → Signing & Capabilities i wybierz swój Team. Gdy Xcode zgłosi zajęty identyfikator, dopisz coś na jego końcu.
4. Podłącz iPhone'a kablem, wybierz go na górze okna i kliknij ▶. Telefon poprosi o włączenie trybu dewelopera (Ustawienia → Prywatność i ochrona).
5. Zaufaj sobie jako autorowi: Ustawienia → Ogólne → VPN i urządzenia.

**Apple Developer Program, 99 USD rocznie.** Pozwala instalować przez TestFlight i App Store, bez odnawiania co 7 dni.

## Przeniesienie leków

Aplikacja i strona mają osobne dane. Na stronie wybierz Ustawienia → Zapisz kopię, a w aplikacji Ustawienia → Wczytaj kopię.

## Budowa

- `Apteczka/Files.swift` podaje pliki pod adresem `apteczka://app/` i pobiera ulotki tylko z dozwolonych adresów.
- `Apteczka/WebController.swift` obsługuje okno, aparat i zapis kopii. Strony z internetu otwierają się w Safari.
- `ApteczkaTests/` sprawdza całość w symulatorze.
