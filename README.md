# Mesedoboz

Családi, nem hivatalos iOS app (Expo / React Native), amely **előre kiválasztott** mesékhez,
rádiójátékokhoz és (később) videókhoz ad hozzáférést a gyerekeknek. Nincs böngésző, nincs keresés:
csak az látszik, ami a [`catalog.json`](catalog.json)-ban szerepel.

Első tartalom: **Rumini** (Berg Judit) 10 része a [Nemzeti Archívumból](https://nemzetiarchivum.hu/radio?id=RADIO-cVlVZUFwY0lvaEY0RGtpTnZ6RXdpZz09).

## Hogyan működik

- **Tartalomlista:** az app induláskor (és lehúzásra) letölti a
  `https://raw.githubusercontent.com/nbrt-t/mesedoboz/main/catalog.json` fájlt, és eltárolja.
  Ha nincs net, a legutóbbi (vagy a beépített) listát használja.
  **Új tartalomhoz nem kell új build**: elég a `catalog.json`-t szerkeszteni és pusholni.
- **Lejátszás:** a Nemzeti Archívum hangjai FairPlay DRM-mel védett HLS streamek (`SAMPLE-AES`,
  KeyOS licencszerver), ezért saját natív lejátszó helyett a hivatalos **beágyazott lejátszót**
  (`/radio/embed?id=…`) futtatjuk egy lezárt WebView-ban:
  - a fő keret csak az adott epizód embed-oldalát töltheti be, minden link és felugró ablak le van tiltva;
  - beágyazott részkeretek csak engedélyezett hosztokról jöhetnek (`allowedHosts`);
  - egy rész végén automatikusan indul a következő, és az app megjegyzi, hol tartott a gyerek.
- **Háttérlejátszás:** az `audio` háttérmód be van kapcsolva (lezárt képernyővel is szólhat).

## catalog.json

```jsonc
{
  "version": 1,
  "collections": [
    {
      "id": "rumini",                 // egyedi azonosító
      "title": "Rumini",
      "subtitle": "Berg Judit – rádiójáték",
      "color": "#2E86DE",              // csempe/háttér színe
      "cover": "https://…/kep.jpg",    // borítókép
      "items": [
        // Nemzeti Archívum rádió: a naId az oldal URL-jében lévő ?id=RADIO-… érték
        { "id": "rumini-01", "title": "1. rész", "duration": "25 perc", "type": "nava-radio", "naId": "RADIO-…" },

        // YouTube videó (youtube-nocookie beágyazás)
        { "id": "vid-1", "title": "Valami mese", "type": "youtube", "videoId": "dQw4w9WgXcQ" },

        // Tetszőleges beágyazható oldal; allowedHosts nélkül csak a saját hosztja engedélyezett
        { "id": "x-1", "title": "Egyéb", "type": "embed", "url": "https://…/embed/…", "allowedHosts": ["pelda.hu"] }
      ]
    }
  ]
}
```

## Build (Mac nélkül)

A [GitHub Actions workflow](.github/workflows/ios.yml) macOS runneren `expo prebuild` + `xcodebuild`
segítségével **aláírás nélküli** `Mesedoboz.ipa`-t készít. Az aláírást a SideStore végzi a saját,
ingyenes Apple ID-ddel.

- `main`-re push → build, az IPA az Actions futás artifactjai között.
- `vX.Y.Z` tag push → GitHub Release `Mesedoboz.ipa` + `source.json` fájlokkal.

```sh
git tag v1.0.1 && git push origin v1.0.1
```

Helyi fejlesztés: `npm install`, `npx tsc --noEmit`; iOS-re futtatni csak Macen lehet (`npx expo run:ios`).

## Telepítés a telefonokra (SideStore, ingyenes Apple ID)

1. Telepítsd a **SideStore**-t minden telefonra a hivatalos útmutató szerint
   (https://docs.sidestore.io/docs/installation/prerequisites): App Store-ból **LocalDevVPN**, a gépen
   **iloader** (Windows: + iTunes, Linux: + `usbmuxd`), USB-kábel, Wi-Fi. A pairing file-t az iloader
   teszi fel. Az aláíró Apple ID-nek nem kell egyeznie a telefonon bejelentkezett fiókkal, így a gyerekek
   telefonjára is a szülő Apple ID-jével telepíthető.
2. SideStore → **Sources** → `+` →
   `https://github.com/nbrt-t/mesedoboz/releases/latest/download/source.json`
   (vagy SideStore → My Apps → `+` → a Release-ből letöltött `Mesedoboz.ipa`).
3. Telepítsd a Mesedobozt. A SideStore a bundle ID-t a saját team ID-ddel egészíti ki, ez rendben van.

**Korlátok ingyenes fióknál:** egyszerre legfeljebb 3 sideloadolt app aktív (a SideStore maga is
egynek számít), hetente legfeljebb 10 App ID, és az aláírás **7 napig** érvényes.

### Automatikus 7 napos megújítás

- A SideStore magától is frissít a háttérben, ha a LocalDevVPN be van kapcsolva és van Wi-Fi.
- Ajánlott **Shortcuts automatizálás** (Parancsok → Automatizálás → pl. „Naponta 3:00” vagy
  „Töltőre kerül”), „Futtatás azonnal”, kérdezés nélkül: *VPN bekapcsolása → SideStore „Refresh All”
  → (opcionálisan) VPN kikapcsolása*.
- Ha egyszer mégis lejárna: az app nem indul, de semmi nem vész el, a SideStore-ban egy Refresh megoldja.

## Képernyőidő / Állásidő kivétel

Szülő telefonján (Családi megosztás) vagy a gyerek telefonján: **Beállítások → Képernyőidő →
Mindig engedélyezett** → `+` Mesedoboz. Sideloadolt appok is megjelennek a listában.

Figyelem:
- Ha a **Tartalom és adatvédelem → Webes tartalom** „Csak engedélyezett weboldalak” módban van,
  az a WebView-t is érinti. Ilyenkor engedélyezd: `nemzetiarchivum.hu`, `nava.hu`, `keyos.com`
  (videókhoz: `youtube-nocookie.com`, `youtube.com`, `googlevideo.com`, `ytimg.com`).
- A SideStore minden megújításkor ugyanazt a bundle ID-t használja, így a kivétel megmarad.
  Új Apple ID-re váltás vagy törlés + újratelepítés után viszont újra fel kell venni.
