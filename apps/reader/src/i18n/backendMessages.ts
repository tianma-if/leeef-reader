import { getLocale, t, type MessageKey, type SupportedLocale } from './index'

const EXACT_MESSAGE_MAP: ReadonlyArray<readonly [string, MessageKey]> = [
  // backup.rs
  ['备份密码至少需要 12 个字符', 'backend.backup.passwordTooShort'],
  [
    '当前备份支持总计 128 MiB 的书籍与封面，请使用书库同步保存更大的书库',
    'backend.backup.exceeds128MiB',
  ],
  ['书籍文件已变化，无法生成完整备份', 'backend.backup.bookFileChanged'],
  ['备份期间书库发生变化，请重试', 'backend.backup.libraryChangedDuringBackup'],
  ['备份加密失败', 'backend.backup.encryptFailed'],
  ['备份文件超过当前支持大小', 'backend.backup.fileTooLarge'],
  ['不是有效的书库备份文件', 'backend.backup.invalidBackupFile'],
  ['不支持此备份版本', 'backend.backup.unsupportedBackupVersion'],
  ['备份盐值无效', 'backend.backup.invalidSalt'],
  ['备份随机数无效', 'backend.backup.invalidNonce'],
  ['备份加密参数无效', 'backend.backup.invalidCipherParams'],
  ['备份内容无效', 'backend.backup.invalidContent'],
  ['密码错误或备份已损坏', 'backend.backup.wrongPasswordOrCorrupted'],
  ['备份数据格式无效', 'backend.backup.invalidDataFormat'],
  ['不支持此书库版本', 'backend.backup.unsupportedLibraryVersion'],
  ['备份对象标识无效', 'backend.backup.invalidObjectId'],
  ['备份对象损坏', 'backend.backup.corruptedObject'],
  ['备份过大', 'backend.backup.tooLarge'],
  ['备份文件校验失败', 'backend.backup.checksumFailed'],
  ['备份缺少书籍或封面文件', 'backend.backup.missingBookOrCover'],
  ['书籍缺少文件标识', 'backend.backup.missingBookHash'],
  ['书库文件不完整，无法备份或恢复', 'backend.backup.incompleteLibraryFiles'],
  ['备份版本无效', 'backend.backup.invalidClockVersion'],

  // db.rs
  ['导入后未找到书籍', 'backend.db.bookNotFoundAfterImport'],
  ['未找到书籍', 'backend.sync.bookNotFound'],
  ['书籍文件尚未下载到本地', 'backend.db.bookNotDownloaded'],
  ['本地书籍文件不存在', 'backend.db.localFileMissing'],
  ['此书摘已删除或不在此书库中', 'backend.db.excerptDeletedOrMissing'],
  ['阅读时长必须大于零', 'backend.db.durationMustBePositive'],

  // edgeever.rs
  [
    'EdgeEver 已启用，但实例地址或 API Token 未填写完整',
    'backend.edgeever.incompleteCredentials',
  ],
  ['EdgeEver 实例地址无效', 'backend.edgeever.invalidEndpoint'],
  ['EdgeEver 实例必须使用 HTTPS（本机 localhost 除外）', 'backend.edgeever.httpsRequired'],
  ['等待分类', 'backend.edgeever.defaultInbox'],
  [
    '无法访问 EdgeEver 的「等待分类」，请检查 Token 的笔记本权限或选择其他笔记本',
    'backend.edgeever.cannotAccessInbox',
  ],
  ['EdgeEver 同步尚未启用', 'backend.edgeever.notEnabled'],
  [
    '连接成功，Token 具备 read:notebooks 与 read:memos 权限',
    'backend.edgeever.connectSuccess',
  ],
  ['EdgeEver 未返回导入结果', 'backend.edgeever.noImportResult'],
  ['EdgeEver 未返回可同步的笔记', 'backend.edgeever.noSyncableNote'],
  ['EdgeEver 中的书摘笔记已移到废纸篓', 'backend.edgeever.noteTrashed'],
  ['EdgeEver 中的阅读统计笔记已移到废纸篓', 'backend.edgeever.statsNoteTrashed'],
  [
    'EdgeEver 笔记中有多个 Leeef Reader 书摘区',
    'backend.edgeever.multipleExcerptSections',
  ],
  [
    'EdgeEver 笔记中有多个 Leeef Reader 阅读统计区',
    'backend.edgeever.multipleStatsSections',
  ],
  ['EdgeEver 未返回可编辑的笔记正文', 'backend.edgeever.noEditableBody'],
  ['EdgeEver 笔记在同步期间连续变动，请稍后重试', 'backend.edgeever.concurrentChangeRetry'],
  ['EdgeEver 同步尚未完整配置', 'backend.edgeever.notConfigured'],
  ['连接器同步尚未完整配置', 'backend.connectors.notConfigured'],
  ['当前平台不支持本地目录选择', 'backend.connectors.directoryPickerUnsupported'],

  // obsidian connector
  ['Obsidian Vault 路径未填写', 'backend.obsidian.vaultPathRequired'],
  ['Obsidian Vault 目录不存在', 'backend.obsidian.vaultNotFound'],
  ['Obsidian Vault 路径不是文件夹', 'backend.obsidian.vaultNotDirectory'],
  ['相对路径不能为空', 'backend.obsidian.relativePathEmpty'],
  ['路径不能包含上级目录跳转（..）', 'backend.obsidian.pathTraversal'],
  ['路径包含非法目录片段', 'backend.obsidian.invalidPathSegment'],
  ['连接成功，已检测到 Obsidian Vault 且目录可写', 'backend.obsidian.connectSuccessVault'],
  ['连接成功，本地 Markdown 目录可写', 'backend.obsidian.connectSuccessFolder'],
  ['Obsidian 笔记中有多个 Leeef Reader 书摘区', 'backend.obsidian.multipleExcerptSections'],
  ['Obsidian 笔记中有多个 Leeef Reader 阅读统计区', 'backend.obsidian.multipleStatsSections'],

  // notion connector
  ['Notion Integration Token 未填写', 'backend.notion.tokenRequired'],
  ['Notion 目标数据库或页面尚未选择', 'backend.notion.targetRequired'],
  ['Notion 目标 ID 未填写', 'backend.notion.targetIdRequired'],
  ['Notion 目标 ID 格式无效', 'backend.notion.invalidTargetId'],
  ['Notion API 地址无效', 'backend.notion.invalidApiBase'],
  ['Notion 请求频次受限，请稍后重试', 'backend.notion.rateLimited'],
  ['Notion 数据库缺少属性定义', 'backend.notion.missingDbProperties'],
  ['Notion 数据库缺少标题（Title）列', 'backend.notion.missingDbTitle'],
  ['Notion 未返回新建页面 ID', 'backend.notion.missingCreatedPageId'],
  ['Notion 中的书摘页面已移到废纸篓', 'backend.notion.noteTrashed'],
  ['Notion 中的阅读统计页面已移到废纸篓', 'backend.notion.statsNoteTrashed'],
  ['Notion 页面中有多个 Leeef Reader 书摘区', 'backend.notion.multipleExcerptSections'],
  ['Notion 页面中有多个 Leeef Reader 阅读统计区', 'backend.notion.multipleStatsSections'],

  // network_library
  ['请填写网络书库地址', 'backend.networkLibrary.urlRequired'],
  ['网络书库地址无效', 'backend.networkLibrary.invalidUrl'],
  ['网络书库地址仅支持 HTTP 或 HTTPS 协议', 'backend.networkLibrary.httpSchemeOnly'],
  ['请填写认证用户名', 'backend.networkLibrary.usernameRequired'],
  ['请填写 Bearer Token', 'backend.networkLibrary.tokenRequired'],
  ['请填写自定义请求头名称与值', 'backend.networkLibrary.headerRequired'],
  ['自定义请求头名称无效', 'backend.networkLibrary.invalidHeaderName'],
  ['自定义请求头值包含无效字符', 'backend.networkLibrary.invalidHeaderValue'],
  ['认证令牌包含无效字符', 'backend.networkLibrary.invalidToken'],
  ['未找到对应的网络书库配置', 'backend.networkLibrary.sourceNotFound'],
  ['网络书库搜索描述格式无效', 'backend.networkLibrary.invalidOpensearch'],
  ['搜索地址格式无效', 'backend.networkLibrary.invalidSearchUrl'],
  ['无法解析 OPDS 目录（XML 格式无效）', 'backend.networkLibrary.invalidOpdsXml'],
  ['目标地址不是有效的 OPDS 目录', 'backend.networkLibrary.notOpdsCatalog'],
  ['无法解析 OPDS 2.0 目录（JSON 格式无效）', 'backend.networkLibrary.invalidOpds2Json'],
  ['目标地址不是有效的 OPDS 2.0 目录', 'backend.networkLibrary.notOpds2Catalog'],
  ['无法解析 WebDAV 目录响应（XML 格式无效）', 'backend.networkLibrary.invalidWebdavXml'],
  ['目标地址未返回有效的 WebDAV 目录列表', 'backend.networkLibrary.notWebdavMultistatus'],
  ['目标服务器不支持 WebDAV 目录浏览（PROPFIND）', 'backend.networkLibrary.webdavUnsupported'],
  ['电子书文件超过 256 MiB 限制', 'backend.networkLibrary.bookTooLarge'],
  ['下载的文件为空', 'backend.networkLibrary.emptyDownload'],
  [
    '下载返回了网页而非电子书文件，请检查认证或直链地址',
    'backend.networkLibrary.htmlInsteadOfBook',
  ],
  [
    '暂不支持该电子书格式，仅支持 EPUB / PDF / TXT / MOBI / AZW3 / FB2',
    'backend.networkLibrary.unsupportedFormat',
  ],
  ['服务器响应内容过大', 'backend.networkLibrary.responseTooLarge'],
  ['重定向地址无效', 'backend.networkLibrary.invalidRedirect'],
  ['不支持的重定向协议', 'backend.networkLibrary.unsupportedRedirect'],
  ['重定向次数过多', 'backend.networkLibrary.tooManyRedirects'],
  ['网络书库地址不存在（HTTP 404）', 'backend.networkLibrary.notFound'],
  ['连接网络书库超时，请检查网络或服务器地址', 'backend.networkLibrary.timeout'],
  [
    'HTTPS 证书校验失败；如使用自签名证书，可在书源设置中开启「允许自签名证书」',
    'backend.networkLibrary.tlsFailed',
  ],

  // epub.rs / export.rs / lib.rs / reading_links.rs
  ['EPUB 缓存不可用', 'backend.epub.cacheUnavailable'],
  ['导出目标目录不存在', 'backend.export.destNotFound'],
  ['书库中暂无可导出的书籍', 'backend.export.noBooks'],
  ['当前平台暂不支持导出电子书文件', 'backend.export.bookFileUnsupported'],
  ['当前平台暂不支持导出可迁移书库', 'backend.export.portableLibraryUnsupported'],
  ['当前平台不支持在文件管理器中显示', 'backend.platform.revealUnsupported'],
  ['请在手机或平板上扫描配对二维码。', 'backend.pairing.scanOnMobileOnly'],
  ['此链接对应的书籍不在书库中', 'backend.link.bookNotInLibrary'],
  ['此书的文件尚未同步到本机', 'backend.link.bookNotSyncedLocally'],
  ['此书摘没有可打开的原文位置', 'backend.link.excerptNoLocator'],

  // library_sync.rs
  ['无效的书库对象哈希', 'backend.librarySync.invalidObjectHash'],
  ['下载的书库文件校验失败', 'backend.librarySync.downloadChecksumFailed'],
  ['无效数字', 'backend.librarySync.invalidNumber'],
  ['书库记录包含不支持的数据类型', 'backend.librarySync.unsupportedFieldType'],
  ['无效的书库记录', 'backend.librarySync.invalidRecord'],
  ['无效的书库记录版本', 'backend.librarySync.invalidRecordVersion'],
  ['书库记录缺少字段', 'backend.librarySync.missingRecordField'],
  ['书库记录标识不匹配', 'backend.librarySync.recordIdMismatch'],
  ['书库记录引用了无效书籍', 'backend.librarySync.invalidBookRef'],
  ['书籍标识与文件不一致', 'backend.librarySync.bookHashMismatch'],
  ['书库包含未知的数据类型，请更新应用', 'backend.librarySync.unknownDataTypeUpdateApp'],
  ['不支持的历史类型', 'backend.librarySync.unsupportedHistoryKind'],
  ['已移除的书籍', 'backend.librarySync.removedBook'],
  ['历史版本不存在，请刷新后重试', 'backend.librarySync.historyNotFound'],
  ['当前记录已有新修改，请刷新历史并重新确认恢复', 'backend.librarySync.recordModifiedRefresh'],
  ['请先恢复或重新导入这本书，再恢复历史版本', 'backend.librarySync.restoreBookFirst'],

  // trusted_sync.rs
  ['同步空间密钥格式无效', 'backend.sync.invalidSpaceKey'],
  ['未命名书籍', 'backend.sync.untitledBook'],
  ['未找到该书籍', 'backend.sync.bookNotFound'],
  ['同步空间尚未配置，无法下载书籍文件', 'backend.sync.spaceNotConfiguredDownload'],
  ['同步配置与同步空间不匹配。', 'backend.sync.configSpaceMismatch'],
  ['当前设备已加入另一个同步空间，请确认替换后重试。', 'backend.sync.alreadyInAnotherSpace'],
  ['书库', 'backend.sync.libraryItem'],
  ['书库文件尚未齐全，补全文件后将继续同步', 'backend.sync.libraryFilesIncomplete'],
  ['本地书籍文件已变化，请重新导入后同步', 'backend.sync.localBookChangedReimport'],
  ['同步设备标识无效', 'backend.sync.invalidDeviceId'],
  ['书库同步文档版本或身份不匹配', 'backend.sync.docVersionOrIdentityMismatch'],
  ['同步设备数量超出支持范围', 'backend.sync.tooManyDevices'],
  ['远端书籍文件尚未上传完成，请稍后重试', 'backend.sync.remoteBookUploadPending'],
  ['无法加密书库文件', 'backend.sync.encryptLibraryFailed'],
  ['书库文件已损坏', 'backend.sync.libraryFileCorrupted'],
  ['书库文件校验失败', 'backend.sync.libraryChecksumFailed'],
  ['无法加密同步配置', 'backend.sync.encryptConfigFailed'],
  ['不支持的配置文档版本', 'backend.sync.unsupportedConfigVersion'],
  ['配置文档 nonce 无效', 'backend.sync.invalidConfigNonce'],
  ['配置文档校验失败', 'backend.sync.configChecksumFailed'],
  ['无法加密恢复包', 'backend.sync.encryptRecoveryFailed'],
  ['恢复包格式无效', 'backend.sync.invalidRecoveryFormat'],
  ['不支持的恢复包版本', 'backend.sync.unsupportedRecoveryVersion'],
  ['恢复密码错误或恢复包已损坏', 'backend.sync.wrongRecoveryPasswordOrCorrupted'],
  ['恢复包内容无效', 'backend.sync.invalidRecoveryContent'],
  ['恢复密码至少需要 12 个字符', 'backend.sync.recoveryPasswordTooShort'],
  ['内部同步后端错误', 'backend.sync.internalBackendError'],

  // native-bridge dictionary lookup
  ['请选择要查询的词语', 'backend.dictionary.emptyWord'],
  ['请先在阅读设置中填写词典 URL 模板（需包含 {word} 占位符）', 'backend.dictionary.missingTemplate'],
  ['词典 URL 模板需包含 {word} 占位符', 'backend.dictionary.missingPlaceholder'],
  ['桌面端查词需在阅读设置中选择「自定义 URL 模板」并填写词典链接', 'backend.dictionary.desktopRequiresTemplate'],
  ['不支持的词典 URL 协议', 'backend.dictionary.unsafeScheme'],
  ['词典 URL 包含无效控制字符', 'backend.dictionary.invalidControlChars'],
  ['词典 URL 缺少协议头', 'backend.dictionary.missingScheme'],
  ['词典 URL 协议格式无效', 'backend.dictionary.invalidScheme'],
  ['词典 URL 目标地址为空', 'backend.dictionary.emptyTarget'],
  ['词典 HTTP(S) 地址缺少主机名', 'backend.dictionary.missingHost'],
  ['未找到可用的外部词典应用，请先安装支持查词的词典 App 或配置自定义词典 URL', 'backend.dictionary.noAppFound'],
  ['未找到可打开该词典链接的应用', 'backend.dictionary.noUrlHandler'],
  ['无法打开系统词典', 'backend.dictionary.cannotOpenSystem'],
  ['无法打开外部词典', 'backend.dictionary.cannotOpenExternal'],
  ['书库文件传输超过 3 小时，将在下一轮重试', 'backend.sync.transferTimeoutRetry'],
  ['请先在桌面端配置同步地址', 'backend.sync.configureEndpointOnDesktop'],
  ['请先选择 S3 或 WebDAV 同步后端', 'backend.sync.selectBackendFirst'],
  ['S3 地址缺少主机名', 'backend.sync.s3MissingHost'],
  ['同步空间已更换，请重试。', 'backend.sync.spaceReplacedRetry'],

  // pairing.rs & pairing_transport.rs
  ['无法派生配对密钥', 'backend.pairing.deriveKeyFailed'],
  ['无法派生配对密钥。', 'backend.pairing.deriveKeyFailed'],
  ['无法加密配对快照', 'backend.pairing.encryptSnapshotFailed'],
  ['配对快照 nonce 无效', 'backend.pairing.invalidSnapshotNonce'],
  ['配对快照校验失败', 'backend.pairing.snapshotChecksumFailed'],
  ['无法生成配对二维码。', 'backend.pairing.generateQrFailed'],
  ['请扫描 Leeef Reader 配对页面显示的二维码。', 'backend.pairing.invalidQrCode'],
  ['配对请求已结束，请让对方重新发起。', 'backend.pairing.requestEnded'],
  ['配对邀请已过期，请重新开始。', 'backend.pairing.inviteExpired'],
  ['设备标识无效。', 'backend.pairing.invalidDeviceId'],
  ['配对码不正确。', 'backend.pairing.wrongPairingCode'],
  ['未知设备', 'backend.pairing.unknownDevice'],
  ['已有设备在等待确认，请稍后重试。', 'backend.pairing.anotherDeviceWaiting'],
  ['配对已结束，请重新开始。', 'backend.pairing.sessionEnded'],
  ['另一台设备拒绝了配对。', 'backend.pairing.rejectedByPeer'],
  ['等待确认超时，请重新配对。', 'backend.pairing.approvalTimeout'],
  ['这次配对邀请已使用。', 'backend.pairing.inviteAlreadyUsed'],
  ['设备公钥无效。', 'backend.pairing.invalidPublicKey'],
  ['配对公钥无效。', 'backend.pairing.invalidPublicKey'],
  ['请输入已有设备显示的 12 位配对码。', 'backend.pairing.enter12DigitCode'],
  ['配对已取消。', 'backend.pairing.cancelled'],
  [
    '找不到配对会话。请确认两台设备连接同一局域网，并在另一台设备上重新生成配对码。',
    'backend.pairing.sessionNotFoundLan',
  ],
  [
    '无法连接配对设备。请确认两台设备可以在局域网互访，或导入配置文件。',
    'backend.pairing.connectFailedLan',
  ],
  [
    '请在 VPN 或代理应用中允许局域网连接，或暂停 VPN 后重试。',
    'backend.pairing.vpnHint',
  ],
  ['无法读取局域网状态，请检查 Wi-Fi 连接后重试。', 'backend.pairing.lanStatusFailed'],
  ['本机没有可用于配对的局域网连接。请连接 Wi-Fi 后重试。', 'backend.pairing.noLanConnection'],
  ['无法发送配对广播', 'backend.pairing.broadcastFailed'],
  ['无法搜索局域网内的设备。', 'backend.pairing.discoverFailed'],
  ['无法发送发现广播', 'backend.pairing.discoverBroadcastFailed'],
  ['配对邀请已过期，请在另一台设备上重新开始配对。', 'backend.pairing.inviteExpiredOnPeer'],
  ['配对邀请格式无效。', 'backend.pairing.invalidInviteFormat'],
  ['等待配对响应超时，请重试。', 'backend.pairing.responseTimeout'],
  ['配对失败。', 'backend.pairing.failed'],
  ['已有设备返回了无法读取的配对数据。', 'backend.pairing.unreadableResponse'],

  // native-bridge
  [
    '请在系统设置中允许 Leeef 使用相机，或选择导入配置文件。',
    'backend.native.cameraPermissionRequired',
  ],
  [
    '请在 iPhone 设置中允许 Leeef 访问局域网，或导入配置文件。',
    'backend.native.localNetworkPermissionIos',
  ],
  ['无法打开相机。', 'backend.native.cannotOpenCamera'],
  ['此设备无法扫描二维码。', 'backend.native.qrScanUnsupported'],
  ['无法打开 App Store', 'backend.native.cannotOpenAppStore'],
  ['导入文件已失效，请重新选择', 'backend.native.stagedFileExpired'],
  ['无法读取导入文件', 'backend.native.cannotReadImportFile'],
  ['无法读取文件', 'backend.native.cannotReadImportFile'],
  ['无法打开文件选择器。', 'backend.native.cannotOpenFilePicker'],
  ['无法打开目录选择器。', 'backend.native.cannotOpenFolderPicker'],

  // file_associations.rs
  ['当前平台不支持设置系统默认阅读器', 'backend.fileAssoc.unsupportedPlatform'],
  ['当前平台无需跳转系统默认应用设置页', 'backend.fileAssoc.systemSettingsUnsupported'],
  ['无效的应用 Bundle Identifier', 'backend.fileAssoc.invalidBundleId'],
  [
    '未找到已安装的 Leeef Reader 应用包，请先将应用安装到「应用程序」目录后再设为默认阅读器',
    'backend.fileAssoc.appBundleNotInstalled',
  ],
  [
    '未找到已安装的 Leeef Reader 桌面入口文件（.desktop）',
    'backend.fileAssoc.desktopEntryMissing',
  ],
  ['调用 xdg-mime 设置默认阅读器失败', 'backend.fileAssoc.xdgMimeFailed'],

  // custom_fonts.rs
  ['自定义字体标识无效', 'backend.customFont.invalidId'],
  ['字体文件无效或已损坏', 'backend.customFont.invalidFile'],
  ['字体文件超过 64 MiB 限制', 'backend.customFont.fileTooLarge'],
  [
    '暂不支持 TTC 字体合集，请使用 TTF、OTF 或 WOFF2 字体文件',
    'backend.customFont.ttcUnsupported',
  ],
  ['字体文件格式无效，仅支持 TTF、OTF、WOFF2 字体', 'backend.customFont.invalidFormat'],
  ['暂不支持该字体格式，仅支持 TTF、OTF、WOFF2', 'backend.customFont.unsupportedFormat'],
  ['未找到该自定义字体', 'backend.customFont.notFound'],

  // mcp/network.rs
  [
    'MCP 监听地址无效，请输入合法的 IP 地址（如 127.0.0.1、100.x.x.x 或 0.0.0.0）',
    'backend.mcp.invalidBindHost',
  ],
  ['MCP 端口号无效，请输入 1 到 65535 之间的端口', 'backend.mcp.invalidPort'],
]

