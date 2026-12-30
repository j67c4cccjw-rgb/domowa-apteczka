// Historia zmian, najnowsza na górze. Pierwszy wpis to bieżąca wersja: dopisz nowy przy każdej zmianie widocznej w aplikacji.
export const ZMIANY=[
  {v:'1.14',d:'30.12.2026',t:['Szyfrowana synchronizacja między urządzeniami. Włączysz ją w Ustawieniach.','Przypomnienia o kończących się terminach ważności, także przy zamkniętej aplikacji.']},
  {v:'1.13',d:'30.12.2026',t:['Osobna aplikacja na iPhone’a. Sama pobiera ulotki także prosto z rejestru leków.']},
  {v:'1.12',d:'30.12.2026',t:['Gdy nie da się pobrać dawkowania, aplikacja prosi w tym samym oknie o porcję na dzień dla dzieci, nastolatków i dorosłych.']},
  {v:'1.11',d:'30.12.2026',t:['Suplementy: przycisk „Pobierz porcję z internetu”, także dla zapisanych wpisów. Aplikacja mówi wprost, gdy producent nie udostępnia porcji.']},
  {v:'1.10',d:'30.12.2026',t:['Suplementy Polpharmy (np. Ibuvit, Żuravit, Acidolac): porcja, składniki i ostrzeżenia uzupełniają się same po skanie lub wyborze nazwy.']},
  {v:'1.9',d:'30.12.2026',t:['Numer wersji i lista zmian w Ustawieniach.']},
  {v:'1.8',d:'30.12.2026',t:['Suplementy: nazwy z rejestru GIS, porcja i składniki ze zdjęcia etykiety.','Ostrzeżenie, gdy ten sam składnik jest w kilku produktach.','Przycisk instalacji na Androidzie. Usunięto skrót „Ulotka”.','Niezapisany formularz wraca, gdy telefon zamknie aplikację w tle.']},
  {v:'1.7',d:'30.12.2026',t:['Zapis działa także po powrocie z aparatu lub innej aplikacji.']},
  {v:'1.6',d:'29.12.2026',t:['Nowy adres: domowa-apteczka.artursykut.workers.dev.']},
  {v:'1.5',d:'29.12.2026',t:['Automatyczne dawkowanie leków Polpharmy ze strony producenta.']},
  {v:'1.4',d:'29.12.2026',t:['Automatyczne dawkowanie leków z Europejskiej Agencji Leków.','Wybór właściwej ulotki, gdy w pliku jest ich kilka.']},
  {v:'1.3',d:'29.12.2026',t:['Opcjonalne zbieranie dawkowania przez Claude z własnym kluczem.']},
  {v:'1.2',d:'29.12.2026',t:['Odczyt dawkowania ze zdjęcia papierowej ulotki.']},
  {v:'1.1',d:'29.12.2026',t:['Próba automatycznego pobierania ulotki z rejestru leków.']},
  {v:'1.0',d:'28.12.2026',t:['Pierwsza wersja: skaner kodów, terminy ważności, kopia zapasowa.']},
];
export const WERSJA=ZMIANY[0].v;
