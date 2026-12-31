<div align="center">
  <img src="../../assets/brand/leeef-reader-logo.png" alt="Leeef Reader Logo" width="64" height="64" />
  <h1>Leeef Reader</h1>
  <p>
    <b>Open-Source, plattformübergreifender E-Book-Reader mit Ende-zu-Ende-verschlüsselter Private-Cloud-Synchronisierung und nativem MCP – verwandelt deine Bibliothek in eine für KI zugängliche Wissensdatenbank.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?color=eab308&amp;label=Stars" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?color=16a34a&amp;label=Release" alt="Neueste Version" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?color=0284c7&amp;label=Downloads" alt="GitHub Release Downloads" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tianma-if/leeef-reader/ci.yml?branch=main&amp;label=CI" alt="CI-Status" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-2563eb" alt="Lizenz: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-Leeef_Reader-ea4aaa?logo=github-sponsors" alt="Unterstützen" /></a>
  </p>
  <p>
    <a href="../../README.md">English</a> | <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <b>Deutsch</b> | <a href="README.es.md">Español</a> | <a href="README.fr.md">Français</a> | <a href="README.pt-BR.md">Português (Brasil)</a>
  </p>
  <p>
    <a href="#downloads">📥 Downloads</a> &nbsp;|&nbsp;
    <a href="#reading">📖 Leseerlebnis</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ Private-Cloud-Sync</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP &amp; KI</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ Schnelleinrichtung</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ Entwicklerhandbuch</a> &nbsp;|&nbsp;
    <a href="#community">💬 Community</a>
  </p>
  <p>
    <img src="../../assets/readme/leeef-reader-hero-en.webp" alt="Vorschau von Leeef Reader mit mobiler Leseansicht und Desktop-Bücherregal" width="900" />
  </p>
</div>

<a id="downloads"></a>
## Downloads

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/macos-dark.svg" /><img src="../../assets/readme/platforms/macos.svg" alt="Leeef Reader für macOS herunterladen" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Leeef Reader für Windows herunterladen" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/tux-dark.svg" /><img src="../../assets/readme/platforms/tux.svg" alt="Leeef Reader für Linux (x64 AppImage) herunterladen" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="../../assets/readme/platforms/google-play.svg" alt="Leeef Reader bei Google Play holen" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/app/id6805425493"><img src="../../assets/readme/platforms/app-store.svg" alt="Leeef Reader im App Store laden" width="40" height="40" /></a>
</p>

