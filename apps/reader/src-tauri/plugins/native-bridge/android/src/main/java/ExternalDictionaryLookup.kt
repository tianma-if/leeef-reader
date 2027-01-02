package dev.leeef.native_bridge

import java.net.URLEncoder

internal enum class DictionaryLookupMode {
    AUTO,
    COLORDICT,
    PROCESS_TEXT,
    URL,
}

internal enum class DictionaryStrategy(val id: String) {
    COLORDICT("colordict"),
    PROCESS_TEXT("process_text"),
    URL("url"),
}

internal object ExternalDictionaryLookup {
    const val COLORDICT_ACTION = "colordict.intent.action.SEARCH"
    const val COLORDICT_EXTRA_QUERY = "EXTRA_QUERY"

    private val BLOCKED_SCHEMES = setOf(
        "javascript",
        "data",
        "vbscript",
        "file",
        "content",
        "about",
        "blob",
        "intent",
        "android-app",
    )

    fun normalizeWord(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) return null
        return trimmed.split(Regex("\\s+")).joinToString(" ")
    }

    fun parseMode(raw: String?): DictionaryLookupMode {
        return when (raw?.trim()?.lowercase()) {
            "colordict" -> DictionaryLookupMode.COLORDICT
            "process_text" -> DictionaryLookupMode.PROCESS_TEXT
            "url" -> DictionaryLookupMode.URL
            else -> DictionaryLookupMode.AUTO
        }
    }

    fun resolveStrategies(mode: DictionaryLookupMode, hasUrlTemplate: Boolean): List<DictionaryStrategy> {
        return when (mode) {
            DictionaryLookupMode.AUTO -> buildList {
                add(DictionaryStrategy.COLORDICT)
                add(DictionaryStrategy.PROCESS_TEXT)
                if (hasUrlTemplate) add(DictionaryStrategy.URL)
            }
            DictionaryLookupMode.COLORDICT -> listOf(DictionaryStrategy.COLORDICT)
            DictionaryLookupMode.PROCESS_TEXT -> listOf(DictionaryStrategy.PROCESS_TEXT)
            DictionaryLookupMode.URL -> listOf(DictionaryStrategy.URL)
        }
    }

    fun buildUrl(word: String, template: String?): Result<String> {
        val normalized = normalizeWord(word)
            ?: return Result.failure(IllegalArgumentException("请选择要查询的词语"))
        val cleanTemplate = template?.trim().orEmpty()
        if (cleanTemplate.isEmpty()) {
            return Result.failure(
                IllegalArgumentException("请先在阅读设置中填写词典 URL 模板（需包含 {word} 占位符）")
            )
        }
        if (!cleanTemplate.contains("{word}")) {
            return Result.failure(IllegalArgumentException("词典 URL 模板需包含 {word} 占位符"))
        }
        val encoded = URLEncoder.encode(normalized, "UTF-8").replace("+", "%20")
        val resolved = cleanTemplate.replace("{word}", encoded)
        if (resolved.any { it.isISOControl() }) {
            return Result.failure(IllegalArgumentException("词典 URL 包含无效控制字符"))
        }
        val colonIndex = resolved.indexOf(':')
        if (colonIndex <= 0) {
            return Result.failure(IllegalArgumentException("词典 URL 缺少协议头"))
        }
        val scheme = resolved.substring(0, colonIndex)
        val validScheme = scheme[0].isLetter() && scheme.drop(1).all {
            it.isLetterOrDigit() || it == '+' || it == '.' || it == '-'
        }
        if (!validScheme) {
            return Result.failure(IllegalArgumentException("词典 URL 协议格式无效"))
        }
        val schemeLower = scheme.lowercase()
        if (schemeLower in BLOCKED_SCHEMES) {
            return Result.failure(IllegalArgumentException("不支持的词典 URL 协议"))
        }
        val rest = resolved.substring(colonIndex + 1)
        if (rest.trim().isEmpty()) {
            return Result.failure(IllegalArgumentException("词典 URL 目标地址为空"))
        }
        if (schemeLower == "http" || schemeLower == "https") {
            val authority = rest.removePrefix("//")
            val host = authority.split('/', '?', '#').firstOrNull().orEmpty().trim()
            if (!rest.startsWith("//") || host.isEmpty()) {
                return Result.failure(IllegalArgumentException("词典 HTTP(S) 地址缺少主机名"))
            }
        }
        return Result.success(resolved)
    }
}
