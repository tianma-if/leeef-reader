<div align="center">
  <img src="../../assets/brand/leeef-reader-logo.png" alt="Logo de Leeef Reader" width="64" height="64" />
  <h1>Leeef Reader</h1>
  <p>
    <b>Lector de libros electrónicos multiplataforma y de código abierto con sincronización cifrada de extremo a extremo en tu propia nube y MCP nativo: convierte tu biblioteca en una base de conocimiento accesible para la IA.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?color=eab308&amp;label=Stars" alt="Estrellas en GitHub" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?color=16a34a&amp;label=Release" alt="Última versión" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?color=0284c7&amp;label=Downloads" alt="Descargas en GitHub Releases" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tianma-if/leeef-reader/ci.yml?branch=main&amp;label=CI" alt="Estado de CI" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-2563eb" alt="Licencia: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-Leeef_Reader-ea4aaa?logo=github-sponsors" alt="Patrocinar y apoyar" /></a>
  </p>
  <p>
    <a href="../../README.md">English</a> | <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.de.md">Deutsch</a> | <b>Español</b> | <a href="README.fr.md">Français</a> | <a href="README.pt-BR.md">Português (Brasil)</a>
  </p>
  <p>
    <a href="#downloads">📥 Descargas</a> &nbsp;|&nbsp;
    <a href="#reading">📖 Experiencia de lectura</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ Sincronización privada</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP e IA</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ Configuración rápida</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ Guía de desarrollo</a> &nbsp;|&nbsp;
    <a href="#community">💬 Comunidad</a>
  </p>
  <p>
    <img src="../../assets/readme/leeef-reader-hero-en.webp" alt="Vista previa de lectura móvil y estantería de escritorio de Leeef Reader" width="900" />
  </p>
</div>

<a id="downloads"></a>
## Descargas

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/macos-dark.svg" /><img src="../../assets/readme/platforms/macos.svg" alt="Descargar Leeef Reader para macOS" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Descargar Leeef Reader para Windows" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/tux-dark.svg" /><img src="../../assets/readme/platforms/tux.svg" alt="Descargar Leeef Reader para Linux (AppImage x64)" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="../../assets/readme/platforms/google-play.svg" alt="Obtener Leeef Reader en Google Play" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/app/id6805425493"><img src="../../assets/readme/platforms/app-store.svg" alt="Descargar Leeef Reader en App Store" width="40" height="40" /></a>
</p>