- **macOS**: Universelles Installationspaket unter [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Windows**: x64-Installer unter [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Linux**: x64-AppImage unter [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) ([Linux-Anleitung](../linux.md)).
- **Android**: Über [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader) installieren.
- **iOS / iPadOS**: Über den [App Store](https://apps.apple.com/app/id6805425493) installieren (im chinesischen Festland-App-Store noch nicht verfügbar; Apple-ID einer anderen Region erforderlich).

---

<a id="why"></a>
## Warum Leeef Reader?

Leeef Reader richtet sich an vielseitig interessierte Vielleser mit einer **eigenen lokalen E-Book-Bibliothek** und löst drei hartnäckige Probleme:

- **Kein Plattform-Lock-in für deine Bibliothek**: Kommerzielle Abos synchronisieren zwar Bücher, sperren jedoch jahrelang gesammelte E-Books, Leseverlauf und Textauszüge in ein geschlossenes Ökosystem ein. Deine Bibliothek gehört in deine eigene private Cloud – ohne Abo und ohne Anbieterbindung.
- **Zweiseitiger KI-Wissenskreislauf**: Lesen ist im Kern der Prozess, ein persönliches Wissenssystem aufzubauen. Über natives MCP können externe KI-Agenten sowohl eine gewachsene Bibliothek strukturieren und bereinigen als auch deine Bücher und Auszüge als **externe Wissensquelle** für Texte und Entscheidungen heranziehen.
- **Strukturierte Notizen statt statischer Exporte**: Auszüge und Notizen werden automatisch nach Buch und Kapitel als durchsuchbare Gliederungsnotizen synchronisiert (Echtzeit-Sync zu [EdgeEver](https://github.com/tianma-if/edgeever), Notion und Obsidian), damit du sie dauerhaft nutzen kannst.

---

<a id="reading"></a>
## 1. Leseerlebnis

- **Ultrasanftes Umblättern**: Angetrieben durch GPU-Compositing und natives iOS-/Android-Rendering, mit unterbrechbaren schnellen Wischgesten und Kapitel-Preloading für ruckelfreies Lesen – fingergeführtes Gleit-Umblättern mobil, animiertes Blättern am Desktop sowie kontinuierliches Scrollen.
- **Breite Formatunterstützung & Lesekomfort**: Unterstützt EPUB, PDF (mit **PDF-Reflow** und Randzuschnitt), TXT, MOBI, AZW3 und FB2; inklusive kuratierter Schriftarten, Papier- & Dunkelthemen, **E-Ink-Modus**, Konvertierung zwischen vereinfachtem und traditionellem Chinesisch, TTS-Vorlesefunktion und Oberfläche in 8 gängigen Sprachen.
- **Textauszüge, Zitatkarten & Lesestatistiken**: Herunterzieh-Geste über die ganze Seite zum Setzen/Entfernen von Lesezeichen, buchübergreifende Suche nach Auszügen & Notizen, Markdown-/TXT-Export, teilbare Zitat-Bildkarten sowie Lesestatistiken (Lesezeit, Serien, aktive Tage und Lesegewohnheiten).

<a id="sync"></a>
## 2. Geräteübergreifende Synchronisierung über die eigene Cloud

- **Kontolose, verschlüsselte Synchronisierung in deiner eigenen Cloud**: Verbinde deinen eigenen S3-kompatiblen Speicher (Cloudflare R2, AWS S3, MinIO, andere Cloud-Anbieter oder dein eigenes NAS / VPS) oder WebDAV-Server. Bücher, Cover, Lesefortschritt, Auszüge, Notizen, Lesezeichen und Regale werden vor dem Upload direkt auf dem Gerät Ende-zu-Ende verschlüsselt – ohne Abo-Gebühren oder Anbieterbindung. Bei durchschnittlich ~5 MB pro Buch fasst allein der kostenlose Tarif von Cloudflare R2 rund 2.000 Bücher ohne Egress-Gebühren, abgesichert durch lokalen Versionsverlauf und verschlüsselte Offline-Wiederherstellungspakete.
- **Einmal am Desktop einrichten, direkt über deine Cloud synchronisieren**: Dasselbe WLAN oder QR-Kopplung wird nur ein einziges Mal benötigt, um Cloud-, KI- und Integrationskonfigurationen aufs Smartphone zu übertragen – ganz ohne manuelle Schlüsseleingabe am Handy. Nach der Kopplung synchronisieren Desktop und Smartphone jeweils direkt mit deiner privaten Cloud (S3 / WebDAV), sodass dein Handy auch bei ausgeschaltetem Computer aktuell bleibt; spätere Modellwechsel, Schlüsselrotationen oder Sync-Änderungen am Desktop werden automatisch verschlüsselt über deinen Cloud-Speicher verteilt, ohne jemals neu koppeln zu müssen ([Designdokumentation (zh-CN)](../trusted-device-sync.md)).
- **Ein-Klick-Export, volle Freiheit**: Am Desktop lassen sich einzelne Bücher, Auswahlen oder die gesamte Bibliothek (`Einstellungen → Daten & Backup`) unverschlüsselt als DRM-freie Standard-E-Books samt Regalordnern, Markdown-Notizen und offener `library.json` exportieren – jederzeit frei zu anderen Readern wechseln.
- **Echtzeit-Notizsynchronisierung (EdgeEver / Notion / Obsidian)**: Synchronisiert Auszüge und Notizen in Echtzeit nach Buch und Kapitel mit [EdgeEver](https://github.com/tianma-if/edgeever), Notion oder einem lokalen Obsidian-Vault inklusive Gliederung – aktualisiert nur den verwalteten Auszugsbereich, ohne eigene Texte oder Backlinks zu überschreiben – plus optionale Lesestatistik-Synchronisierung ([Konnektor-Dokumentation (zh-CN)](../note-connectors.md)).

<p align="center">
  <img src="../../assets/example/sync-notes/edgeever.png" alt="Beispiel für automatisch von Leeef Reader nach EdgeEver synchronisierte Textauszüge, gegliedert nach Buch und Kapitel mit Inhaltsverzeichnis" width="820" />
  <br />
  <sub>Beispiel 1: Automatisch nach Buch und Kapitel zu EdgeEver synchronisierte Auszüge mit Gliederung</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion1.png" alt="Leeef Reader Synchronisierung mit einer Notion-Datenbank samt Titel, Autor, Auszugsanzahl, Bewertung und Fortschritt" width="420" />
      <br />
      <sub>Beispiel 2 (Links): Notion-Datenbank mit automatisch gepflegten Metadaten &amp; Auszugszahlen</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion2.png" alt="Leeef Reader Notion-Buchseite mit nach Kapiteln gruppierten Auszügen und Inhaltsverzeichnis" width="420" />
      <br />
      <sub>Beispiel 2 (Rechts): Notion-Buchseite mit Kapitelauszügen &amp; Gliederung</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/obsidian.png" alt="Beispiel für in einen lokalen Obsidian-Vault synchronisierte Auszüge aus Leeef Reader mit YAML-Eigenschaften und Kapitelgliederung" width="820" />
  <br />
  <sub>Beispiel 3: Synchronisierung in einen lokalen Obsidian-Vault – pflegt automatisch YAML-Eigenschaften (Fortschritt, Auszugsanzahl, Tags) und Kapitelgliederung</sub>
</p>

<a id="ai"></a>
## 3. Natives MCP & KI

- **Integrierter lokaler MCP-Dienst**: Auf dem Desktop automatisch aktiviert (jederzeit abschaltbar) – kopiere die Verbindungskonfiguration mit einem Klick, um Claude Code, Codex, Antigravity oder jeden anderen MCP-kompatiblen KI-Agenten anzubinden. Delegiere Massenimporte, Bibliotheksbereinigung, laufende Einsortierung sowie die S3-/WebDAV-Sync-Einrichtung (Änderungen erfordern eine Bestätigung), oder lass deinen Agenten Volltext, Auszüge und Lesestatistiken bei Bedarf als **externe Wissensquelle für Schreiben und Entscheidungen** abfragen.
- **Eigenes KI-Modell mitbringen**: Konfiguriere eine beliebige OpenAI-kompatible API (OpenAI, DeepSeek, OpenRouter usw.) einmal am Desktop – automatisch aufs Smartphone synchronisiert – für buchübergreifende Fragen sowie Textstellen-Erklärungen, Übersetzungen und Kapitelzusammenfassungen direkt beim Lesen.
- **Fern- & Cloud-Zugriff über Tailscale oder Tunneling**: Unterstützt konfigurierbare Bind-Adressen und feste Ports – in Kombination mit Tailscale oder sicherem Tunneling lässt sich der lokale MCP-Server sogar für Remote- oder Cloud-Agenten bereitstellen, für nahtlosen Zugriff unabhängig von Gerät und Standort.

### MCP-Funktionen im Überblick

| Bereich | Fähigkeiten |
| --- | --- |
| **Bibliothek & Metadaten** | Bücher auflisten/durchsuchen, Metadaten & Bibliotheksstatistiken einsehen; lokale E-Books importieren (EPUB / PDF / TXT / MOBI / AZW3 / FB2), Titel/Autor/Beschreibung/Bewertung bearbeiten und Bücher vorläufig löschen (Soft-Delete). |
| **Volltext & Suche** | Inhaltsverzeichnis (TOC) prüfen, Kapitel oder PDF-Seitenbereiche lesen (lädt Cloud-synchronisierte Bücher bei Bedarf nach) und im Volltext eines Buchs oder lokal verfügbarer Bücher mit Kontextausschnitten suchen. |
| **Regale** | Verschachtelte Regalstrukturen einsehen; Regale erstellen, umbenennen, verschieben oder löschen (Bücher bleiben erhalten) sowie Bücher hinzufügen, entfernen oder zwischen Regalen verschieben. |
| **Auszüge & Lesezeichen** | Auszüge/Notizen buchübergreifend mit Kapitelangabe und `leeef-reader://`-Direktlinks auflisten und durchsuchen; Auszüge (löst bei aktiven Notiz-Konnektoren die Synchronisierung aus) und Lesezeichen erstellen, bearbeiten oder löschen. |
| **Fortschritt, Rückblick & Statistik** | Lesefortschritt, spoilerfreie Zusammenfassungen bis zur gespeicherten Position (mit Fortsetzen-Link), Leseserien, Wochentags-/Uhrzeitgewohnheiten, zeitraumbezogene Auswertungen und Sitzungsverlauf abfragen; Lesefortschritt aktualisieren. |
| **Private-Cloud-Synchronisierung** | Sync-Status & gekoppelte Geräte prüfen (Zugangsdaten geschwärzt), S3-/WebDAV-Lese-/Schreibzugriff ohne Speichern testen, S3-kompatible/WebDAV-Synchronisierung samt Umfang konfigurieren und Synchronisierung bei Bedarf auslösen. |

> Lauscht standardmäßig nur lokal auf `127.0.0.1` (optional mit eigener Bind-Adresse und festem Port) mit Bearer-Token-Authentifizierung und stellt sowohl MCP-Tools als auch `leeef://`-Ressourcen bereit. Jede Änderung an Bibliothek oder Sync-Konfiguration durchläuft eine zweistufige Bestätigung (`confirm_write` → `apply_write`) mit Audit-Protokollierung; Sync-Zugangsdaten sind nur schreibbar und werden niemals zurückgegeben.

### Beispiel-Prompts für MCP

- *„Konfiguriere die geräteübergreifende Synchronisierung mit meinem Cloudflare-R2-Bucket, teste Lese-/Schreibzugriff und aktiviere die vollständige Bibliothekssynchronisierung.“*
- *„Importiere die E-Books in `~/Downloads/ebooks`, ordne sie thematisch in Regale ein und ergänze fehlende Beschreibungen.“*
- *„Ziehe Belege und genaue Textstellen aus meinen Büchern und Auszügen zu langfristigen Entscheidungen zusammen, um eine Artikelgliederung zu entwerfen.“*
- *„Wo habe ich bei ‚Walden‘ aufgehört? Gib mir eine spoilerfreie Zusammenfassung bis zu meiner aktuellen Leseposition.“*
- *„Durchsuche alle meine Auszüge nach Stellen über ‚bewusstes Leben‘ und füge Direktlinks zurück zu den Originalseiten hinzu.“*
- *„Analysiere meine Lesezeit, aktive Leseserie und gespeicherten Auszüge über alle Bücher in diesem Monat.“*

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure-mcp-connect.png" alt="Verbindung von Leeef Reader mit einem externen KI-Agenten durch Einfügen der Ein-Klick-MCP-Konfiguration" width="760" />
  <br />
  <sub>Beispiel 1: Lokale MCP-Konfiguration einfügen und KI-Agenten in einem Schritt verbinden</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure.png" alt="KI-Agent analysiert die Bibliothek und schlägt eine zweistufige thematische Regalstruktur vor" width="760" />
  <br />
  <sub>Beispiel 2: Bibliothek analysieren und eine mehrstufige Regalstruktur passend zu den Lesevorlieben entwerfen</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manager-library-data-cleaning.png" alt="Nach Bestätigung bereinigt der KI-Agent die Bibliothek: Kategorisierung, Normalisierung von 106 Titeln und Autoren sowie sichere Deduplizierung von 22 Duplikaten bei vollständigem Erhalt aller Auszüge und Lesezeichen" width="760" />
  <br />
  <sub>Beispiel 3: Bibliothek nach Bestätigung bereinigen – kategorisieren, Titel &amp; Autoren vereinheitlichen und sicher deduplizieren, während alle Auszüge erhalten bleiben</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-book-added.png" alt="Laufende inkrementelle Pflege durch den KI-Agenten: Neuimporte einordnen, Wasserzeichen aus Titeln entfernen, fehlende Autoren ergänzen und defekte Ausgaben löschen" width="760" />
  <br />
  <sub>Beispiel 4: Laufende Pflege – neue Importe automatisch einsortieren, fehlende Metadaten ergänzen &amp; doppelte oder defekte Ausgaben entfernen</sub>
</p>

---

<a id="setup"></a>
## Schnelleinrichtung (Geräteübergreifender Workflow in 2 Minuten)

1. **Einmalig am Desktop konfigurieren** (macOS / Windows / Linux):
   - **KI-Agenten verbinden (MCP)**: Öffne `Einstellungen → KI & Integrationen → Lokaler MCP-Dienst` und klicke auf **Konfiguration kopieren**, um sie in Claude Code, Codex oder Antigravity einzufügen (dein Agent kann auch beim Einrichten von Cloudflare R2 / S3 oder WebDAV helfen und die Sync-Konfiguration direkt per MCP schreiben und testen).
   - **Private-Cloud-Synchronisierung aktivieren**: Öffne `Einstellungen → Geräteübergreifende Synchronisierung` (oder delegiere dies per MCP an deinen KI-Agenten), gib deine S3-kompatiblen oder WebDAV-Zugangsdaten ein und stelle `Synchronisierungsumfang` auf **Einstellungen & Bibliothek**.
   - **Optional KI & Notiz-Konnektoren**: Füge unter `Einstellungen → KI & Integrationen` einen beliebigen OpenAI-kompatiblen API-Schlüssel hinzu und richte bei Bedarf EdgeEver, Notion oder Obsidian unter `Notiz-Konnektoren` ein.
2. **Smartphone einmalig mit dem Desktop koppeln**:
   - Dasselbe WLAN ist nur für die Erstkopplung nötig: Öffne auf beiden Geräten `Einstellungen → Geräteübergreifende Synchronisierung`, tippe auf **Neues Gerät koppeln**, wähle deinen Computer oder scanne dessen QR-Code und bestätige den Prüfcode, um alle verschlüsselten Konfigurationen zu übernehmen – ohne weitere Einrichtung am Handy (netzwerkübergreifend steht das verschlüsselte Offline-Wiederherstellungspaket zur Verfügung).
3. **Unabhängig über die eigene Cloud synchronisieren**:
   - Nach der Kopplung synchronisieren Smartphone und Computer **jeweils direkt mit deiner privaten Cloud (S3 / WebDAV)** – so funktioniert die mobile Synchronisierung jederzeit, auch wenn der Computer ausgeschaltet oder in einem anderen Netzwerk ist. Spätere Änderungen an Modellen, Schlüsseln oder Einstellungen am Desktop zieht dein Smartphone automatisch über die Cloud.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/sync-multi-device.png" alt="Leeef Reader Einstellungen für geräteübergreifende Synchronisierung mit S3-kompatiblem Speicher oder WebDAV und gekoppelten Geräten" width="420" />
      <br />
      <sub>Einstellungen → Geräteübergreifende Synchronisierung: Private Cloud &amp; gekoppelte Geräte</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/mcp.png" alt="Leeef Reader Einstellungen für KI & Integrationen mit lokalem MCP-Dienst und eigenem KI-Modell" width="420" />
      <br />
      <sub>Einstellungen → KI &amp; Integrationen: Lokaler MCP-Dienst &amp; KI-Modell</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/sync-setting.png" alt="Leeef Reader Einstellungen für KI & Integrationen mit Netzwerkbibliotheken (OPDS / WebDAV) und Notiz-Konnektoren (EdgeEver / Notion / Obsidian)" width="840" />
  <br />
  <sub>Einstellungen → KI &amp; Integrationen: Netzwerkbibliotheken (OPDS / WebDAV) &amp; Notiz-Konnektoren (EdgeEver / Notion / Obsidian)</sub>
</p>

---

<a id="developer-guide"></a>
## Entwicklerhandbuch

### Schnellstart

```sh
cd apps/reader
bun install
bun run fonts:fetch   # Beim ersten Start gebündelte Leseschriftarten abrufen
bun run tauri dev
```

Tests: `bun run test` (Frontend) und `cargo test --lib` (in `apps/reader/src-tauri`). Für Android-Debugging werden ausschließlich **physische USB-Geräte** verwendet; Details zu mobilen Builds findest du in [docs/tauri-reader.md (zh-CN)](../tauri-reader.md).

### Architektur & Tech-Stack

- **App & UI**: Tauri 2, Vite, React 19, TypeScript, Tailwind CSS v4 und shadcn/ui.
- **Reader-Engine**: Eingebettetes (vendored) [foliate-js](https://github.com/johnfactotum/foliate-js) und PDF.js im System-WebView, mit nativer mobiler Slide-Erfassung über `native-bridge` ([Benchmarks (zh-CN)](../page-turn-performance.md)).
- **Backend & MCP**: Rust (`apps/reader/src-tauri`) mit SQLite (`rusqlite`) und dem offiziellen Rust MCP SDK (`rmcp`).

<details>
<summary>📁 Aufklappen: Projektstruktur</summary>

```text
apps/reader                 Tauri 2 + Vite + React Client
apps/reader/public/vendor/foliate-js
                            Eingebetteter E-Book-Paginator (EPUB / MOBI / AZW3 / FB2 / PDF)
apps/reader/src-tauri       Rust-Host, SQLite, verschlüsselter Sync, EdgeEver-Sync & MCP
apps/reader/src-tauri/plugins/native-bridge
                            Natives mobiles Seiten-Capture & Dateiauswahl
docs                        Architektur, Umblätter-Benchmarks, Kopplung & Release-Doku
store-assets                Store-Einträge, Datenschutzrichtlinien & Screenshots
assets/brand                Logo und Markenzeichen
.github/workflows           CI- und Multi-Plattform-Release-Workflows
```

</details>

---

<a id="community"></a>
## Community & Feedback

- **Fehlerberichte & Funktionswünsche**: [GitHub Issues](https://github.com/tianma-if/leeef-reader/issues)
- **Releases & Änderungsprotokolle**: [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases)
- **Datenschutzrichtlinie**: [privacy-policy.en-US.md](../../store-assets/privacy-policy.en-US.md)

## Verwandte Projekte

- [EdgeEver](https://github.com/tianma-if/edgeever) — Open-Source, KI-native Notiz-App & persönliche Wissensdatenbank (100 % kostenlos auf Cloudflare oder per Docker), nativ unterstützt für die buch- und kapitelweise Synchronisierung von Auszügen und Lesestatistiken aus Leeef Reader.

## Empfohlene Links

- [LINUX DO](https://linux.do/) — Community zum Austausch über Technik und Open-Source-Projekte.

<a id="sponsor"></a>
## Sponsor & Unterstützung

Leeef Reader ist ein kostenloses Open-Source-Projekt. Die fortlaufende Entwicklung für macOS, Windows, Linux, Android und iOS, Tests auf echten Geräten sowie die Code-Signing-Infrastruktur erfordern kontinuierliche Arbeit und Ressourcen.

- [Leeef Reader unterstützen](../sponsor.md) — Freiwillige Spende per WeChat Pay oder Alipay

## Danksagungen

- EPUB-Seitenumbruch und Formatadapter nutzen [foliate-js](https://github.com/johnfactotum/foliate-js), das direkt in diesem Repository eingebettet ist.
- Die App-Oberfläche verwendet [shadcn/ui](https://ui.shadcn.com/) und [Tauri](https://tauri.app/).
- Das mobile Gleit-Umblättern wurde unabhängig anhand des öffentlichen Verhaltens moderner WebView-Reader umgesetzt.
- Leeef Reader lässt sich bei Oberfläche und Interaktion von [Readest](https://github.com/readest/readest) und iReader inspirieren.

## Marken- und Namensnutzung

Der Name Leeef Reader, das Logo und weitere Markenkennzeichen unterscheiden das offizielle Projekt. Forks und modifizierte Versionen dürfen angeben, dass sie auf Leeef Reader basieren, dürfen jedoch keinen offiziellen Status implizieren oder Nutzer irreführen. Die Open-Source-Lizenz gewährt keine Markenrechte; jede weitere Nutzung bedarf der vorherigen schriftlichen Genehmigung der Projektbetreuer.

## Haftungsausschluss

Leeef Reader ist ein lokaler E-Book-Reader und ein Werkzeug zur geräteübergreifenden Synchronisierung. Die Anwendung stellt keine Buchquellen oder E-Book-Inhalte bereit, bündelt oder hostet sie nicht – bitte unterstütze legale Ausgaben und stelle sicher, dass du zur Nutzung der importierten Dateien berechtigt bist. Bücher und Auszüge in Dokumentationen oder Screenshots dienen ausschließlich der lokalen Funktionsdemonstration; bei urheberrechtlichen oder datenschutzrechtlichen Bedenken kontaktiere bitte die Projektbetreuer zur umgehenden Entfernung. Wenn du Drittanbieterdienste wie KI-Modelle oder Cloud-Speicher verbindest, gelten für deren Nutzung und Datenschutz die Bedingungen der jeweiligen Anbieter.

## Lizenz

[AGPL-3.0](../../LICENSE)
