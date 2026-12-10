# Változásnapló

## 1.0 – 2026-12-10

Első verzió.

- Lokális, ékezet- és ragtűrő magyar keresés a WP REST API indexén (380 recept)
- Háromsávos találatkezelés: `hit` / `weak` / `miss`, AI csak a bizonytalan sávban
- AI réteg n8n + Claude Haiku, URL-visszaellenőrzéssel
- Naplózás Google Sheetbe, hétfői összefoglaló e-mail
- Arculat az Elementor globális palettájából (#3E3023, #EA5153, #C1A468, Playfair Display + Poppins)
- A naplózó beacon `text/plain` tartalomtípussal megy, hogy ne kelljen CORS preflight

## 1.0.1 – 2026-12-10

- A widget mostantól WordPress bővítményként települ, nem `functions.php` kóddal
- Beállítási oldal: ki/be kapcsoló, teszt mód (csak adminoknak), webhookok, küszöbök
- Jelzés az admin sávban, ha a kereső ki van kapcsolva vagy teszt módban van
- A JS a `window.MESINASI_AI_CFG` globálisból veszi át a beállításokat
- A három n8n workflow létrehozva az éles példányon (inaktívan, hitelesítésre várva)

## 1.1.0 – 2026-12-10

- Automatikus frissítés a GitHub repóból (`update.json`)
- A widget stílusai védettek a téma CSS-ével szemben
- Telepítéskor teszt módban indul (csak adminoknak látszik)

## 1.1.1 – 2026-12-10

- Kisebb panel (350×470), amely mindig az alsó hirdetéssáv fölé igazodik
- Mobilon nem teljes képernyős: az alsó hirdetés és a fejléc látható marad

## 1.1.2 – 2026-12-10

- „Frissítés keresése" link a Bővítmények oldalon, azonnali ellenőrzéssel
- A frissítési adatok gyorsítótára 6 óra helyett 1 óra; az „Ellenőrzés újra" megkerüli

## 1.1.3 – 2026-12-10

- Próbakiadás a GitHub-frissítő ellenőrzéséhez (működésbeli változás nincs)

## 1.1.4 – 2026-12-10

- Mobilon a panel szélessége a látható területhez igazodik, a küldés gomb nem lóg ki

## 1.2.0 – 2026-12-10

- Védett AI-végpont a WordPressen át (`/wp-json/mesinasi-ai/v1/ask`): az n8n-cím és a titkos kulcs nem kerül ki a böngészőbe
- Korlát IP-címenként (alapból 8 AI-kérés / 10 perc) és napi plafon (alapból 300)
- A beállítási oldal mutatja az aznapi AI-kérések számát

## 1.3.0 – 2026-12-10

- Az AI a blog teljes tartalomlistáját kapja meg (a szerver állítja össze, 1 órás gyorsítótárral), és jelentés alapján választ
- A beépített kereső csak akkor válaszol egyedül, ha a keresés rövid, kulcsszavas, és minden szava megvan a találat címében
- Mondatszerű vagy kérdőjeles keresés mindig az AI-hoz megy

## 1.3.1 – 2026-12-10

- A köszöntő szöveg, a javaslatgombok és a beviteli mező példaszövege a beállítási oldalon szerkeszthető

## 1.3.2 – 2026-12-10

- Egységes 12 képpontos lekerekítés (gomb, panel, buborékok, találatkártyák, javaslatgombok, beviteli mező)
