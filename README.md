# mesinasi.hu – AI receptkereső

Arculathű kereső widget a [mesinasi.hu](https://mesinasi.hu) receptbloghoz, a gyenge
WordPress kereső helyett. A látogató természetes nyelven kérdez, és 2–3 konkrét
recept-linket kap – a válasz mindig az oldalra visz, nem a chatben adja ki a receptet.

## Felépítés

| Réteg | Mit csinál | Költség |
|---|---|---|
| 0. Lusta betöltés | Semmit nem tölt le, amíg a látogató meg nem nyitja | 0 |
| 1. Index | 380 recept a WP REST API-ból, 24 órás böngésző-cache | 0 |
| 2. Lokális keresés | Ékezet- és ragtűrő magyar pontozás, szinonimák, kategória-szándék | 0 |
| 3. AI tartalék | Csak bizonytalan vagy üres találatnál: n8n → Claude Haiku | pár Ft/hívás |

A kérdések nagy része a 2. rétegben megoldódik API-hívás nélkül. Az AI csak a maradékra fut.

**A tudástár nem statikus feltöltés**, hanem élőben épül a WordPress REST API-jából,
így új recept esetén magától naprakész – nincs mit karbantartani rajta.

## Fájlok

```
wordpress-plugin/mesinasi-ai-kereso/        a WordPress bővítmény (ez a forrás)
wordpress-plugin/mesinasi-ai-kereso.zip     telepíthető csomag
n8n/1-mesinasi-ai.json                      AI válasz (csak bizonytalan találatnál hívódik)
n8n/2-mesinasi-log.json                     keresés-naplózás Google Sheetbe
n8n/3-mesinasi-heti-riport.json             hétfői összefoglaló e-mail
scripts/n8n-export.sh                       workflow-k visszamentése az élő n8n-ből
```

A widget JS-e a bővítményen belül van (`assets/mesinasi-ai-kereso.js`) – nincs külön
másolat, hogy ne tudjon szétcsúszni.

## Telepítés

1. WordPress → Bővítmények → Új hozzáadása → Bővítmény feltöltése →
   `wordpress-plugin/mesinasi-ai-kereso.zip` → Telepítés → Bekapcsolás
2. Beállítások → AI receptkereső
3. A három `n8n/*.json` importálása az n8n-be
4. Google Sheet `Naplo` munkalappal, fejléc:
   `idopont · datum · statusz · kerdes · talalatok · pontszam · legjobb · oldal · session`
5. A két Google Sheets node-ban cseréld ki az `IDE_A_GOOGLE_SHEET_ID` értéket
6. `ANTHROPIC_API_KEY` env változó az n8n-ben
7. Az e-mail node-ban SMTP hitelesítés, valamint a feladó és a címzett (`IDE_AZ_EMAIL_CIM@example.hu` cseréje)

A widget a webhookok nélkül is működik: töröld a két URL-t a `CFG` blokkból,
és marad a lokális keresés – nulla költséggel.

## Ki- és bekapcsolás (Emesének)

Három szint, a leggyorsabbtól:

1. **Beállítások → AI receptkereső → „Bekapcsolva" pipa ki.**
   A widget azonnal eltűnik. Semmi nem vész el, bármikor visszakapcsolható.
2. **„Csak a bejelentkezett adminoknak" (teszt mód).**
   Átdolgozás közben is maradhat élesben: az admin látja és próbálhatja, a látogatók nem.
3. **A bővítmény kikapcsolása a Bővítmények oldalon.** Teljes leállítás, a beállítások megmaradnak.

Ha a kereső ki van kapcsolva vagy teszt módban van, az admin sáv tetején megjelenik egy
jelzés, hogy ne maradjon véletlenül kikapcsolva.

A beállítási oldalon állítható még: hány kérdés után záruljon le a beszélgetés, hány
receptet ajánljon, a kapcsolati oldal címe, és a két n8n webhook. Ha a webhookokat
üresen hagyod, a kereső attól még működik – marad a beépített, ingyenes keresés.

## Frissítés

A bővítmény a repó gyökerében lévő `update.json`-t figyeli. Új verzió kiadása:

```bash
./scripts/release.sh 1.1.1 "Mi változott"
git add -A && git commit -m "1.1.1" && git push
```

Ezután a WordPress a Bővítmények oldalon felkínálja a frissítést (legkésőbb néhány órán
belül, vagy azonnal a Vezérlőpult → Frissítések → „Ellenőrzés újra" gombbal).

## Karbantartás

### A keresési szótár hangolása

A tipikus módosításhoz nem kell a logikához nyúlni. A fájl tetején, a `CFG` alatt:

- `CAT_HINT` – kategória-szándék kulcsszavai
- `SYN` – szinonimák és köznyelvi változatok
- `STOP` – kérdőszavak és konyhai igealakok, amik nem hordoznak keresési jelentést
- `SUF` – magyar toldalékok a tőre hántáshoz

**A munkamenet:** a heti riport visszaadja az elakadt kereséseket (`miss`, `weak`).
Ezekből jellemzően egy-két új szinonima vagy stopszó hiányzik. Bővíted a listát,
feltöltöd a fájlt, és a bővítmény `filemtime`-os verziószáma miatt mindenki
a friss verziót kapja – nem ragad be a régi a böngésző cache-éből.

### Naplózási állapotok

| Állapot | Jelentés |
|---|---|
| `hit` | biztos találat, AI nélkül |
| `weak` | talált, de bizonytalanul – tartalomhiányt jelez |
| `ai` | az AI réteg válaszolt |
| `miss` | nincs találat – ez a legértékesebb, ebből lesz új recept |
| `click` | a látogató megnyitotta a receptet – ez méri, hogy a widget visz-e be oldalmegtekintést |

### Hangolási küszöbök

- `GOOD_SCORE` (4.0) – e fölött lokális válasz, AI-hívás nélkül. Emeld, ha túl magabiztos.
- `MIN_SCORE` (2.0) – ez alatt nincs használható találat.
- `MAX_TURNS` (5) – ennyi kérdés után lezárul. Ez kereső, nem csevegő.

### n8n mentés

Az n8n Community Editionnek nincs érdemi workflow-verziótörténete, ezért a
`scripts/n8n-export.sh` visszamenti az élő workflow-kat ebbe a repóba:

```bash
N8N_URL=https://n8n.connectsoft.hu N8N_API_KEY=xxx ./scripts/n8n-export.sh
git add n8n && git commit -m "n8n: workflow mentés"
```

## Amit szándékosan nem tartalmaz

Nincs benne hirdetéskattintásra utaló mondat, és ne is kerüljön bele. Az AdSense
szabályzat a közvetett buzdítást is tiltja ("támogass minket", "nézd meg a
támogatóinkat"), és szabályzatsértés esetén a fiók bezárható. A widget másképp termel:
minden válasz 2–3 recept-linkre vezet, így ugyanabból a látogatóból több
oldalmegtekintés és több szabályos hirdetésmegjelenítés lesz. Ezt méri a `click` állapot.

## Védelem az AI-költség ellen

Az AI-folyamat címe nyilvános webhook lenne, ezért a bővítmény (1.2.0-tól) saját végponton
keresztül továbbítja a kéréseket:

- A widget a `/wp-json/mesinasi-ai/v1/ask` végpontot hívja, nem az n8n-t.
- A bővítmény `X-Mesinasi-Key` fejlécben titkos kulcsot küld az n8n-nek; az n8n webhook
  „Header Auth" hitelesítése ugyanezt a kulcsot várja. A kulcs csak a szerveren van meg.
- Korlát IP-címenként (alapból 8 AI-kérés / 10 perc) és napi plafon (alapból 300).
  A korlát fölött a kereső hibaüzenet nélkül, AI nélkül működik tovább.
- Végső biztosíték: költési limit az Anthropic konzolban.

A naplózó webhook nyilvános marad; azzal költséget nem lehet okozni.

## Biztonsági megfontolások

- A webhookok csak a `https://mesinasi.hu` originról fogadnak kérést (CORS).
- Az AI réteg **csak** a widget által beküldött jelöltek közül választhat; a workflow
  visszaellenőrzi az URL-eket, így nem tud kitalált oldalra irányítani.
- Az API kulcs env változóból jön, nem a workflow JSON-be égetve.
- A napló csak a kérdés szövegét rögzíti, személyes adatot nem.
