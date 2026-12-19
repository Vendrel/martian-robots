# Martian Robots – projekt-topológia

## Hatókör és olvasási szabály

- Forrásigazság: a `dist/` alatti, közvetlenül telepített kód és a hozzá tartozó `tools/` ellenőrzések. Ez a fájl navigációs index, nem teljes hívási gráf.
- A GitHub Pages és a Chrome-bővítmény ugyanabból a `dist/` könyvtárból készül; nincs külön build-lépés vagy forráskönyvtár.
- Frissítsd ezt a térképet ugyanabban a diffben, ha funkció, külső szerződés, adatáramlás, megosztott belépési pont vagy kritikus invariáns változik.

## Funkciók

[F] Rover-felvételek betöltése és 360° panoráma
  Leírás: a felhasználó rovert és Sol-t választ, az alkalmazás a használható kamerageometriájú képekből helyszínhez kötött panorámát rajzol.
  → [M] `dist/index.html` → `dist/app.js`
  → [FN] `loadLocationPanorama()` → `fetchRoverImages()` → `normalizeRoverImage()` → `model()`
  → [M] `dist/panorama-selection.mjs` (`selectPanoramaCandidates()`)
  → [D] `s` alkalmazásállapot: rover, kért Sol, helyszínek, panorámaképek, nézet és szűrők
  ↔ [X] NASA MSL Raw Images API; NASA Mars 2020 RSS API; MER PDS-archívum
  ! Csak érvényes CAHV/CAHVOR/CAHVORE geometriájú és tényleges képmérettel egyező termék kerülhet a panorámába; az elavult aszinkron eredményeket a `loadEpoch` elveti.

[F] Helyszín- és nézetnavigáció
  Leírás: szomszédos Sol-ok felvételeiből helyszínek képzése, 2D navigáció, kijelölés, egér-, billentyűzet- és gamepadvezérlés.
  → [FN] `buildLocations()` → `activateLocation()` → `render()`
  → [M] `dist/location-aware-projection.mjs`, `dist/detail-zoom.mjs` (a látható Mastcam/RMI képközéptől függő, időzített zoomhatár)
  → [D] `s.locationTolerance`, `s.selectedLocationIndex`, kameraállapot és kijelölés
  ! A kísérleti helyfüggő eltolás alapértelmezésben minden rovernél tiltott; csak közös, méteres scene-frame-ben értelmezhető.

[F] Kutatási metaadat-gyűjtés és helyi gyorsítótár
  Leírás: Sol-tartomány metaadatainak exportja, majd a bővítményhez csomagolt, tömörített manifestek elsődleges használata.
  → [FN] `runResearchExport()` / `fetchRoverImages()`
  → [M] `dist/mars-data-dump`
  → [D] `dist/<rover>-metadata/<start>-<end>/*.json.gz`, `latest.json`, memória-LRU
  ↔ [X] NASA és PDS metaadatforrások; helyi letöltési könyvtár
  ! A manifest formátuma `mars-rover-360-export/v1`; a rovernek, Sol-nak és képtömbnek validáltnak kell lennie a betöltés előtt.

[F] Képvizsgálat, letöltés és megosztás
  Leírás: képadatlap, rétegek/képek/metadata exportja, panorama-workbench, laposmező-korrekció, visszaállítható URL-állapot.
  → [M] `dist/app.js` export-, workbench-, flatfield- és state-transfer útvonalai
  → [D] böngésző `localStorage`, URL hash, letölthető Blobok
  → [X] NASA/PDS képbájtok; böngésző vágólap- és letöltési API
  ! A böngészőbeli ZIP csak olvasható CORS-forrásból épülhet; az exporthoz hiteladatokat is elő kell állítani.

[F] Crossview diavetítés
  Leírás: egy kiválasztott kamerairányhoz több Sol kompatibilis, azonos tárgyterületet mutató képeinek gyűjtése és megosztása.
  → [M] `dist/app.js` `crossview*` belépési pontjai
  → [D] `crossviewState`, tömörített URL-payload
  ↔ [X] NASA MSL és Mars 2020 metaadat API
  ! A gyűjtési futás azonosítója megakadályozza, hogy egy régi kérés felülírja az új kiválasztást.

