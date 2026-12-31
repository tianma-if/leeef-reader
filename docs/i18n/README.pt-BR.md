<div align="center">
  <img src="../../assets/brand/leeef-reader-logo.png" alt="Logo do Leeef Reader" width="64" height="64" />
  <h1>Leeef Reader</h1>
  <p>
    <b>Leitor de e-books multiplataforma e de código aberto com sincronização criptografada de ponta a ponta em nuvem privada e MCP nativo — transformando sua biblioteca em uma base de conhecimento acessível à IA.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/leeef-reader/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/leeef-reader?color=eab308&amp;label=Stars" alt="Estrelas no GitHub" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="https://img.shields.io/github/v/release/tianma-if/leeef-reader?color=16a34a&amp;label=Release" alt="Última versão" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/releases"><img src="https://img.shields.io/github/downloads/tianma-if/leeef-reader/total?color=0284c7&amp;label=Downloads" alt="Downloads no GitHub Releases" /></a>
    <a href="https://github.com/tianma-if/leeef-reader/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tianma-if/leeef-reader/ci.yml?branch=main&amp;label=CI" alt="Status de CI" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/License-AGPL_v3-2563eb" alt="Licença: AGPL v3" /></a>
    <a href="#sponsor"><img src="https://img.shields.io/badge/Sponsor-Leeef_Reader-ea4aaa?logo=github-sponsors" alt="Apoiar o projeto" /></a>
  </p>
  <p>
    <a href="../../README.md">English</a> | <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="README.ja.md">日本語</a> | <a href="README.de.md">Deutsch</a> | <a href="README.es.md">Español</a> | <a href="README.fr.md">Français</a> | <b>Português (Brasil)</b>
  </p>
  <p>
    <a href="#downloads">📥 Downloads</a> &nbsp;|&nbsp;
    <a href="#reading">📖 Experiência de leitura</a> &nbsp;|&nbsp;
    <a href="#sync">☁️ Sincronização privada</a> &nbsp;|&nbsp;
    <a href="#ai">🔌 MCP e IA</a> &nbsp;|&nbsp;
    <a href="#setup">⚡ Configuração rápida</a> &nbsp;|&nbsp;
    <a href="#developer-guide">🛠️ Guia de desenvolvimento</a> &nbsp;|&nbsp;
    <a href="#community">💬 Comunidade</a>
  </p>
  <p>
    <img src="../../assets/readme/leeef-reader-hero-en.webp" alt="Prévia da leitura móvel e estante de desktop do Leeef Reader" width="900" />
  </p>
</div>

<a id="downloads"></a>
## Downloads

<p>
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/macos-dark.svg" /><img src="../../assets/readme/platforms/macos.svg" alt="Baixar Leeef Reader para macOS" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Baixar Leeef Reader para Windows" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/leeef-reader/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="../../assets/readme/platforms/tux-dark.svg" /><img src="../../assets/readme/platforms/tux.svg" alt="Baixar Leeef Reader para Linux (AppImage x64)" width="40" height="40" /></picture></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader"><img src="../../assets/readme/platforms/google-play.svg" alt="Baixar Leeef Reader no Google Play" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/app/id6805425493"><img src="../../assets/readme/platforms/app-store.svg" alt="Baixar Leeef Reader na App Store" width="40" height="40" /></a>
</p>

