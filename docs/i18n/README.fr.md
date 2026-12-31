<div align="center">
  <img src="../../assets/brand/leeef-reader-logo.png" alt="Logo de Leeef Reader" width="64" height="64" />
  <h1>Leeef Reader</h1>
  <p>
    <b>Liseuse open source multiplateforme avec synchronisation chiffrée de bout en bout sur cloud privé et MCP natif — transformez votre bibliothèque en base de connaissances accessible par l'IA.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?color=eab308&amp;label=Stars" alt="Étoiles GitHub" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?color=16a34a&amp;label=Release" alt="Dernière version" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?color=0284c7&amp;label=Downloads" alt="Téléchargements GitHub Releases" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tianma-if/leeef-reader/ci.yml?branch=main&amp;label=CI" alt="Statut CI" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-2563eb" alt="Licence : AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-Leeef_Reader-ea4aaa?logo=github-sponsors" alt="Soutenir le projet" /></a>
  </p>
  <p>
    <a href="../../README.md">English</a> | <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.de.md">Deutsch</a> | <a href="README.es.md">Español</a> | <b>Français</b> | <a href="README.pt-BR.md">Português (Brasil)</a>
  </p>
  <p>
    <a href="#downloads">📥 Téléchargements</a> &nbsp;|&nbsp;
    <a href="#reading">📖 Expérience de lecture</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ Sync cloud privé</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP &amp; IA</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ Configuration rapide</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ Guide développeur</a> &nbsp;|&nbsp;
    <a href="#community">💬 Communauté</a>
  </p>
  <p>
    <img src="../../assets/readme/leeef-reader-hero-en.webp" alt="Aperçu de Leeef Reader sur mobile et bibliothèque sur ordinateur" width="900" />
  </p>
</div>

<a id="downloads"></a>
## Téléchargements

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/macos-dark.svg" /><img src="../../assets/readme/platforms/macos.svg" alt="Télécharger Leeef Reader pour macOS" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Télécharger Leeef Reader pour Windows" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/tux-dark.svg" /><img src="../../assets/readme/platforms/tux.svg" alt="Télécharger Leeef Reader pour Linux (AppImage x64)" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="../../assets/readme/platforms/google-play.svg" alt="Obtenir Leeef Reader sur Google Play" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/app/id6805425493"><img src="../../assets/readme/platforms/app-store.svg" alt="Télécharger Leeef Reader sur l'App Store" width="40" height="40" /></a>
</p>