[F] Kísérleti 3D nézet és lokális sztereórekonstrukció
  Leírás: extension-környezetben 3D rover-/mesh-/panorámanézet és workerben futó sztereórekonstrukció.
  → [M] `dist/three-d/entry.js` → `viewer.js`, `reconstruction.worker.js`
  → [M] `store.js`, `rover-calibration.js`, `camera-projection.js`, `scene-frame.js`
  → [D] IndexedDB `martian-robots-3d/v1`, kalibrációs rekordok
  ↔ [X] JPL PDS mesh-, stereo- és Rover PLACES-adatok; Chrome opcionális hostengedélyek
  ! A worker eredménye csak azonos rover/Sol/helyszín/kamerakontextus mellett alkalmazható; a 3D kapcsoló jelenleg rejtett (`SHOW2D3DBUTTON = false`).

[F] Szintetikus panorámageometria kutatási mód
  Leírás: csak Chrome-bővítményben, explicit indítással ellenőrzi az aktív Curiosity-helyszín kizárt MASTCAM termékcsalád-társait, és kizárólag igazolt méret-/crop-egyezés mellett készít szintetikus CAHV sidecart.
  → [M] `dist/synthetic-geometry/entry.mjs` → `eligibility.mjs`, `task-pool.mjs`, `matching.mjs`, `iterative-pose.mjs`, `source-cache.mjs`, `feature-cache.mjs`, `feature-store.mjs`, `landmark-matcher.mjs`, `match.worker.js`, `schema.mjs`, `store.mjs`
  → [FN] `initializeSyntheticGeometryMode()` ← `dist/app.js` scene-pillantképe
  → [M] `dist/mars-data-dump` → validált `*-synthetic-geometry-v1.json.gz`
  → [D] IndexedDB `martian-robots-synthetic-geometry/v1`, 24 órás kutatási metaadat-/jellemzőcache, kézzel importált sidecar
  ! Az automatikus, félig áttetsző kutatási előnézet ideiglenes és nem ellenőrzött. A kutatási importált rétegbe csak `accepted`, provenance-szel ellátott, kézzel jóváhagyott sidecar kerülhet; az automatikus tömeges becslés nem kerül elfogadásra. A célzott folyamat saját, helyi mentett réteget használ.

[F] Kézzel irányított kép-lokalizálás
  Leírás: a rejtett kép hozzávetőleges panoráma-pozicionálása, kézzel kiválasztott vagy szögtávolság szerint rendezett referencia SIFT-illesztése, majd kifejezett felhasználói mentés Solonkénti helyi sidecarba.
  → [M] `dist/app.js` rejtett galéria, fókuszált képvezérlő és panoráma-képpont visszavetítés
  → [M] `dist/synthetic-geometry/focused-localization.mjs`, `match.worker.js`, `landmark-matcher.mjs`, `iterative-pose.mjs`, `feature-cache.mjs`, `feature-store.mjs`, `schema.mjs`
  → [M] `dist/mastcam-demosaic.mjs`, `mastcam-demosaic.worker.js` – PDS-címkéhez és forráshash-hez kötött képspecifikus automatikus, másutt RGGB-t alapul kínáló, módosítható és nem kalibrált Bayer-előnézet; legfeljebb egy worker. A mentett panorámaképek kijelölhetők az infópanelhez, a Mastcam-szűrőt követik és teljes fedettséggel a ChemCam RMI alatt rajzolódnak. A webes CORS-korlát esetén közvetlen képes megjelenítés használható hash-ellenőrzés és színesítés nélkül, az infópanelen jelzett korláttal; hash-eltérés nem esik vissza erre.
  → [M] `dist/synthetic-geometry/combined-export.mjs`, `focused-export.mjs`, `store.mjs` – a jóváhagyott geometriák metaadat-only, egy képre vagy a teljes érintett Solokra szűrt exportja; több Sol esetén külön v1 sidecarok gyűjteménye. A kutatási futások és képbájtok nem kerülnek az exportba; a webapp a jóváhagyott Sol-sidecart JSON vagy gzip formában automatikusan, a normál lokális metaadattal együtt betölti; a mars-data-dump Solonként gzipeli és külön syntheticSols indexben katalogizálja.
  → [D] `localStorage` `martian-robots-focused-sift-sidecars-v1`, `mars360-mastcam-demosaic-v1`; külön 24 órás IndexedDB-s színes előnézet cache; kézzel letöltött sidecar JSON
  → [D] A teljes referenciaképen elutasított illesztés durva homográfiája megfelelő feltételek mellett külön cache-elt referenciarészlet újramérését indíthatja; a kivágás és kiválasztás módja a sidecar minőségi adatai közé kerül.
  ! A kamera iránya becslés; a kamera középpontja, torzítása és képi mélységviszonyai nem ismertek. Csak a felhasználó Mentés művelete hagyja jóvá a javaslatot; a mentett képek külön panorámarétege a forrás hash-ét és méretét ellenőrzi. Helyszínváltás és lapelhagyás megszakítja a workert; a tömeges és célzott SIFT-munka nem indulhat egyszerre.

