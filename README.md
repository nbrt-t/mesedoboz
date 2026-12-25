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
- **Lejátszás:** a Nemzeti Archívum hangjai FairPlay DRM-mel védett HLS streamek. Az app ezeket
  **natív lejátszóval** (AVPlayer + AVContentKeySession, `modules/nava-player`) játssza le, a hivatalos
  lejátszóval azonos licenckéréssel (`/keyosproxy`). Azért natív, mert a Képernyőidő állásidőben a
  WebView-ban megnyitott weboldalakat engedélyezett appon belül is letiltja (homokóra), a natív
  lejátszást viszont nem. A beágyazott webes lejátszó tartaléknak megmaradt (és ezt használja az Expo Go).
  - a webes lejátszónál minden link és felugró ablak tiltva, csak engedélyezett hosztok töltődhetnek be;
  - egy rész végén automatikusan indul a következő, és az app megjegyzi, hol tartott a gyerek;
  - zárolási képernyő / Vezérlőközpont: borító, lejátszás/szünet, következő/előző.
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

## Build és telepítés (Apple Developer Program + Expo EAS, Mac nélkül)

Az app **Ad Hoc** aláírással, az [Expo EAS](https://docs.expo.dev/build/internal-distribution/) felhős
buildjével készül. Nem kerül az App Store-ba; csak a regisztrált családi telefonokon fut, és **1 évig** érvényes.

Egyszeri beállítás (a gépen, ahol a projekt van):

```sh
npm install
npx eas-cli login            # vagy EXPO_TOKEN környezeti változó
npx eas-cli init             # Expo projekt létrehozása / összekötése
```

Telefon hozzáadása (telefononként egyszer):

```sh
npx eas-cli device:create    # ad egy linket / QR-kódot
```

A linket a telefonon Safariban kell megnyitni → profil letöltése → Beállítások → *Profil letöltve* →
Telepítés. Új tagságnál az Apple 24–72 óráig is feldolgozhatja az új eszközt.

Build (az új eszközök bekerülnek a profilba):

```sh
npx eas-cli build -p ios --profile family --non-interactive --refresh-ad-hoc-provisioning-profile
```

App Store Connect *Team* API-kulcs kell hozzá (`EXPO_ASC_API_KEY_PATH`, `EXPO_ASC_KEY_ID`,
`EXPO_ASC_ISSUER_ID`, `EXPO_APPLE_TEAM_ID`, `EXPO_APPLE_TEAM_TYPE=INDIVIDUAL`). Kulcsot és tokent
soha ne commitolj.

A build végén kapott linket a telefonon megnyitva telepíthető az app. Első indítás előtt:
Beállítások → Adatvédelem és biztonság → **Fejlesztői mód** be (Ad Hoc appokhoz kell).

- Új tartalomhoz **nem kell build**: elég a `catalog.json`.
- Új telefonhoz: `device:create`, majd új build.
- Évente egyszer (a profil lejárta előtt) új build + újratelepítés.

Helyi fejlesztés: `npx tsc --noEmit`; iOS-re futtatni csak Macen lehet (`npx expo run:ios`).

## Képernyőidő / Állásidő kivétel

Szülő telefonján (Családi megosztás) vagy a gyerek telefonján: **Beállítások → Képernyőidő →
Mindig engedélyezett** → `+` Mesedoboz. Sideloadolt appok is megjelennek a listában.

Figyelem:
- A natív lejátszót a webes szűrés nem érinti. A webes (tartalék) lejátszónál: ha a **Tartalom és adatvédelem → Webes tartalom** „Csak engedélyezett weboldalak” módban van,
  az a WebView-t is érinti. Ilyenkor engedélyezd: `nemzetiarchivum.hu`, `nava.hu`, `keyos.com`
  (videókhoz: `youtube-nocookie.com`, `youtube.com`, `googlevideo.com`, `ytimg.com`).
- Frissítéskor (új build telepítése) a kivétel megmarad; törlés + újratelepítés után újra fel kell venni.