- **macOS**: Instalador universal en [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Windows**: Instalador x64 en [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Linux**: AppImage x64 en [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) ([guía de uso para Linux](../linux.md)).
- **Android**: Instala desde [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader).
- **iOS / iPadOS**: Instala desde [App Store](https://apps.apple.com/app/id6805425493) (aún no disponible en la App Store de China continental; se requiere un Apple ID de otra región).

---

<a id="why"></a>
## Por qué Leeef Reader

Leeef Reader está pensado para lectores intensivos y eclécticos con una **biblioteca local propia** y resuelve tres problemas persistentes:

- **Sin dependencia de plataformas para tu biblioteca**: Las suscripciones comerciales sincronizan libros, pero encierran años de e-books, historial de lectura y extractos dentro de un ecosistema cerrado. Tu biblioteca pertenece a tu propia nube privada: sin suscripciones ni ataduras.
- **Un ciclo bidireccional de conocimiento con IA**: Leer es, en esencia, el proceso de construir un sistema de conocimiento personal. Con MCP nativo, los agentes de IA externos pueden tanto ordenar y limpiar una biblioteca extensa como consultar tus libros y extractos como **conocimiento externo** para escribir y tomar decisiones.
- **Notas estructuradas en lugar de exportaciones estáticas**: Tus extractos y anotaciones se sincronizan automáticamente por libro y capítulo en notas con esquema navegable (sincronización en tiempo real con [EdgeEver](https://github.com/tianma-if/edgeever), Notion y Obsidian) para revisarlos y reutilizarlos fácilmente.

---

<a id="reading"></a>
## 1. Experiencia de lectura

- **Paso de página ultrafluido**: Impulsado por composición GPU y renderizado nativo en iOS / Android, compatible con gestos rápidos interrumpibles y precarga de capítulos para leer sin tirones: deslizamiento que sigue al dedo en móvil, paginación animada en escritorio y desplazamiento continuo.
- **Amplia compatibilidad y funciones esenciales**: Compatible con EPUB, PDF (con **reflow de PDF** y recorte de márgenes), TXT, MOBI, AZW3 y FB2; incluye fuentes seleccionadas, temas claros/papel y oscuros, **modo tinta electrónica (E-Ink)**, conversión entre chino simplificado y tradicional, lectura en voz alta TTS e interfaz en 8 idiomas principales.
- **Extractos, tarjetas de citas y estadísticas**: Gesto de arrastre hacia abajo sobre la página para alternar marcadores, búsqueda global de extractos y notas entre libros, exportación a Markdown / TXT, tarjetas visuales de citas para compartir y estadísticas de lectura (tiempo leído, rachas, días activos y hábitos de lectura).

<a id="sync"></a>
## 2. Sincronización multidispositivo en nube privada

- **Sincronización cifrada sin cuentas en tu propia nube**: Conecta tu propio almacenamiento compatible con S3 (Cloudflare R2, AWS S3, MinIO, otros proveedores en la nube o tu propio NAS / VPS) o servidor WebDAV. Libros, portadas, progreso, extractos, notas, marcadores y estanterías se cifran de extremo a extremo en el dispositivo antes de subirse: sin suscripciones ni dependencia de proveedores. Con unos ~5 MB por libro, el nivel gratuito de Cloudflare R2 almacena por sí solo alrededor de 2.000 libros sin cargos de tráfico de salida, respaldado por historial local de versiones y paquetes cifrados de recuperación sin conexión.
- **Configura una vez en escritorio y sincroniza directo con tu nube**: Estar en la misma red Wi-Fi o escanear el código QR solo hace falta una vez para transferir de forma cifrada los ajustes de nube, IA e integraciones al teléfono, sin escribir claves a mano en el móvil. Tras la vinculación, escritorio y móvil sincronizan cada uno directamente con tu nube privada (S3 / WebDAV), de modo que el teléfono sigue sincronizando aunque el ordenador esté apagado; cualquier cambio posterior de modelo, clave o sincronización en escritorio se propaga automáticamente cifrado por la nube sin volver a vincular ([documentación de diseño (zh-CN)](../trusted-device-sync.md)).
- **Exportación en un clic, libertad total**: En escritorio puedes exportar libros individuales, por lotes o toda la biblioteca (`Ajustes → Datos y copia de seguridad`) como archivos estándar sin DRM organizados por estantería con nombres legibles, notas Markdown y un archivo abierto `library.json`, para migrar a otro lector cuando quieras.
- **Sincronización de notas en tiempo real (EdgeEver / Notion / Obsidian)**: Sincroniza en tiempo real extractos y notas por libro y capítulo con [EdgeEver](https://github.com/tianma-if/edgeever), Notion o una bóveda local de Obsidian con índice estructurado, actualizando solo la sección gestionada sin sobrescribir tus textos ni enlaces bidireccionales, además de sincronización opcional de estadísticas de lectura ([documentación de conectores (zh-CN)](../note-connectors.md)).

<p align="center">
  <img src="../../assets/example/sync-notes/edgeever.png" alt="Ejemplo de extractos de Leeef Reader sincronizados automáticamente a EdgeEver, organizados por libro y capítulo con esquema de documento" width="820" />
  <br />
  <sub>Ejemplo 1: Extractos y notas sincronizados automáticamente con EdgeEver por libro y capítulo</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion1.png" alt="Leeef Reader sincronizado con una base de datos de Notion con columnas de título, autor, número de extractos, valoración y progreso" width="420" />
      <br />
      <sub>Ejemplo 2 (Izquierda): Base de datos en Notion con metadatos y conteo de extractos</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion2.png" alt="Página de libro en Notion sincronizada desde Leeef Reader con extractos agrupados por capítulo e índice" width="420" />
      <br />
      <sub>Ejemplo 2 (Derecha): Página de libro en Notion con extractos por capítulo e índice</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/obsidian.png" alt="Ejemplo de extractos de Leeef Reader sincronizados con una bóveda local de Obsidian con propiedades YAML y esquema por capítulos" width="820" />
  <br />
  <sub>Ejemplo 3: Sincronización con una bóveda local de Obsidian con propiedades YAML (progreso, total de extractos, etiquetas) y esquema por capítulos</sub>
</p>

<a id="ai"></a>
## 3. MCP nativo e IA

- **Servicio MCP local integrado**: Activado automáticamente en escritorio (se puede desactivar en cualquier momento). Copia la configuración de conexión con un clic para conectar Claude Code, Codex, Antigravity o cualquier agente de IA compatible con MCP: delega importaciones masivas, limpieza de biblioteca, archivo incremental y configuración de sincronización S3/WebDAV (las modificaciones requieren confirmación), o permite que tu agente consulte texto completo, extractos y estadísticas bajo demanda como **conocimiento externo para escribir y tomar decisiones**.
- **Usa tu propio modelo de IA**: Configura cualquier API compatible con OpenAI (OpenAI, DeepSeek, OpenRouter, etc.) una sola vez en escritorio —sincronizada automáticamente al móvil— para preguntas entre varios libros y explicación de pasajes, traducción y resumen de capítulos durante la lectura.
- **Acceso remoto y en la nube con Tailscale o túneles**: Permite configurar la dirección de escucha y un puerto fijo; combinado con Tailscale o túneles seguros, incluso puedes exponer tu MCP local a agentes remotos o en la nube para acceder a tu biblioteca sin límites de dispositivo ni ubicación.

### Capacidades de MCP

| Área | Capacidades |
| --- | --- |
| **Biblioteca y metadatos** | Listar/buscar libros, consultar metadatos y estadísticas de la biblioteca; importar e-books locales (EPUB / PDF / TXT / MOBI / AZW3 / FB2), editar título/autor/descripción/valoración y eliminar libros de forma lógica. |
| **Texto completo y búsqueda** | Consultar el índice (TOC), leer capítulos o rangos de páginas PDF (descarga bajo demanda libros sincronizados en la nube) y buscar texto completo en un libro o en los libros disponibles localmente con fragmentos de contexto. |
| **Estanterías** | Consultar jerarquías anidadas de estanterías; crear, renombrar, mover o eliminar estanterías (conservando los libros), y añadir, quitar o mover libros entre estanterías. |
| **Extractos y marcadores** | Listar y buscar extractos/notas entre libros con referencia de capítulo y enlaces directos `leeef-reader://`; crear, editar o eliminar extractos (activa la sincronización con los conectores de notas configurados) y marcadores. |
| **Progreso, resúmenes y estadísticas** | Consultar progreso de lectura, resúmenes sin spoilers hasta tu posición guardada (con enlace para reanudar), rachas, hábitos por día/hora, repasos por rango de fechas e historial de sesiones; actualizar el progreso de lectura. |
| **Sincronización en nube privada** | Consultar el estado de sincronización y dispositivos vinculados (credenciales ocultas), probar la conectividad de lectura/escritura S3/WebDAV sin guardar, configurar almacenamiento S3/WebDAV y alcance, y lanzar una sincronización bajo demanda. |

> Por defecto escucha solo en `127.0.0.1` (con dirección de escucha y puerto fijo configurables) con autenticación por token Bearer y expone tanto herramientas MCP como recursos `leeef://`. Toda modificación de la biblioteca o de la configuración de sincronización sigue una confirmación en dos fases (`confirm_write` → `apply_write`) con registro de auditoría; las credenciales de sincronización son de solo escritura y nunca se devuelven.

### Ejemplos de prompts MCP

- *«Configura la sincronización multidispositivo con mi bucket de Cloudflare R2, prueba la conectividad de lectura/escritura y activa la sincronización completa de la biblioteca.»*
- *«Importa los libros electrónicos de `~/Downloads/ebooks`, organízalos en estanterías por tema y completa las descripciones que falten.»*
- *«Reúne argumentos y citas exactas de mis libros y extractos sobre decisiones de largo plazo para estructurar un ensayo.»*
- *«¿Dónde me quedé en Walden? Hazme un resumen sin spoilers hasta mi posición actual de lectura.»*
- *«Busca en todos mis extractos pasajes sobre 'vivir deliberadamente' e incluye enlaces directos a las páginas originales.»*
- *«Revisa mi tiempo de lectura, racha activa y extractos guardados en todos los libros de este mes.»*

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure-mcp-connect.png" alt="Conexión de Leeef Reader a un agente de IA externo pegando la configuración MCP local con un clic" width="760" />
  <br />
  <sub>Ejemplo 1: Pega la configuración MCP local para conectar tu agente de IA en un solo paso</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure.png" alt="Agente de IA inspeccionando la biblioteca y proponiendo una jerarquía temática de estanterías de 2 niveles" width="760" />
  <br />
  <sub>Ejemplo 2: Inspeccionar la biblioteca y diseñar un árbol de estanterías multinivel adaptado a tus preferencias de lectura</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manager-library-data-cleaning.png" alt="Tras la confirmación del usuario, el agente de IA limpia la biblioteca: clasifica libros, normaliza 106 títulos y autores, elimina 22 copias duplicadas y conserva todos los extractos y marcadores" width="760" />
  <br />
  <sub>Ejemplo 3: Limpieza de la biblioteca tras confirmación: categorizar libros, normalizar títulos y autores y deduplicar de forma segura conservando todos los extractos</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-book-added.png" alt="Mantenimiento incremental continuo mediante agente de IA: clasificar nuevos libros, limpiar marcas de agua en títulos, completar autores faltantes y eliminar ediciones dañadas" width="760" />
  <br />
  <sub>Ejemplo 4: Mantenimiento continuo: clasificar nuevas importaciones, completar metadatos faltantes y eliminar ediciones duplicadas o dañadas</sub>
</p>

---

<a id="setup"></a>
## Configuración rápida (Flujo multidispositivo en 2 minutos)

1. **Configura una vez en escritorio** (macOS / Windows / Linux):
   - **Conecta tu agente de IA (MCP)**: Abre `Ajustes → IA e integraciones → Servicio MCP local` y haz clic en **Copiar configuración** para pegarla en Claude Code, Codex o Antigravity (tu agente también puede ayudarte a configurar Cloudflare R2 / S3 o WebDAV y escribir/probar la sincronización directamente vía MCP).
   - **Activa la sincronización en nube privada**: Abre `Ajustes → Sincronización multidispositivo` (o delégalo a tu agente de IA vía MCP), introduce tus credenciales de almacenamiento compatible con S3 o WebDAV y establece `Alcance de sincronización` en **Ajustes y biblioteca**.
   - **IA y conectores de notas opcionales**: En `Ajustes → IA e integraciones`, añade cualquier clave API compatible con OpenAI y configura opcionalmente EdgeEver, Notion u Obsidian en `Conectores de notas`.
2. **Vincula tu teléfono con el escritorio (una sola vez)**:
   - La misma red Wi-Fi solo es necesaria para la vinculación inicial: abre `Ajustes → Sincronización multidispositivo` en ambos dispositivos y pulsa **Vincular nuevo dispositivo**, selecciona tu ordenador o escanea su código QR y confirma el código de verificación para recibir toda la configuración cifrada sin ajustes adicionales en el móvil (o usa un paquete cifrado de recuperación sin conexión entre redes distintas).
3. **Sincroniza de forma independiente mediante tu nube privada**:
   - Una vez vinculados, tu teléfono y ordenador **sincronizan cada uno directamente con tu nube privada (S3 / WebDAV)**, así la sincronización móvil funciona en cualquier momento aunque el ordenador esté apagado o en otra red. Cualquier actualización futura de modelo, clave o preferencias en escritorio se descargará automáticamente en tu teléfono a través de la nube privada.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/sync-multi-device.png" alt="Ajustes de sincronización multidispositivo de Leeef Reader mostrando almacenamiento S3 o WebDAV y dispositivos vinculados" width="420" />
      <br />
      <sub>Ajustes → Sincronización multidispositivo: nube privada y dispositivos vinculados</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/mcp.png" alt="Ajustes de IA e integraciones de Leeef Reader mostrando Servicio MCP local y modelo de IA personalizado" width="420" />
      <br />
      <sub>Ajustes → IA e integraciones: Servicio MCP local y modelo de IA</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/sync-setting.png" alt="Ajustes de IA e integraciones de Leeef Reader mostrando Bibliotecas en red (OPDS / WebDAV) y Conectores de notas (EdgeEver / Notion / Obsidian)" width="840" />
  <br />
  <sub>Ajustes → IA e integraciones: Bibliotecas en red (OPDS / WebDAV) y Conectores de notas (EdgeEver / Notion / Obsidian)</sub>
</p>

---

<a id="developer-guide"></a>
## Guía de desarrollo

### Inicio rápido

```sh
cd apps/reader
bun install
bun run fonts:fetch   # Descargar las fuentes de lectura integradas la primera vez
bun run tauri dev
```

Pruebas: `bun run test` (frontend) y `cargo test --lib` (en `apps/reader/src-tauri`). La depuración en Android utiliza **únicamente dispositivos físicos USB**; consulta [docs/tauri-reader.md (zh-CN)](../tauri-reader.md) para compilaciones móviles.

### Arquitectura y pila tecnológica

- **Aplicación e interfaz**: Tauri 2, Vite, React 19, TypeScript, Tailwind CSS v4 y shadcn/ui.
- **Motor de lectura**: [foliate-js](https://github.com/johnfactotum/foliate-js) integrado (vendored) y PDF.js en el WebView del sistema, con captura nativa de deslizamiento móvil en `native-bridge` ([benchmarks (zh-CN)](../page-turn-performance.md)).
- **Backend y MCP**: Rust (`apps/reader/src-tauri`) con SQLite (`rusqlite`) y el SDK oficial de MCP para Rust (`rmcp`).

<details>
<summary>📁 Desplegar: Estructura del proyecto</summary>

```text
apps/reader                 Cliente Tauri 2 + Vite + React
apps/reader/public/vendor/foliate-js
                            Paginador de ebooks integrado (EPUB / MOBI / AZW3 / FB2 / PDF)
apps/reader/src-tauri       Host Rust, SQLite, sincronización cifrada, EdgeEver y MCP
apps/reader/src-tauri/plugins/native-bridge
                            Captura nativa de página móvil y selector de archivos
docs                        Arquitectura, benchmarks de paso de página, vinculación y lanzamientos
store-assets                Fichas de tiendas, políticas de privacidad y capturas
assets/brand                Logo e identidad de marca
.github/workflows           Flujos de CI y publicación multiplataforma
```

</details>

---

<a id="community"></a>
## Comunidad y comentarios

- **Incidencias y sugerencias**: [GitHub Issues](https://github.com/tianma-if/leeef-reader/issues)
- **Versiones y notas de cambio**: [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases)
- **Política de privacidad**: [privacy-policy.en-US.md](../../store-assets/privacy-policy.en-US.md)

## Proyectos relacionados

- [EdgeEver](https://github.com/tianma-if/edgeever) — Aplicación de notas nativa para IA y base de conocimiento personal de código abierto (100 % gratis en Cloudflare o autoalojada con Docker), compatible de forma nativa con la sincronización de extractos por libro y capítulo y estadísticas de lectura de Leeef Reader.

## Enlaces recomendados

- [LINUX DO](https://linux.do/) — Comunidad para compartir tecnología y proyectos de código abierto.

<a id="sponsor"></a>
## Patrocinar y apoyar

Leeef Reader es un proyecto gratuito y de código abierto. Mantener el desarrollo multiplataforma en macOS, Windows, Linux, Android e iOS, las pruebas en dispositivos reales y la infraestructura de firma de código requiere esfuerzo y recursos constantes.

- [Apoyar a Leeef Reader](../sponsor.md) — Donación voluntaria mediante WeChat Pay o Alipay

## Agradecimientos

- La paginación de EPUB y los adaptadores de formato utilizan [foliate-js](https://github.com/johnfactotum/foliate-js), incluido en este repositorio.
- La interfaz de la aplicación utiliza [shadcn/ui](https://ui.shadcn.com/) y [Tauri](https://tauri.app/).
- El paso de página deslizante en móvil se implementó de forma independiente según el comportamiento público de lectores WebView contemporáneos.
- Leeef Reader se inspira para su interfaz e interacciones en [Readest](https://github.com/readest/readest) e iReader.

## Uso de marca y nombre

El nombre Leeef Reader, el logotipo y otros signos distintivos identifican al proyecto oficial. Los forks y versiones modificadas pueden indicar que se basan en Leeef Reader, pero no deben implicar carácter oficial ni inducir a error a los usuarios. La licencia de código abierto no otorga derechos sobre la marca; cualquier otro uso requiere permiso previo por escrito de los responsables del proyecto.

## Aviso legal

Leeef Reader es un lector local de libros electrónicos y una herramienta de sincronización multidispositivo. No proporciona, incluye ni aloja fuentes ni contenidos de libros electrónicos: apoya las ediciones legítimas y asegúrate de tener derecho a usar los archivos que importas. Los libros y extractos mostrados en la documentación o capturas son únicamente para demostración de funciones locales; si algún contenido plantea dudas de derechos de autor o privacidad, contacta con los mantenedores para su retirada inmediata. Si eliges conectar servicios de terceros como modelos de IA o almacenamiento en la nube, su uso y privacidad se rigen por los términos de dichos proveedores.

## Licencia

[AGPL-3.0](../../LICENSE)