[F] Webes és Chrome-bővítményes terjesztés
  Leírás: a statikus alkalmazás GitHub Pagesre kerül, vagy Manifest V3-bővítményként nyílik meg.
  → [M] `.github/workflows/deploy-pages.yml` → [M] `tools/verify-runtime.mjs` → `dist/`
  → [M] `dist/manifest.json` → `dist/extension-background.js` → `index.html`
  ! A `verify` job sikerének feltétele a Pages-deploy; a `dist/` a kiadási artefaktum és egyben a szerkesztett futtatókód.

## Megosztott csomópontok

[M] `dist/app.js`
  Leírás: a 2D alkalmazás fő vezérlője; itt van az állapot, a NASA-kérések ütemezése, kamera-geometria, Canvas-renderelés, UI és az exportok többsége.
  ← Rover-felvételek betöltése és 360° panoráma
  ← Helyszín- és nézetnavigáció
  ← Kutatási mód, exportok, Crossview és flatfield
  → `dist/three-d/entry.js`, `dist/panorama-selection.mjs`, `dist/location-aware-projection.mjs`
  ! Bármely módosítása több felhasználói útvonalat érinthet; célzott regressziós teszt és kézi böngészőellenőrzés szükséges.

[M] `nasaRequestScheduler` a `dist/app.js` fájlban
  Leírás: NASA-kérések soros ütemezése, 429/5xx és hálózati újrapróbálása, rövid válaszcache-e és UI-állapota.
  ← Normál panoráma, kutatási mód, Crossview, képkeresés és export
  → [X] NASA API-k
  ! Új NASA-végpontot ezen át kell kötni, különben kimarad a rate-limit- és hibakezelésből.

[M] `dist/panorama-selection.mjs`
  Leírás: tiszta, Canvas- és DOM-független panorámajelölt-választás; jobb sztereó szem és duplikált nézetek kiszűrése.
  ← Normál panoráma és 3D-forrásjelölés
  ← [M] `tools/panorama-selection-regression.mjs`
  ! Azonos nézetnél a prioritásos termék nyer, azonos prioritásnál az újabb felvétel marad.

[M] `dist/location-aware-projection.mjs`
  Leírás: tiszta, méter-alapú helyszíneltolási számítások; a feature flag mögötti kísérleti út.
  ← Helyszín- és nézetnavigáció
  ← [M] `tools/location-aware-projection-regression.mjs`
  ! Helyszínek közti eltolás csak validált, közös scene-frame-ben engedélyezhető.

[M] `dist/metadata-panel.mjs`
  Leírás: külső rover-metaadatok sorainak és forráslinkjének biztonságos DOM-határa.
  ← Képvizsgálat és képkeresés
  ← [M] `tools/metadata-panel-regression.mjs`
  ! A NASA/PDS-értékek csak `textContent`-ként kerülhetnek a metadata panelbe; az eredeti forráslink csak engedélyezett NASA/JPL `https:` hostra mutathat.

[M] `dist/state-transfer.mjs`
  Leírás: a megosztott URL/hash állapot tiszta, determinisztikus kódolása és validált beolvasása.
  ← Képvizsgálat, megosztás és state-transfer modál
  ← [M] `tools/state-transfer-regression.mjs`
  ! Az importált állapotnak ismert rovert és pozitív egész Sol-t kell tartalmaznia.