const EXACT_LOOKUP = new Map<string, MessageKey>(EXACT_MESSAGE_MAP)

const VPN_HINT_ZH = '请在 VPN 或代理应用中允许局域网连接，或暂停 VPN 后重试。'

export function isPeerUploadPendingMessage(message: string): boolean {
  if (!message) return false
  if (message.includes('仍在从其他设备上传')) return true
  const sample = t('backend.sync.bookUploadingFromPeer', { title: '__BOOK__' })
  const [prefix, suffix] = sample.split('__BOOK__')
  return Boolean(
    (prefix && prefix.length >= 4 && message.includes(prefix)) ||
      (suffix && suffix.length >= 4 && message.includes(suffix)),
  )
}

export function translateBackendMessage(
  raw: string,
  localeOverride?: SupportedLocale,
): string {
  if (!raw) return raw
  const locale = localeOverride ?? getLocale()
  const trimmed = raw.trim()

  // Strip NativeBridgeError wrapper if present
  const unwrapped = trimmed.replace(/^NativeBridgeError:\s*/i, '')

  // Handle trailing VPN hint appended by pairing_transport::network_error
  if (unwrapped.endsWith(VPN_HINT_ZH) && unwrapped !== VPN_HINT_ZH) {
    const head = unwrapped.slice(0, unwrapped.length - VPN_HINT_ZH.length).trim()
    return `${translateBackendMessage(head, locale)} ${t('backend.pairing.vpnHint', undefined, locale)}`
  }

  const exactKey = EXACT_LOOKUP.get(unwrapped)
  if (exactKey) {
    return t(exactKey, undefined, locale)
  }

  // Parameterized patterns
  let match: RegExpMatchArray | null

  match = unwrapped.match(/^已存在相同文件：([\s\S]+)$/)
  if (match) {
    return t('backend.db.duplicateFile', { existing: match[1] }, locale)
  }

  match = unwrapped.match(/^《([\s\S]+)》的书籍文件仍在从其他设备上传，完成后将自动同步到本机$/)
  if (match) {
    return t('backend.sync.bookUploadingFromPeer', { title: match[1] }, locale)
  }

  match = unwrapped.match(/^下载《([\s\S]+)》失败：([\s\S]+)$/)
  if (match) {
    return t(
      'backend.sync.downloadBookFailed',
      { title: match[1], error: translateBackendMessage(match[2], locale) },
      locale,
    )
  }

  match = unwrapped.match(/^([\s\S]+) · 封面$/)
  if (match) {
    const rawTitle = match[1] === '未命名书籍' ? t('backend.sync.untitledBook', undefined, locale) : match[1]
    return t('backend.sync.bookCoverItem', { title: rawTitle }, locale)
  }

  match = unwrapped.match(/^已完成的书籍会先同步，失败项将在下一轮重试，另有 (\d+) 个。([\s\S]*)$/)
  if (match) {
    return t(
      'backend.sync.partialSyncRetryMore',
      { count: match[1], preview: translateBackendMessage(match[2], locale) },
      locale,
    )
  }

  match = unwrapped.match(/^已完成的书籍会先同步，失败项将在下一轮重试。([\s\S]*)$/)
  if (match) {
    return t(
      'backend.sync.partialSyncRetry',
      { preview: translateBackendMessage(match[1], locale) },
      locale,
    )
  }

  match = unwrapped.match(/^([\s\S]+);\s*重试失败：([\s\S]+)$/)
  if (match) {
    return t(
      'backend.sync.retryFailed',
      {
        first: translateBackendMessage(match[1], locale),
        retry: translateBackendMessage(match[2], locale),
      },
      locale,
    )
  }

  match = unwrapped.match(/^EdgeEver 请求失败（(\d+)）：([\s\S]+)$/)
  if (match) {
    return t('backend.edgeever.requestFailed', { status: match[1], detail: match[2] }, locale)
  }

  match = unwrapped.match(/^Notion 请求失败（(\d+)）：([\s\S]+)$/)
  if (match) {
    return t('backend.notion.requestFailed', { status: match[1], detail: match[2] }, locale)
  }

  match = unwrapped.match(/^连接成功（([^）]+)），已验证目标「([^」]+)」$/)
  if (match) {
    return t('backend.notion.connectSuccessTarget', { bot: match[1], target: match[2] }, locale)
  }

  match = unwrapped.match(/^连接成功，已验证 Notion 机器人「([^」]+)」$/)
  if (match) {
    return t('backend.notion.connectSuccessBot', { bot: match[1] }, locale)
  }

  match = unwrapped.match(/^设置默认阅读器失败（LaunchServices 错误码 (-?\d+)）$/)
  if (match) {
    return t('backend.fileAssoc.launchServicesFailed', { code: match[1] }, locale)
  }

  match = unwrapped.match(/^连接成功（(OPDS 1\.2|OPDS 2\.0|WebDAV)），读取到 (\d+) 条记录$/)
  if (match) {
    return t(
      'backend.networkLibrary.connectSuccessProtocol',
      { protocol: match[1], count: match[2] },
      locale,
    )
  }

  match = unwrapped.match(/^连接成功，读取到 (\d+) 条记录$/)
  if (match) {
    return t('backend.networkLibrary.connectSuccess', { count: match[1] }, locale)
  }

  match = unwrapped.match(/^网络书库认证失败（HTTP (\d+)），请检查账号或令牌$/)
  if (match) {
    return t('backend.networkLibrary.authFailed', { status: match[1] }, locale)
  }

  match = unwrapped.match(/^加载网络书库失败（HTTP (\d+)）$/)
  if (match) {
    return t('backend.networkLibrary.browseHttpFailed', { status: match[1] }, locale)
  }

  match = unwrapped.match(/^加载 WebDAV 目录失败（HTTP (\d+)）$/)
  if (match) {
    return t('backend.networkLibrary.webdavHttpFailed', { status: match[1] }, locale)
  }

  match = unwrapped.match(/^下载电子书失败（HTTP (\d+)）$/)
  if (match) {
    return t('backend.networkLibrary.downloadHttpFailed', { status: match[1] }, locale)
  }

  const prefixPatterns: ReadonlyArray<readonly [string, MessageKey, string]> = [
    ['EdgeEver 连接失败：', 'backend.edgeever.connectFailed', 'error'],
    ['EdgeEver 响应无效：', 'backend.edgeever.invalidResponse', 'error'],
    ['Obsidian 目录不可写：', 'backend.obsidian.notWritable', 'error'],
    ['创建 Obsidian 目录失败：', 'backend.obsidian.mkdirFailed', 'error'],
    ['写入 Obsidian 笔记失败：', 'backend.obsidian.writeFailed', 'error'],
    ['读取 Obsidian 笔记失败：', 'backend.obsidian.readFailed', 'error'],
    ['读取 Obsidian 阅读统计失败：', 'backend.obsidian.readStatsFailed', 'error'],
    ['Notion 连接失败：', 'backend.notion.connectFailed', 'error'],
    ['Notion 响应无效：', 'backend.notion.invalidResponse', 'error'],
    ['连接网络书库失败：', 'backend.networkLibrary.connectFailed', 'error'],
    ['EPUB 条目不存在或过大: ', 'backend.epub.entryMissingOrTooLarge', 'name'],
    ['WebDAV 读取失败：', 'backend.sync.webdavReadFailed', 'status'],
    ['WebDAV 写入失败：', 'backend.sync.webdavWriteFailed', 'status'],
    ['WebDAV 创建目录失败：', 'backend.sync.webdavMkcolFailed', 'status'],
    ['S3 请求失败：', 'backend.sync.s3RequestFailed', 'status'],
    ['同步地址无效：', 'backend.sync.invalidEndpoint', 'error'],
    ['请填写 ', 'backend.sync.fillRequiredField', 'label'],
    ['无法启动配对服务：', 'backend.pairing.startServiceFailed', 'error'],
    ['无法启动 Google Play 更新：', 'backend.native.playUpdateStartFailed', 'error'],
    ['无法检查 Google Play 更新：', 'backend.native.playUpdateCheckFailed', 'error'],
    ['无法完成 Google Play 更新：', 'backend.native.playUpdateCompleteFailed', 'error'],
    ['无法更新系统栏样式：', 'backend.native.systemBarsFailed', 'error'],
    ['无法调节屏幕亮度：', 'backend.native.brightnessFailed', 'error'],
    ['读取导入文件失败：', 'backend.native.readImportFileFailed', 'error'],
    ['读取所选书籍失败：', 'backend.native.readPickedBookFailed', 'error'],
    ['读取目录失败：', 'backend.native.readFolderFailed', 'error'],
    ['扫描目录失败：', 'backend.native.scanFolderFailed', 'error'],
    ['无法访问导入缓存：', 'backend.native.importCacheFailed', 'error'],
    ['无法准备导出文件：', 'backend.native.prepareExportFailed', 'error'],
    ['无法保存导出文件：', 'backend.native.saveExportFailed', 'error'],
    ['无法打开外部词典：', 'backend.dictionary.openFailed', 'error'],
    ['调用 xdg-mime 设置默认阅读器失败：', 'backend.fileAssoc.xdgMimeFailedDetail', 'error'],
  ]

  for (const [prefix, key, paramName] of prefixPatterns) {
    if (unwrapped.startsWith(prefix)) {
      const rest = unwrapped.slice(prefix.length)
      return t(key, { [paramName]: rest }, locale)
    }
  }

  match = unwrapped.match(/^无法读取 ([\s\S]+?)：([\s\S]+)$/)
  if (match) {
    return t('backend.native.cannotReadNamedFile', { name: match[1], error: match[2] }, locale)
  }

  return raw
}
