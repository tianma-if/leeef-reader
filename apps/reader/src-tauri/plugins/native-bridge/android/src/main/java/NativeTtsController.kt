package dev.leeef.native_bridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Log
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import java.util.Locale

data class TtsSpeakParams(
    val utteranceId: String,
    val text: String,
    val lang: String?,
    val voiceId: String?,
    val rate: Double,
    val queue: Boolean,
    val title: String?,
    val subtitle: String?,
    val author: String?,
)

data class TtsMetadataParams(
    val title: String?,
    val subtitle: String?,
    val author: String?,
    val playing: Boolean?,
    val rate: Double?,
)

class NativeTtsController(
    context: Context,
    private val emitEvent: (JSObject) -> Unit,
) {
    private val appContext = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    private var tts: TextToSpeech? = null
    private var initialized = false
    private var initializing = false
    private val readyWaiters = mutableListOf<(Boolean) -> Unit>()

    private val pendingQueue = ArrayDeque<TtsSpeakParams>()
    private var activeItem: TtsSpeakParams? = null
    private var isPaused = false
    private var isActiveSession = false
    private var suppressStopCallback = false
    private var pausedByTransientFocusLoss = false

    private var currentTitle: String? = null
    private var currentSubtitle: String? = null
    private var currentAuthor: String? = null
    private var currentRate: Float = 1.0f

    private var audioFocusRequest: AudioFocusRequest? = null
    private var hasAudioFocus = false
    private var noisyReceiverRegistered = false

    private val audioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                mainHandler.post {
                    if (isActiveSession && !isPaused) {
                        pauseInternal()
                        emitRemote("remotePause")
                    }
                }
            }
        }
    }

    private val focusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        mainHandler.post {
            when (focusChange) {
                AudioManager.AUDIOFOCUS_LOSS -> {
                    pausedByTransientFocusLoss = false
                    if (isActiveSession && !isPaused) {
                        pauseInternal()
                        emitRemote("remotePause")
                    }
                }

                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                    if (isActiveSession && !isPaused) {
                        pausedByTransientFocusLoss = true
                        pauseInternal()
                        emitRemote("remotePause")
                    }
                }

                AudioManager.AUDIOFOCUS_GAIN -> {
                    if (pausedByTransientFocusLoss && isActiveSession && isPaused) {
                        pausedByTransientFocusLoss = false
                        emitRemote("remotePlay")
                    }
                }
            }
        }
    }

    init {
        TtsPlaybackService.setRemoteHandler { eventType ->
            mainHandler.post {
                emitRemote(eventType)
            }
        }
    }

    fun listVoices(callback: (Boolean, JSArray) -> Unit) {
        ensureReady { ok ->
            if (!ok) {
                callback(false, JSArray())
                return@ensureReady
            }
            val engine = tts
            val array = JSArray()
            val voices = runCatching { engine?.voices }.getOrNull().orEmpty()
            val sorted = voices.sortedWith(
                compareBy<Voice> { it.isNetworkConnectionRequired }
                    .thenBy { it.locale?.toLanguageTag() ?: "" }
                    .thenBy { it.name ?: "" }
            )
            for (voice in sorted) {
                val id = voice.name ?: continue
                val locale = voice.locale ?: continue
                val tag = locale.toLanguageTag()
                val label = formatVoiceName(voice, locale)
                val obj = JSObject().apply {
                    put("id", id)
                    put("name", label)
                    put("lang", tag)
                    put("local", !voice.isNetworkConnectionRequired)
                    if (voice.quality >= Voice.QUALITY_HIGH) {
                        put("quality", "enhanced")
                    }
                }
                array.put(obj)
            }
            callback(true, array)
        }
    }

    fun speak(params: TtsSpeakParams, onResult: (Result<Unit>) -> Unit) {
        ensureReady { ok ->
            if (!ok) {
                onResult(Result.failure(IllegalStateException("Android TextToSpeech engine unavailable")))
                return@ensureReady
            }
            val trimmed = params.text.trim()
            if (trimmed.isEmpty()) {
                emitEvent(JSObject().apply {
                    put("type", "finish")
                    put("utteranceId", params.utteranceId)
                })
                onResult(Result.success(Unit))
                return@ensureReady
            }

            if (!params.title.isNullOrBlank()) currentTitle = params.title
            if (params.subtitle != null) currentSubtitle = params.subtitle
            if (params.author != null) currentAuthor = params.author
            currentRate = params.rate.toFloat().coerceIn(0.5f, 2.0f)

            requestAudioFocus()
            registerNoisyReceiver()
            isActiveSession = true
            isPaused = false
            pausedByTransientFocusLoss = false

            val normalized = params.copy(text = trimmed, rate = currentRate.toDouble())
            if (!normalized.queue) {
                suppressStopCallback = true
                runCatching { tts?.stop() }
                suppressStopCallback = false
                pendingQueue.clear()
                activeItem = normalized
                TtsPlaybackService.update(
                    appContext,
                    currentTitle,
                    currentSubtitle,
                    currentAuthor,
                    playing = true,
                    rate = currentRate,
                )
                val result = enqueueToEngine(normalized, TextToSpeech.QUEUE_FLUSH)
                onResult(result)
            } else {
                pendingQueue.addLast(normalized)
                val result = enqueueToEngine(normalized, TextToSpeech.QUEUE_ADD)
                onResult(result)
            }
        }
    }

    fun pause() {
        mainHandler.post {
            pauseInternal()
            val payload = JSObject().apply {
                put("type", "pause")
                activeItem?.utteranceId?.let { put("utteranceId", it) }
            }
            emitEvent(payload)
        }
    }

    fun resume() {
        mainHandler.post {
            if (!isActiveSession) return@post
            isPaused = false
            pausedByTransientFocusLoss = false
            requestAudioFocus()
            registerNoisyReceiver()
            TtsPlaybackService.update(
                appContext,
                currentTitle,
                currentSubtitle,
                currentAuthor,
                playing = true,
                rate = currentRate,
            )
            val replayList = mutableListOf<TtsSpeakParams>()
            activeItem?.let { replayList.add(it) }
            replayList.addAll(pendingQueue)

            val payload = JSObject().apply {
                put("type", "resume")
                activeItem?.utteranceId?.let { put("utteranceId", it) }
            }
            emitEvent(payload)

            if (replayList.isNotEmpty()) {
                ensureReady { ok ->
                    if (!ok) return@ensureReady
                    replayList.forEachIndexed { index, item ->
                        val mode = if (index == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
                        enqueueToEngine(item, mode)
                    }
                }
            }
        }
    }

    fun stop() {
        mainHandler.post {
            isActiveSession = false
            isPaused = false
            pausedByTransientFocusLoss = false
            activeItem = null
            pendingQueue.clear()
            suppressStopCallback = true
            runCatching { tts?.stop() }
            suppressStopCallback = false
            abandonAudioFocus()
            unregisterNoisyReceiver()
            TtsPlaybackService.stop(appContext)
        }
    }

    fun updateMetadata(params: TtsMetadataParams) {
        mainHandler.post {
            if (!params.title.isNullOrBlank()) currentTitle = params.title
            if (params.subtitle != null) currentSubtitle = params.subtitle
            if (params.author != null) currentAuthor = params.author
            params.rate?.takeIf { it.isFinite() }?.let {
                currentRate = it.toFloat().coerceIn(0.5f, 2.0f)
            }
            if (isActiveSession) {
                val playing = params.playing ?: !isPaused
                TtsPlaybackService.update(
                    appContext,
                    currentTitle,
                    currentSubtitle,
                    currentAuthor,
                    playing = playing,
                    rate = currentRate,
                )
            }
        }
    }

    private fun pauseInternal() {
        if (!isActiveSession) return
        isPaused = true
        suppressStopCallback = true
        runCatching { tts?.stop() }
        suppressStopCallback = false
        TtsPlaybackService.update(
            appContext,
            currentTitle,
            currentSubtitle,
            currentAuthor,
            playing = false,
            rate = currentRate,
        )
    }

    private fun ensureReady(callback: (Boolean) -> Unit) {
        mainHandler.post {
            if (initialized && tts != null) {
                callback(true)
                return@post
            }
            readyWaiters.add(callback)
            if (initializing) return@post
            initializing = true

            var created: TextToSpeech? = null
            created = TextToSpeech(appContext) { status ->
                mainHandler.post {
                    initializing = false
                    if (status == TextToSpeech.SUCCESS) {
                        val engine = created
                        tts = engine
                        initialized = engine != null
                        engine?.setAudioAttributes(audioAttributes)
                        engine?.setOnUtteranceProgressListener(progressListener)
                    } else {
                        Log.w(TAG, "Android TextToSpeech init failed with status=$status")
                        initialized = false
                        runCatching { created?.shutdown() }
                        tts = null
                    }
                    val waiters = readyWaiters.toList()
                    readyWaiters.clear()
                    for (waiter in waiters) {
                        waiter(initialized)
                    }
                }
            }
        }
    }

    private fun enqueueToEngine(params: TtsSpeakParams, queueMode: Int): Result<Unit> {
        val engine = tts ?: return Result.failure(IllegalStateException("TTS not initialized"))
        engine.setSpeechRate(params.rate.toFloat().coerceIn(0.5f, 2.0f))
        applyVoiceOrLang(engine, params.voiceId, params.lang)
        val bundle = Bundle().apply {
            putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, params.utteranceId)
        }
        val status = engine.speak(params.text, queueMode, bundle, params.utteranceId)
        return if (status == TextToSpeech.SUCCESS) {
            Result.success(Unit)
        } else {
            Result.failure(IllegalStateException("TextToSpeech.speak failed ($status)"))
        }
    }

    private fun applyVoiceOrLang(engine: TextToSpeech, voiceId: String?, lang: String?) {
        if (!voiceId.isNullOrBlank()) {
            val matched = runCatching { engine.voices }
                .getOrNull()
                ?.firstOrNull { it.name == voiceId }
            if (matched != null) {
                runCatching { engine.voice = matched }
                return
            }
        }
        if (!lang.isNullOrBlank()) {
            val locale = Locale.forLanguageTag(lang)
            runCatching { engine.language = locale }
        }
    }

    private val progressListener = object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) {
            val id = utteranceId ?: return
            mainHandler.post {
                if (activeItem?.utteranceId != id) {
                    val idx = pendingQueue.indexOfFirst { it.utteranceId == id }
                    if (idx >= 0) {
                        repeat(idx) { pendingQueue.removeFirstOrNull() }
                        activeItem = pendingQueue.removeFirstOrNull()
                    }
                }
                emitEvent(JSObject().apply {
                    put("type", "start")
                    put("utteranceId", id)
                })
            }
        }

        override fun onDone(utteranceId: String?) {
            val id = utteranceId ?: return
            mainHandler.post {
                if (activeItem?.utteranceId == id) {
                    activeItem = null
                }
                emitEvent(JSObject().apply {
                    put("type", "finish")
                    put("utteranceId", id)
                })
            }
        }

        override fun onStop(utteranceId: String?, interrupted: Boolean) {
            val id = utteranceId ?: return
            mainHandler.post {
                if (suppressStopCallback || isPaused) return@post
                if (activeItem?.utteranceId == id) {
                    activeItem = null
                }
                emitEvent(JSObject().apply {
                    put("type", "cancel")
                    put("utteranceId", id)
                })
            }
        }

        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) {
            handleError(utteranceId, "TTS playback error")
        }

        override fun onError(utteranceId: String?, errorCode: Int) {
            handleError(utteranceId, "TTS playback error ($errorCode)")
        }

        private fun handleError(utteranceId: String?, message: String) {
            mainHandler.post {
                if (utteranceId != null && activeItem?.utteranceId == utteranceId) {
                    activeItem = null
                }
                emitEvent(JSObject().apply {
                    put("type", "error")
                    if (utteranceId != null) put("utteranceId", utteranceId)
                    put("message", message)
                })
            }
        }
    }

    private fun emitRemote(eventType: String) {
        emitEvent(JSObject().apply {
            put("type", eventType)
        })
    }

    private fun requestAudioFocus() {
        if (hasAudioFocus) return
        val manager = audioManager ?: return
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(audioAttributes)
                .setOnAudioFocusChangeListener(focusChangeListener)
                .setWillPauseWhenDucked(true)
                .build()
            audioFocusRequest = request
            manager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        } else {
            @Suppress("DEPRECATION")
            manager.requestAudioFocus(
                focusChangeListener,
                AudioManager.STREAM_MUSIC,
                AudioManager.AUDIOFOCUS_GAIN,
            ) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        }
        hasAudioFocus = granted
    }

    private fun abandonAudioFocus() {
        if (!hasAudioFocus) return
        hasAudioFocus = false
        val manager = audioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            audioFocusRequest?.let { manager.abandonAudioFocusRequest(it) }
            audioFocusRequest = null
        } else {
            @Suppress("DEPRECATION")
            manager.abandonAudioFocus(focusChangeListener)
        }
    }

    private fun registerNoisyReceiver() {
        if (noisyReceiverRegistered) return
        noisyReceiverRegistered = true
        val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                appContext.registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                appContext.registerReceiver(noisyReceiver, filter)
            }
        }
    }

    private fun unregisterNoisyReceiver() {
        if (!noisyReceiverRegistered) return
        noisyReceiverRegistered = false
        runCatching { appContext.unregisterReceiver(noisyReceiver) }
    }

    private fun formatVoiceName(voice: Voice, locale: Locale): String {
        val displayLang = locale.getDisplayName(Locale.getDefault()).ifBlank { locale.toLanguageTag() }
        val suffix = voice.name
            ?.substringAfterLast('-')
            ?.takeIf { it.isNotBlank() && !it.equals("local", ignoreCase = true) && !it.equals("network", ignoreCase = true) }
        return if (suffix != null && suffix.length <= 12) {
            "$displayLang ($suffix)"
        } else {
            displayLang
        }
    }

    companion object {
        private const val TAG = "LeeefNativeTts"
    }
}