[M] `dist/synthetic-geometry/`
  Leírás: DOM-tól független eligibility-, feature-matching- és sidecar-szerződés, extension-only pixel-olvasási worker, futássor és kutatási panel.
  ← Szintetikus panorámageometria kutatási mód
  ← [M] `tools/synthetic-geometry-regression.mjs`
  ! Nem generál CAHVOR(E)-t és nem ír NASA-metaadatot; az iteratív CAHV előnézet és feature-mérés kizárólag kísérleti, nem jóváhagyott geometria. Az importálható eredmény csak `synthetic: true` és kötelező provenance mellett érvényes.

[M] `tools/verify-runtime.mjs`
  Leírás: a saját runtime JavaScript-fájlok szintaktikai és a tiszta modulok regressziós ellenőrzésének egyetlen Node belépési pontja.
  ← GitHub Pages `verify` job
  → panorámajelölt-, helyfüggő vetítés-, metadata-panel- és state-transfer regresszió
  ! A `dist/vendor/` vendorizált kód, ezért nem része a projekt saját runtime ellenőrzésének.

[M] `dist/three-d/store.js`
  Leírás: 3D kalibrációk normalizálása és IndexedDB-perzisztenciája.
  ← Kísérleti 3D nézet
  ! A formátumverziók inkompatibilitásakor az alapértelmezett, biztonságos kalibrációra kell visszaállni.

## Technikai topológia

[FN] `loadLocationPanorama()` — `dist/app.js`
  Leírás: a normál panoráma életciklusának fő belépési pontja.
  ← Rover/Sol választó, léptetés, megosztott URL és kutatási folyamat
  → `fetchRoverImages()` → `buildLocations()` → `activateLocation()` → `render()`
  ! Minden aszinkron fázisnak tiszteletben kell tartania a `s.loadEpoch` érvényességét.

[FN] `fetchRoverImages(rover, sol)` — `dist/app.js`
  Leírás: cache-first adapterválasztás a négy roverhez.
  ← `loadLocationPanorama()`, kutatási és Crossview folyamat
  → csomagolt manifest → statikus cache → MSL API / Mars 2020 RSS / MER PDS
  ! Ismert érvénytelen Sol vagy letiltott NASA-metaadat esetén nem indíthat élő kérést.

[FN] `render()` — `dist/app.js`
  Leírás: az aktív képrétegek Canvas 2D rajzolása, cullingja, hit-testje és adaptív minősége.
  ← navigáció, képletöltés, szűrés, flatfield és helyszínváltás
  → `orderedActiveImages()` → occlusion-terv → `warp()`
  ! A Canvas mérete és a CAHVOR(E) mesh-felbontás csak az adaptív render-minőségi szinteken át változhat.

[FN] `initializeThreeDMode()` — `dist/three-d/entry.js`
  Leírás: a rejtett 3D UI és a 2D állapotból készített, időbélyegzett 3D kontextus összekötése.
  ← `dist/app.js`
  → `createThreeDViewer()`, `runStereoWorker()`, IndexedDB, PDS-mesh keresés
  ! A régi sztereóeredmény nem írhatja felül az új 2D helyszínt.

[FN] `selectPanoramaCandidates()` — `dist/panorama-selection.mjs`
  Leírás: renderelhető jelöltek determinisztikus választása.
  ← `panoramaProducts()` a `dist/app.js` fájlban
  ← `tools/panorama-selection-regression.mjs`

[FN] `extractStateTransferParams()` — `dist/state-transfer.mjs`
  Leírás: URL-ből, queryből vagy hashből állapotparaméterek kiemelése és rover/Sol validálása.
  ← State-transfer import
  → `history.replaceState()` → panorámaállapot visszaállítása