- **macOS** : Installateur universel sur [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Windows** : Installateur x64 sur [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Linux** : AppImage x64 sur [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) ([guide Linux](../linux.md)).
- **Android** : Installer via [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader).
- **iOS / iPadOS** : Installer via l'[App Store](https://apps.apple.com/app/id6805425493) (non encore disponible sur l'App Store de Chine continentale ; utilisez un identifiant Apple d'une autre région).

---

<a id="why"></a>
## Pourquoi Leeef Reader

Leeef Reader est conçu pour les grands lecteurs aux goûts variés disposant d'une **bibliothèque numérique locale** et répond à trois problèmes récurrents :

- **Aucun enfermement propriétaire pour votre bibliothèque** : Les abonnements commerciaux synchronisent vos livres, mais verrouillent des années d'e-books, d'historique de lecture et d'extraits dans un écosystème fermé. Votre bibliothèque appartient à votre propre cloud privé — sans abonnement ni verrouillage.
- **Une boucle de connaissances IA bidirectionnelle** : Lire est, par essence, le processus de construction d'un système de connaissances personnel. Grâce au MCP natif, vos agents IA externes peuvent à la fois organiser et nettoyer une bibliothèque foisonnante et puiser dans vos livres et extraits comme **source de connaissances externe** pour écrire et décider.
- **Des notes structurées plutôt que des exports statiques** : Extraits et annotations peuvent se synchroniser automatiquement par livre et par chapitre sous forme de notes avec plan (synchronisation en temps réel vers [EdgeEver](https://github.com/tianma-if/edgeever), Notion et Obsidian) pour être relus et réutilisés facilement.

---

<a id="reading"></a>
## 1. Expérience de lecture

- **Changement de page ultra-fluide** : Propulsé par la composition GPU et le rendu natif iOS / Android, prenant en charge les balayages rapides interruptibles et le préchargement des chapitres pour une lecture sans saccade — glissement suivant le doigt sur mobile, pagination animée sur ordinateur et défilement continu.
- **Large prise en charge des formats et essentiels de lecture** : Compatible EPUB, PDF (avec **reflow PDF** et recadrage des marges), TXT, MOBI, AZW3 et FB2 ; inclut des polices soignées, thèmes papier et sombre, **mode encre électronique (E-Ink)**, conversion chinois simplifié/traditionnel, lecture vocale TTS et interface disponible en 8 langues courantes.
- **Extraits, cartes de citations et statistiques de lecture** : Geste de tirage vers le bas sur toute la page pour ajouter/retirer un marque-page, recherche globale d'extraits et de notes entre livres, export Markdown / TXT, cartes visuelles de citations à partager et statistiques de lecture (temps de lecture, séries, jours actifs et habitudes).

<a id="sync"></a>
## 2. Synchronisation multi-appareils sur cloud privé

- **Synchronisation chiffrée sans compte sur votre propre cloud** : Connectez votre propre stockage compatible S3 (Cloudflare R2, AWS S3, MinIO, autres fournisseurs cloud ou votre propre NAS / VPS) ou serveur WebDAV. Livres, couvertures, progression, extraits, notes, marque-pages et étagères sont chiffrés de bout en bout sur l'appareil avant l'envoi — sans abonnement ni verrouillage fournisseur. À environ 5 Mo par livre, l'offre gratuite de Cloudflare R2 suffit à elle seule pour ~2 000 livres sans frais de trafic sortant, avec historique local des versions et packs de récupération hors ligne chiffrés.
- **Configurez une fois sur ordinateur, synchronisez directement via votre cloud** : Le même réseau Wi-Fi ou le jumelage par QR code n'est requis qu'une seule fois pour transférer vers votre téléphone les configurations cloud, IA et intégrations — sans saisie manuelle de clés sur mobile. Une fois jumelés, ordinateur et mobile se synchronisent chacun directement avec votre cloud privé (S3 / WebDAV), permettant à votre téléphone de rester synchronisé même lorsque votre ordinateur est éteint ; tout changement ultérieur de modèle, de clé ou de synchronisation sur ordinateur est automatiquement propagé de manière chiffrée via votre cloud sans jamais rejumeler ([documentation de conception (zh-CN)](../trusted-device-sync.md)).
- **Export en un clic, liberté totale** : Sur ordinateur, exportez un livre, une sélection ou toute la bibliothèque (`Paramètres → Données et sauvegarde`) en fichiers standards sans DRM classés par étagère avec noms lisibles, extraits Markdown et `library.json` ouvert — libre de migrer vers un autre lecteur à tout moment.
- **Synchronisation de notes en temps réel (EdgeEver / Notion / Obsidian)** : Synchronise en temps réel extraits et notes par livre et par chapitre vers [EdgeEver](https://github.com/tianma-if/edgeever), Notion ou un coffre Obsidian local avec plan structuré, en ne mettant à jour que la zone gérée sans écraser vos notes personnelles ni vos rétroliens, plus une synchronisation optionnelle des statistiques de lecture ([documentation des connecteurs (zh-CN)](../note-connectors.md)).

<p align="center">
  <img src="../../assets/example/sync-notes/edgeever.png" alt="Exemple d'extraits Leeef Reader synchronisés automatiquement vers EdgeEver, organisés par livre et chapitre avec table des matières" width="820" />
  <br />
  <sub>Exemple 1 : Extraits et notes synchronisés automatiquement vers EdgeEver par livre et chapitre</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion1.png" alt="Leeef Reader synchronisé avec une base de données Notion affichant titre, auteur, nombre d'extraits, note et progression" width="420" />
      <br />
      <sub>Exemple 2 (Gauche) : Base de données Notion avec métadonnées et compteur d'extraits</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion2.png" alt="Page de livre Notion synchronisée depuis Leeef Reader avec extraits groupés par chapitre et plan" width="420" />
      <br />
      <sub>Exemple 2 (Droite) : Page de livre Notion avec extraits par chapitre et plan</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/obsidian.png" alt="Exemple d'extraits Leeef Reader synchronisés dans un coffre Obsidian local avec propriétés YAML et plan par chapitre" width="820" />
  <br />
  <sub>Exemple 3 : Synchronisation vers un coffre Obsidian local avec propriétés YAML (progression, nombre d'extraits, tags) et plan par chapitre</sub>
</p>

<a id="ai"></a>
## 3. MCP natif & IA

- **Service MCP local intégré** : Activé automatiquement sur ordinateur (désactivable à tout moment) — copiez la configuration de connexion en un clic pour connecter Claude Code, Codex, Antigravity ou tout agent IA compatible MCP : déléguez imports en masse, nettoyage de bibliothèque, classement incrémental et configuration de la synchronisation S3/WebDAV (les modifications exigent une confirmation), ou laissez votre agent consulter texte intégral, extraits et statistiques à la demande comme **source de connaissances externe pour l'écriture et la prise de décision**.
- **Apportez votre propre modèle d'IA** : Configurez n'importe quelle API compatible OpenAI (OpenAI, DeepSeek, OpenRouter, etc.) une fois sur ordinateur — automatiquement synchronisée sur mobile — pour des questions-réponses inter-livres ainsi que l'explication de passages, la traduction et le résumé de chapitres en cours de lecture.
- **Accès distant et cloud via Tailscale ou tunnel** : Prend en charge le choix de l'adresse d'écoute et un port fixe ; combiné à Tailscale ou à un tunnel sécurisé, vous pouvez même exposer votre MCP local à des agents distants ou dans le cloud, sans contrainte d'appareil ni de lieu.

### Capacités MCP

| Domaine | Capacités |
| --- | --- |
| **Bibliothèque et métadonnées** | Lister/rechercher les livres, consulter les métadonnées et statistiques de la bibliothèque ; importer des livres locaux (EPUB / PDF / TXT / MOBI / AZW3 / FB2), modifier titre/auteur/description/note et supprimer des livres de façon réversible (soft-delete). |
| **Texte intégral et recherche** | Consulter la table des matières, lire des chapitres ou plages de pages PDF (télécharge à la demande les livres synchronisés dans le cloud) et effectuer une recherche plein texte dans un livre ou dans les livres disponibles localement avec extraits de contexte. |
| **Étagères** | Consulter les arborescences d'étagères imbriquées ; créer, renommer, déplacer ou supprimer des étagères (livres conservés), et ajouter, retirer ou déplacer des livres entre étagères. |
| **Extraits et marque-pages** | Lister et rechercher extraits/notes entre livres avec référence de chapitre et liens directs `leeef-reader://` ; créer, modifier ou supprimer des extraits (déclenche la synchronisation vers les connecteurs de notes actifs) et des marque-pages. |
| **Progression, récapitulatifs et statistiques** | Consulter la progression, des récapitulatifs sans spoiler jusqu'à la position enregistrée (avec lien de reprise), les séries, les habitudes par jour/heure, les bilans sur une période et l'historique des sessions ; mettre à jour la progression de lecture. |
| **Synchronisation sur cloud privé** | Consulter l'état de synchronisation et les appareils jumelés (identifiants masqués), tester la lecture/écriture S3/WebDAV sans enregistrer, configurer le stockage S3/WebDAV et sa portée, et déclencher une synchronisation à la demande. |

> Écoute par défaut uniquement en local sur `127.0.0.1` (adresse d'écoute et port fixe configurables) avec authentification par jeton Bearer, en exposant à la fois des outils MCP et des ressources `leeef://`. Toute modification de la bibliothèque ou de la configuration de synchronisation suit une confirmation en deux étapes (`confirm_write` → `apply_write`) avec journal d'audit ; les identifiants de synchronisation sont en écriture seule et ne sont jamais renvoyés.

### Exemples de prompts MCP

- *« Configure la synchronisation multi-appareils avec mon bucket Cloudflare R2, teste la lecture/écriture et active la synchronisation complète de la bibliothèque. »*
- *« Importe les livres numériques dans `~/Downloads/ebooks`, classe-les par thème dans des étagères et complète les descriptions manquantes. »*
- *« Extrais de mes livres et extraits des arguments et citations exactes sur les décisions à long terme afin de structurer un essai. »*
- *« Où m'étais-je arrêté dans Walden ? Fais-moi un récapitulatif sans spoiler jusqu'à ma position actuelle. »*
- *« Recherche dans tous mes extraits les passages sur « vivre délibérément » avec des liens directs vers les pages d'origine. »*
- *« Fais le bilan de mon temps de lecture, de ma série active et des extraits enregistrés ce mois-ci. »*

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure-mcp-connect.png" alt="Connexion de Leeef Reader à un agent IA externe en collant la configuration MCP locale copiée en un clic" width="760" />
  <br />
  <sub>Exemple 1 : Collez la configuration MCP locale pour connecter votre agent IA en une étape</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure.png" alt="Un agent IA inspecte la bibliothèque et propose une hiérarchie thématique d'étagères à 2 niveaux adaptée aux préférences de lecture" width="760" />
  <br />
  <sub>Exemple 2 : Inspecter la bibliothèque et concevoir une arborescence d'étagères adaptée à vos habitudes de lecture</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manager-library-data-cleaning.png" alt="Après confirmation, l'agent IA nettoie la bibliothèque : classement des livres, normalisation de 106 titres et auteurs, déduplication sécurisée de 22 doublons en préservant tous les extraits et marque-pages" width="760" />
  <br />
  <sub>Exemple 3 : Nettoyer la bibliothèque après confirmation — classer les livres, normaliser titres et auteurs et dédupliquer en toute sécurité en conservant tous les extraits</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-book-added.png" alt="Maintenance incrémentale continue par agent IA : classement des nouveaux ajouts, suppression des filigranes dans les titres, ajout des auteurs manquants et retrait des éditions défectueuses" width="760" />
  <br />
  <sub>Exemple 4 : Maintenance continue — classer automatiquement les nouveaux imports, compléter les métadonnées manquantes et supprimer les doublons ou éditions défectueuses</sub>
</p>

---

<a id="setup"></a>
## Configuration rapide (Workflow multi-appareils en 2 minutes)

1. **Configurez une fois sur ordinateur** (macOS / Windows / Linux) :
   - **Connectez votre agent IA (MCP)** : Ouvrez `Réglages → IA et intégrations → Service MCP local` et cliquez sur **Copier la configuration** pour la coller dans Claude Code, Codex ou Antigravity (votre agent peut aussi vous aider à configurer Cloudflare R2 / S3 ou WebDAV et écrire/tester la synchronisation directement via MCP).
   - **Activez la synchronisation sur cloud privé** : Ouvrez `Réglages → Synchronisation multi-appareils` (ou déléguez-le à votre agent IA via MCP), renseignez vos identifiants S3 ou WebDAV et réglez `Portée de la synchronisation` sur **Réglages et bibliothèque**.
   - **IA et connecteurs de notes en option** : Dans `Réglages → IA et intégrations`, ajoutez une clé API compatible OpenAI et configurez au besoin EdgeEver, Notion ou Obsidian dans `Connecteurs de notes`.
2. **Jumelez votre téléphone avec l'ordinateur (une seule fois)** :
   - Le même Wi-Fi n'est requis que pour le jumelage initial : ouvrez `Réglages → Synchronisation multi-appareils` sur les deux appareils, appuyez sur **Jumeler un nouvel appareil**, sélectionnez votre ordinateur ou scannez son QR code et validez le code de vérification pour recevoir toutes les configurations chiffrées sans configuration supplémentaire sur mobile (ou utilisez un pack de récupération hors ligne chiffré entre réseaux différents).
3. **Synchronisez indépendamment via votre cloud privé** :
   - Une fois jumelés, votre téléphone et votre ordinateur **se synchronisent chacun directement avec votre cloud privé (S3 / WebDAV)** — la synchronisation mobile fonctionne donc à tout moment, même si l'ordinateur est éteint ou sur un autre réseau. Toute future mise à jour de modèle, de clé ou de préférence sur ordinateur est récupérée automatiquement par votre téléphone via le cloud privé.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/sync-multi-device.png" alt="Réglages de synchronisation multi-appareils de Leeef Reader affichant le stockage compatible S3 ou WebDAV et les appareils jumelés" width="420" />
      <br />
      <sub>Réglages → Synchronisation multi-appareils : stockage cloud privé et appareils jumelés</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/mcp.png" alt="Réglages IA et intégrations de Leeef Reader affichant le Service MCP local et le modèle d'IA personnalisé" width="420" />
      <br />
      <sub>Réglages → IA et intégrations : Service MCP local et modèle d'IA</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/sync-setting.png" alt="Réglages IA et intégrations de Leeef Reader affichant les Bibliothèques réseau (OPDS / WebDAV) et les Connecteurs de notes (EdgeEver / Notion / Obsidian)" width="840" />
  <br />
  <sub>Réglages → IA et intégrations : Bibliothèques réseau (OPDS / WebDAV) et Connecteurs de notes (EdgeEver / Notion / Obsidian)</sub>
</p>

---

<a id="developer-guide"></a>
## Guide développeur

### Démarrage rapide

```sh
cd apps/reader
bun install
bun run fonts:fetch   # Télécharger les polices de lecture intégrées au premier lancement
bun run tauri dev
```

Tests : `bun run test` (frontend) et `cargo test --lib` (dans `apps/reader/src-tauri`). Le débogage Android utilise **uniquement des appareils physiques en USB** ; voir [docs/tauri-reader.md (zh-CN)](../tauri-reader.md) pour les builds mobiles.

### Architecture et pile technique

- **Application & UI** : Tauri 2, Vite, React 19, TypeScript, Tailwind CSS v4 et shadcn/ui.
- **Moteur de lecture** : [foliate-js](https://github.com/johnfactotum/foliate-js) intégré (vendored) et PDF.js dans la WebView système, avec capture de glissement native mobile dans `native-bridge` ([benchmarks (zh-CN)](../page-turn-performance.md)).
- **Backend & MCP** : Rust (`apps/reader/src-tauri`) avec SQLite (`rusqlite`) et le SDK MCP officiel pour Rust (`rmcp`).

<details>
<summary>📁 Déplier : Structure du projet</summary>

```text
apps/reader                 Client Tauri 2 + Vite + React
apps/reader/public/vendor/foliate-js
                            Paginateur d'ebooks intégré (EPUB / MOBI / AZW3 / FB2 / PDF)
apps/reader/src-tauri       Hôte Rust, SQLite, sync chiffrée, sync EdgeEver & MCP
apps/reader/src-tauri/plugins/native-bridge
                            Capture de page mobile native & sélecteur de fichiers
docs                        Architecture, benchmarks de pagination, jumelage & publication
store-assets                Fiches de boutiques, politiques de confidentialité & captures
assets/brand                Logo et éléments de marque
.github/workflows           Workflows CI et de publication multiplateforme
```

</details>

---

<a id="community"></a>
## Communauté et retours

- **Problèmes et suggestions** : [GitHub Issues](https://github.com/tianma-if/leeef-reader/issues)
- **Versions et journaux de modifications** : [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases)
- **Politique de confidentialité** : [privacy-policy.en-US.md](../../store-assets/privacy-policy.en-US.md)

## Projets associés

- [EdgeEver](https://github.com/tianma-if/edgeever) — Application de prise de notes open source native pour l'IA et base de connaissances personnelle (100 % gratuite sur Cloudflare ou auto-hébergée avec Docker), nativement prise en charge pour la synchronisation par livre et chapitre des extraits et statistiques de Leeef Reader.

## Liens amis

- [LINUX DO](https://linux.do/) — Communauté de partage technologique et de projets open source.

<a id="sponsor"></a>
## Sponsor & soutien

Leeef Reader est un projet gratuit et open source. Maintenir le développement multiplateforme sur macOS, Windows, Linux, Android et iOS, les tests sur appareils réels et l'infrastructure de signature de code demande un investissement continu en temps et en ressources.

- [Soutenir Leeef Reader](../sponsor.md) — Don volontaire via WeChat Pay ou Alipay

## Remerciements

- La pagination EPUB et les adaptateurs de formats utilisent [foliate-js](https://github.com/johnfactotum/foliate-js), intégré dans ce dépôt.
- L'interface de l'application utilise [shadcn/ui](https://ui.shadcn.com/) et [Tauri](https://tauri.app/).
- Le changement de page par glissement sur mobile a été implémenté indépendamment à partir du comportement public des liseuses WebView contemporaines.
- Leeef Reader s'inspire pour son interface et ses interactions de [Readest](https://github.com/readest/readest) et iReader.

## Marques et utilisation de l'identité

Le nom Leeef Reader, le logo et les autres éléments de marque distinguent le projet officiel. Les forks et versions modifiées peuvent mentionner qu'ils sont basés sur Leeef Reader, mais ne doivent pas suggérer un statut officiel ni induire les utilisateurs en erreur. La licence open source n'accorde aucun droit sur la marque ; toute autre utilisation nécessite l'autorisation écrite préalable des mainteneurs du projet.

## Avertissement

Leeef Reader est une liseuse locale et un outil de synchronisation multi-appareils. Il ne fournit, n'intègre ni n'héberge aucune source ou contenu de livres numériques — veuillez soutenir les éditions légitimes et vous assurer de disposer du droit d'utiliser les fichiers importés. Les livres et extraits présentés dans la documentation ou les captures d'écran servent uniquement à démontrer les fonctionnalités locales ; en cas de préoccupation liée au droit d'auteur ou à la vie privée, contactez les mainteneurs pour un retrait rapide. Si vous choisissez de connecter des services tiers (modèles d'IA, stockage cloud), leur utilisation et leur confidentialité relèvent des conditions de ces fournisseurs.

## Licence

[AGPL-3.0](../../LICENSE)