- **macOS**: Instalador universal em [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Windows**: Instalador x64 em [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest).
- **Linux**: AppImage x64 em [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases/latest) ([guia para Linux](../linux.md)).
- **Android**: Instale pelo [Google Play](https://play.google.com/store/apps/details?id=dev.leeef.leeef_reader).
- **iOS / iPadOS**: Instale pela [App Store](https://apps.apple.com/app/id6805425493) (ainda indisponível na App Store da China continental; use um Apple ID de outra região).

---

<a id="why"></a>
## Por que o Leeef Reader

O Leeef Reader foi feito para leitores assíduos e ecléticos que mantêm uma **biblioteca local própria** e resolve três dores recorrentes:

- **Sem aprisionamento de plataforma para sua biblioteca**: Assinaturas comerciais sincronizam livros, mas prendem anos de e-books, histórico de leitura e trechos dentro de um ecossistema fechado. Sua biblioteca pertence à sua própria nuvem privada — sem mensalidades e sem dependência de fornecedor.
- **Um ciclo bidirecional de conhecimento com IA**: Ler é, em essência, o processo de construir um sistema de conhecimento pessoal. Com MCP nativo, agentes de IA externos podem tanto organizar e limpar uma biblioteca extensa quanto consultar seus livros e trechos como **conhecimento externo** para escrita e tomada de decisão.
- **Notas estruturadas em vez de exportações estáticas**: Trechos e anotações podem sincronizar automaticamente por livro e capítulo em notas navegáveis com sumário (sincronização em tempo real com [EdgeEver](https://github.com/tianma-if/edgeever), Notion e Obsidian) para consulta e reaproveitamento contínuos.

---

<a id="reading"></a>
## 1. Experiência de leitura

- **Virada de página ultrafluida**: Alimentada por composição via GPU e renderização nativa em iOS / Android, com suporte a deslizamentos rápidos interrompíveis e pré-carregamento de capítulos para leitura sem engasgos — deslize acompanhando o dedo no celular, paginação animada no desktop e rolagem contínua.
- **Ampla compatibilidade e recursos essenciais**: Compatível com EPUB, PDF (com **reflow de PDF** e recorte de margens), TXT, MOBI, AZW3 e FB2; inclui fontes selecionadas, temas papel e escuro, **modo E-Ink**, conversão entre chinês simplificado e tradicional, leitura em voz alta (TTS) e interface em 8 idiomas comuns.
- **Trechos, cartões de citação e estatísticas**: Gesto de puxar a página para baixo para alternar marcadores, busca de trechos e anotações entre livros, exportação em Markdown / TXT, cartões de citação compartilháveis em imagem e estatísticas de leitura (tempo de leitura, sequências, dias ativos e hábitos).

<a id="sync"></a>
## 2. Sincronização entre dispositivos em nuvem privada

- **Sincronização criptografada sem conta na sua própria nuvem**: Conecte seu próprio armazenamento compatível com S3 (Cloudflare R2, AWS S3, MinIO, outros provedores em nuvem ou seu próprio NAS / VPS) ou servidor WebDAV. Livros, capas, progresso, trechos, anotações, marcadores e estantes são criptografados de ponta a ponta no dispositivo antes do envio — sem mensalidades nem dependência de fornecedor. Considerando ~5 MB por livro, apenas o plano gratuito do Cloudflare R2 comporta cerca de 2.000 livros sem cobrança de tráfego de saída, com histórico local de versões e pacotes criptografados de recuperação offline.
- **Configure uma vez no desktop e sincronize direto pela sua nuvem**: Estar no mesmo Wi-Fi ou parear via QR Code só é necessário uma única vez para transferir as configurações de nuvem, IA e integrações para o celular — sem digitar chaves manualmente no aparelho móvel. Após o pareamento, desktop e celular sincronizam cada um diretamente com a sua nuvem privada (S3 / WebDAV), mantendo o celular sincronizado mesmo com o computador desligado; futuras trocas de modelo, rotações de chave ou ajustes de sincronização no desktop são sincronizados automaticamente e criptografados pela nuvem, sem precisar parear novamente ([documentação de design (zh-CN)](../trusted-device-sync.md)).
- **Exportação em um clique, liberdade total**: No desktop, exporte livros individuais, em lote ou a biblioteca inteira (`Configurações → Dados e backup`) como arquivos padrão sem DRM organizados por estante com nomes legíveis, trechos em Markdown e `library.json` aberto — livre para migrar para outro leitor quando quiser.
- **Sincronização de notas em tempo real (EdgeEver / Notion / Obsidian)**: Sincroniza em tempo real trechos e anotações por livro e capítulo com o [EdgeEver](https://github.com/tianma-if/edgeever), Notion ou um cofre local do Obsidian com sumário estruturado — atualizando apenas o bloco gerenciado sem sobrescrever suas anotações pessoais ou backlinks — além de sincronização opcional de estatísticas de leitura ([documentação de conectores (zh-CN)](../note-connectors.md)).

<p align="center">
  <img src="../../assets/example/sync-notes/edgeever.png" alt="Exemplo de trechos do Leeef Reader sincronizados automaticamente com o EdgeEver, organizados por livro e capítulo com sumário" width="820" />
  <br />
  <sub>Exemplo 1: Trechos e anotações sincronizados automaticamente com o EdgeEver por livro e capítulo</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion1.png" alt="Leeef Reader sincronizado com um banco de dados do Notion com colunas de título, autor, total de trechos, avaliação e progresso" width="420" />
      <br />
      <sub>Exemplo 2 (Esquerda): Banco de dados no Notion com metadados e contagem de trechos</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/sync-notes/notion2.png" alt="Página de livro no Notion sincronizada pelo Leeef Reader com trechos agrupados por capítulo e sumário" width="420" />
      <br />
      <sub>Exemplo 2 (Direita): Página de livro no Notion com trechos por capítulo e sumário</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/obsidian.png" alt="Exemplo de trechos do Leeef Reader sincronizados com um cofre local do Obsidian com propriedades YAML e sumário por capítulo" width="820" />
  <br />
  <sub>Exemplo 3: Sincronização com um cofre local do Obsidian com propriedades YAML (progresso, total de trechos, tags) e sumário por capítulo</sub>
</p>

<a id="ai"></a>
## 3. MCP nativo e IA

- **Serviço MCP local integrado**: Ativado automaticamente no desktop (pode ser desativado a qualquer momento) — copie a configuração de conexão com um clique para conectar Claude Code, Codex, Antigravity ou qualquer agente de IA compatível com MCP: delegue importações em lote, limpeza da biblioteca, arquivamento incremental e configuração da sincronização S3/WebDAV (alterações exigem confirmação), ou permita que seu agente consulte texto completo, trechos e estatísticas sob demanda como **conhecimento externo para escrita e tomada de decisão**.
- **Traga seu próprio modelo de IA**: Configure qualquer API compatível com OpenAI (OpenAI, DeepSeek, OpenRouter etc.) uma vez no desktop — sincronizada automaticamente com o celular — para perguntas e respostas entre livros, além de explicação de trechos, tradução e resumo de capítulos durante a leitura.
- **Acesso remoto e na nuvem via Tailscale ou tunelamento**: Permite configurar o endereço de escuta e uma porta fixa; combinado com Tailscale ou tunelamento seguro, você pode até conectar seu MCP local a agentes remotos ou na nuvem para acesso contínuo de qualquer dispositivo ou lugar.

### Recursos do MCP

| Área | Recursos |
| --- | --- |
| **Biblioteca e metadados** | Listar/buscar livros, consultar metadados e estatísticas da biblioteca; importar e-books locais (EPUB / PDF / TXT / MOBI / AZW3 / FB2), editar título/autor/descrição/avaliação e fazer exclusão lógica (soft-delete) de livros. |
| **Texto completo e busca** | Consultar o sumário (TOC), ler capítulos ou intervalos de páginas de PDF (baixa sob demanda livros sincronizados na nuvem) e pesquisar no texto completo de um livro ou dos livros disponíveis localmente com trechos de contexto. |
| **Estantes** | Consultar hierarquias aninhadas de estantes; criar, renomear, mover ou excluir estantes (preservando os livros), e adicionar, remover ou mover livros entre estantes. |
| **Trechos e marcadores** | Listar e pesquisar trechos/anotações entre livros com referência de capítulo e links diretos `leeef-reader://`; criar, editar ou excluir trechos (aciona a sincronização com os conectores de notas ativos) e marcadores. |
| **Progresso, recapitulações e estatísticas** | Consultar progresso de leitura, recapitulações sem spoilers até a posição salva (com link para retomar), sequências, hábitos por dia/horário, revisões por período e histórico de sessões; atualizar progresso de leitura. |
| **Sincronização em nuvem privada** | Consultar status de sincronização e dispositivos pareados (credenciais ocultadas), testar conectividade de leitura/escrita S3/WebDAV sem salvar, configurar armazenamento S3/WebDAV e escopo, e acionar a sincronização sob demanda. |

> Escuta por padrão apenas localmente em `127.0.0.1` (com endereço de escuta e porta fixa opcionais) com autenticação por token Bearer, expondo tanto ferramentas MCP quanto recursos `leeef://`. Toda alteração na biblioteca ou na configuração de sincronização passa por confirmação em duas etapas (`confirm_write` → `apply_write`) com registro de auditoria; credenciais de sincronização são somente gravação e nunca são retornadas.

### Exemplos de prompts MCP

- *"Configure a sincronização entre dispositivos usando meu bucket Cloudflare R2, teste a conectividade de leitura/escrita e ative a sincronização completa da biblioteca."*
- *"Importe os e-books em `~/Downloads/ebooks`, organize-os em estantes por assunto e preencha as descrições ausentes."*
- *"Reúna argumentos e citações exatas dos meus livros e trechos sobre decisões de longo prazo para estruturar um ensaio."*
- *"Onde parei em Walden? Faça uma recapitulação sem spoilers até minha posição atual de leitura."*
- *"Pesquise em todos os meus trechos passagens sobre 'viver deliberadamente' e inclua links diretos para as páginas originais."*
- *"Revise meu tempo de leitura, sequência ativa e trechos salvos em todos os livros neste mês."*

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure-mcp-connect.png" alt="Conectando o Leeef Reader a um agente de IA externo colando a configuração MCP local copiada com um clique" width="760" />
  <br />
  <sub>Exemplo 1: Cole a configuração MCP local para conectar seu agente de IA em uma única etapa</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-structure.png" alt="Agente de IA analisando a biblioteca e propondo uma hierarquia temática de estantes em 2 níveis" width="760" />
  <br />
  <sub>Exemplo 2: Analise a biblioteca e crie uma árvore de estantes multinível sob medida para suas preferências de leitura</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manager-library-data-cleaning.png" alt="Após confirmação, o agente de IA organiza a biblioteca: categoriza livros, padroniza 106 títulos e autores, remove 22 cópias duplicadas com segurança e preserva todos os trechos e marcadores" width="760" />
  <br />
  <sub>Exemplo 3: Limpeza da biblioteca após confirmação — categorizar livros, padronizar títulos e autores e remover duplicatas com segurança preservando todos os trechos</sub>
</p>

<p align="center">
  <img src="../../assets/example/ai/ai-manage-library-book-added.png" alt="Manutenção incremental contínua via agente de IA: classificar livros recém-adicionados, limpar marcas d'água dos títulos, completar autores ausentes e remover edições corrompidas" width="760" />
  <br />
  <sub>Exemplo 4: Manutenção contínua — arquivar automaticamente novas importações, preencher metadados ausentes e remover edições duplicadas ou corrompidas</sub>
</p>

---

<a id="setup"></a>
## Configuração rápida (Fluxo entre dispositivos em 2 minutos)

1. **Configure uma vez no desktop** (macOS / Windows / Linux):
   - **Conecte seu agente de IA (MCP)**: Abra `Configurações → IA e integrações → Serviço MCP local` e clique em **Copiar configuração de conexão** para colar no Claude Code, Codex ou Antigravity (seu agente também pode ajudar a configurar Cloudflare R2 / S3 ou WebDAV e gravar/testar a sincronização diretamente via MCP).
   - **Ative a sincronização em nuvem privada**: Abra `Configurações → Sincronização entre dispositivos` (ou delegue ao seu agente de IA conectado via MCP), insira suas credenciais S3 ou WebDAV e defina `Escopo da sincronização` como **Configurações e biblioteca**.
   - **IA e conectores de notas opcionais**: Em `Configurações → IA e integrações`, adicione uma chave de API compatível com OpenAI e configure opcionalmente EdgeEver, Notion ou Obsidian em `Conectores de notas`.
2. **Pareie o celular com o desktop (apenas uma vez)**:
   - O mesmo Wi-Fi só é necessário no pareamento inicial: abra `Configurações → Sincronização entre dispositivos` nos dois aparelhos e toque em **Parear novo dispositivo**, selecione o computador ou escaneie o QR Code e confirme o código de verificação para receber todas as configurações criptografadas — sem configuração extra no celular (ou use um pacote criptografado de recuperação offline entre redes diferentes).
3. **Sincronize de forma independente pela sua nuvem privada**:
   - Depois de pareados, seu celular e computador **sincronizam cada um diretamente com a sua nuvem privada (S3 / WebDAV)** — assim a sincronização móvel funciona a qualquer momento, mesmo com o computador desligado ou em outra rede. Quaisquer atualizações futuras de modelo, chave ou preferências no desktop são obtidas automaticamente pelo celular via nuvem privada.

<table>
  <tr>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/sync-multi-device.png" alt="Configurações de sincronização entre dispositivos do Leeef Reader exibindo armazenamento compatível com S3 ou WebDAV e dispositivos pareados" width="420" />
      <br />
      <sub>Configurações → Sincronização entre dispositivos: nuvem privada e dispositivos pareados</sub>
    </td>
    <td align="center" width="50%">
      <img src="../../assets/example/setting/mcp.png" alt="Configurações de IA e integrações do Leeef Reader exibindo Serviço MCP local e modelo de IA personalizado" width="420" />
      <br />
      <sub>Configurações → IA e integrações: Serviço MCP local e modelo de IA</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="../../assets/example/sync-notes/sync-setting.png" alt="Configurações de IA e integrações do Leeef Reader exibindo Bibliotecas em rede (OPDS / WebDAV) e Conectores de notas (EdgeEver / Notion / Obsidian)" width="840" />
  <br />
  <sub>Configurações → IA e integrações: Bibliotecas em rede (OPDS / WebDAV) e Conectores de notas (EdgeEver / Notion / Obsidian)</sub>
</p>

---

<a id="developer-guide"></a>
## Guia de desenvolvimento

### Início rápido

```sh
cd apps/reader
bun install
bun run fonts:fetch   # Baixar as fontes de leitura integradas na primeira execução
bun run tauri dev
```

Testes: `bun run test` (frontend) e `cargo test --lib` (em `apps/reader/src-tauri`). A depuração no Android utiliza **apenas dispositivos físicos USB**; consulte [docs/tauri-reader.md (zh-CN)](../tauri-reader.md) para compilações móveis.

### Arquitetura e stack técnica

- **App e UI**: Tauri 2, Vite, React 19, TypeScript, Tailwind CSS v4 e shadcn/ui.
- **Motor de leitura**: [foliate-js](https://github.com/johnfactotum/foliate-js) incorporado (vendored) e PDF.js na WebView do sistema, com captura nativa de deslizamento móvel em `native-bridge` ([benchmarks (zh-CN)](../page-turn-performance.md)).
- **Backend e MCP**: Rust (`apps/reader/src-tauri`) com SQLite (`rusqlite`) e o SDK oficial de MCP para Rust (`rmcp`).

<details>
<summary>📁 Expandir: Estrutura do projeto</summary>

```text
apps/reader                 Cliente Tauri 2 + Vite + React
apps/reader/public/vendor/foliate-js
                            Paginador de e-books incorporado (EPUB / MOBI / AZW3 / FB2 / PDF)
apps/reader/src-tauri       Host Rust, SQLite, sincronização criptografada, EdgeEver e MCP
apps/reader/src-tauri/plugins/native-bridge
                            Captura nativa de página móvel e seletor de arquivos
docs                        Arquitetura, benchmarks de virada de página, pareamento e releases
store-assets                Fichas de lojas, políticas de privacidade e capturas
assets/brand                Logo e identidade visual
.github/workflows           Workflows de CI e publicação multiplataforma
```

</details>

---

<a id="community"></a>
## Comunidade e feedback

- **Problemas e sugestões**: [GitHub Issues](https://github.com/tianma-if/leeef-reader/issues)
- **Versões e notas de lançamento**: [GitHub Releases](https://github.com/tianma-if/leeef-reader/releases)
- **Política de privacidade**: [privacy-policy.en-US.md](../../store-assets/privacy-policy.en-US.md)

## Projetos relacionados

- [EdgeEver](https://github.com/tianma-if/edgeever) — Aplicativo de anotações open source nativo para IA e base de conhecimento pessoal (100% gratuito na Cloudflare ou auto-hospedado via Docker), com suporte nativo para sincronização de trechos por livro e capítulo e estatísticas de leitura do Leeef Reader.

## Links amigos

- [LINUX DO](https://linux.do/) — Comunidade para compartilhamento de tecnologia e projetos open source.

<a id="sponsor"></a>
## Patrocínio e apoio

O Leeef Reader é um projeto gratuito e de código aberto. Manter o desenvolvimento multiplataforma para macOS, Windows, Linux, Android e iOS, os testes em dispositivos reais e a infraestrutura de assinatura de código exige esforço e recursos contínuos.

- [Apoiar o Leeef Reader](../sponsor.md) — Doação voluntária via WeChat Pay ou Alipay

## Agradecimentos

- A paginação de EPUB e os adaptadores de formato usam [foliate-js](https://github.com/johnfactotum/foliate-js), incorporado neste repositório.
- A interface do aplicativo usa [shadcn/ui](https://ui.shadcn.com/) e [Tauri](https://tauri.app/).
- A virada de página deslizante em dispositivos móveis foi implementada de forma independente com base no comportamento público de leitores WebView contemporâneos.
- O Leeef Reader se inspira para sua interface e interações no [Readest](https://github.com/readest/readest) e no iReader.

## Uso de marca e identidade

O nome Leeef Reader, o logotipo e outros identificadores de marca distinguem o projeto oficial. Forks e versões modificadas podem informar que são baseados no Leeef Reader, mas não devem sugerir status oficial nem induzir usuários a erro. A licença de código aberto não concede direitos de marca registrada; outros usos requerem permissão prévia por escrito dos mantenedores do projeto.

## Aviso legal

O Leeef Reader é um leitor local de e-books e uma ferramenta de sincronização entre dispositivos. Ele não fornece, inclui nem hospeda fontes de livros ou conteúdo de e-books — apoie edições legítimas e certifique-se de ter direito de uso sobre os arquivos importados. Livros e trechos exibidos na documentação ou capturas de tela servem apenas para demonstração de recursos locais; caso algum conteúdo levante questões de direitos autorais ou privacidade, entre em contato com os mantenedores para remoção imediata. Se você optar por conectar serviços de terceiros, como modelos de IA ou armazenamento em nuvem, o uso e a privacidade são regidos pelos termos desses provedores.

## Licença

[AGPL-3.0](../../LICENSE)