[FN] `initializeSyntheticGeometryMode()` — `dist/synthetic-geometry/entry.mjs`
  Leírás: a rejtett extension-kutatási panelt, a soros bitmap-ellenőrzést és a sidecar-exportot kapcsolja a 2D helyszínpillanatképhez.
  ← `dist/app.js`
  → aktív helyszín összes érvényes kamerageometriája → műszerfüggetlen képi mérés állítható párhuzamos workerkerettel; külön termékcsalád-transzfer → `matching.mjs`/`match.worker.js` → `createSidecar()`
  ! A futás `loadEpoch`/helyszínváltáskor és oldalelhagyáskor leáll; Cancel megszakítja a várakozásokat, a GPU-eszközt és workert lezárja, szünetben az aktív párok befejezése után a GPU-worker felszabadul. A GPU-visszaesés eszközhiba után soros, új GPU-próba csak újbóli bekapcsolással indul. A normál renderhez kizárólag felhasználói rétegkapcsolás után, validált lokális sidecar csatlakozhat.
  ! A Sol-metaadatok és képenkénti SIFT-jellemzők 24 órás, korlátos kutatási IndexedDB-cache-ben maradhatnak Cancel után; azonos, még érvényes bemeneten a befejezett párok is újrahasználhatók. A kivonást futásonként egy tartós worker és korlátos RAM-cache osztja meg; a párosítás alapértelmezésben CPU-n fut. Külön, kísérleti GPU-kapcsoló esetén egy megosztott GPU-worker és teljes CPU-fallback szolgálja ki a párokat; a backend a szüneteltetett, aktív pár nélküli futásban is váltható. A kivonási és párhuzamos másolási memória külön költség.
  ! Visszaállításkor a tartós helyszín- és referenciapillanatképnek egyeznie és érvényesnek kell lennie, majd a futás az aktuális epochhoz kötődik; a lejárt szünet nem folytatható; cache-adat nem elfogadott sidecar.
  ! A kért párhuzamosság 1–10 képpár, alapértelmezésben 10; a RAM-becslés alapján számolt, ennél kisebb effektív keretet a task pool érvényesíti. A felhasználó által megadott opcionális RAM-méret böngészőbeli localStorage-ban marad. A böngésző nem látja megbízhatóan a szabad fizikai memóriát; csökkentés és szünet alatt az aktív párok befejeződnek. A részleges jelöltmérések a futásállapotba kerülnek.
  ! A Start az aktív Curiosity-helyszín Sol-jainak rejtett Mastcam-forrásait előbb összegyűjti, majd minden kizárt jelöltet az aktív helyszín minden érvényes geometriás referenciájával összevet. A gyűjtési hiba leállítja a futást, nem ad megtévesztő részleges eredményt.
  ! A worker a célkép 4×4-es térbeli blokkjaiból már a solverhez használt homográfia előtt különíti el az illesztő- és visszatartott pontokat; elégtelen halmaz esetén nem ad pózt. A cél kamerahelye, torzítása és főpontja továbbra sem ismert, ezért a visszatartott residual sem igazolt iránypontosság.
  ! A helyi OpenCV/SIFT WASM-mérő projektív képponttranszformációt ad a referencia geometriájára; az áttetsző, nem validált előnézet ugyanazon `warp()` hálón rajzolódik. Ez lokális átfedési hipotézis, nem ismert kameraközéppont, térbeli mélység vagy importálható geometria. A csak helyszínhez kötött fizikai eltolás továbbra is az alkalmazás meglévő kapcsolóit és a referencia helyadatát használja.

## Változtatási ellenőrzőlista

- [ ] Érint-e NASA/PDS végpontot, manifestformátumot, Chrome-engedélyt, `localStorage`- vagy IndexedDB-szerződést?
- [ ] Érint-e `loadLocationPanorama()` → `fetchRoverImages()` → `activateLocation()` → `render()` kapcsolatot vagy a `loadEpoch` invariánst?
- [ ] Módosul-e a panorámajelölt-választás, helyszíneltolás vagy 3D-kamerakontextus? Ha igen, frissül-e a megfelelő regressziós teszt?
- [ ] A szintetikus geometria csak extensionben, explicit indítással fut-e, és a sidecaron kívül változatlan marad-e a canonical manifest?
- [ ] Futtattad-e legalább a szintaktikai ellenőrzést, a két tiszta modul tesztjét és a releváns kézi böngésző-forgatókönyvet?
