package dev.leeef.native_bridge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import android.util.Log

class TtsPlaybackService : Service() {
    private var mediaSession: MediaSession? = null
    private var title: String = "Leeef Reader"
    private var subtitle: String = ""
    private var author: String = ""
    private var playing: Boolean = false
    private var rate: Float = 1.0f

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        val session = MediaSession(this, "LeeefReaderTts")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() {
                dispatchRemote("remotePlay")
            }

            override fun onPause() {
                dispatchRemote("remotePause")
            }

            override fun onSkipToNext() {
                dispatchRemote("remoteNext")
            }

            override fun onSkipToPrevious() {
                dispatchRemote("remotePrev")
            }

            override fun onStop() {
                dispatchRemote("remoteStop")
            }
        })
        session.isActive = true
        mediaSession = session
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_UPDATE -> {
                intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() }?.let { title = it }
                intent.getStringExtra(EXTRA_SUBTITLE)?.let { subtitle = it }
                intent.getStringExtra(EXTRA_AUTHOR)?.let { author = it }
                playing = intent.getBooleanExtra(EXTRA_PLAYING, playing)
                rate = intent.getFloatExtra(EXTRA_RATE, rate).coerceIn(0.5f, 2.0f)
                updateSessionAndNotification()
            }

            ACTION_PLAY_PAUSE -> {
                dispatchRemote(if (playing) "remotePause" else "remotePlay")
            }

            ACTION_PREV -> {
                dispatchRemote("remotePrev")
            }

            ACTION_NEXT -> {
                dispatchRemote("remoteNext")
            }

            ACTION_STOP -> {
                if (intent.getBooleanExtra(EXTRA_FROM_NOTIFICATION, false)) {
                    dispatchRemote("remoteStop")
                }
                stopServiceGracefully()
                return START_NOT_STICKY
            }

            else -> {
                updateSessionAndNotification()
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        mediaSession?.let { session ->
            runCatching {
                session.isActive = false
                session.release()
            }
        }
        mediaSession = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun stopServiceGracefully() {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        }
        stopSelf()
    }

    private fun updateSessionAndNotification() {
        val session = mediaSession ?: return
        val metadataBuilder = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
        val artistLine = when {
            subtitle.isNotBlank() -> subtitle
            author.isNotBlank() -> author
            else -> ""
        }
        if (artistLine.isNotBlank()) {
            metadataBuilder.putString(MediaMetadata.METADATA_KEY_ARTIST, artistLine)
        }
        if (author.isNotBlank() && subtitle.isNotBlank()) {
            metadataBuilder.putString(MediaMetadata.METADATA_KEY_ALBUM, author)
        }
        session.setMetadata(metadataBuilder.build())

        val actions = PlaybackState.ACTION_PLAY or
            PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS or
            PlaybackState.ACTION_STOP

        val stateCode = if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
        val speed = if (playing) rate else 0f
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(actions)
                .setState(stateCode, PlaybackState.PLAYBACK_POSITION_UNKNOWN, speed)
                .build()
        )

        val notification = buildNotification(session)
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        }.onFailure { err ->
            Log.w(TAG, "Failed to enter foreground for TTS service: ${err.message}")
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            runCatching { manager?.notify(NOTIFICATION_ID, notification) }
        }
    }

    private fun buildNotification(session: MediaSession): Notification {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = launchIntent?.let {
            PendingIntent.getActivity(
                this,
                0,
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }

        val prevIntent = servicePendingIntent(ACTION_PREV, 1)
        val playPauseIntent = servicePendingIntent(ACTION_PLAY_PAUSE, 2)
        val nextIntent = servicePendingIntent(ACTION_NEXT, 3)
        val stopIntent = servicePendingIntent(ACTION_STOP, 4, fromNotification = true)

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val subLine = when {
            subtitle.isNotBlank() -> subtitle
            author.isNotBlank() -> author
            else -> ""
        }

        val playPauseIcon = if (playing) {
            android.R.drawable.ic_media_pause
        } else {
            android.R.drawable.ic_media_play
        }
        val playPauseLabel = if (playing) "Pause" else "Play"

        builder
            .setSmallIcon(if (playing) android.R.drawable.ic_media_play else android.R.drawable.ic_media_pause)
            .setContentTitle(title)
            .setOngoing(playing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setShowWhen(false)
            .setDeleteIntent(stopIntent)
            .addAction(
                Notification.Action.Builder(
                    Icon.createWithResource(this, android.R.drawable.ic_media_previous),
                    "Previous",
                    prevIntent,
                ).build()
            )
            .addAction(
                Notification.Action.Builder(
                    Icon.createWithResource(this, playPauseIcon),
                    playPauseLabel,
                    playPauseIntent,
                ).build()
            )
            .addAction(
                Notification.Action.Builder(
                    Icon.createWithResource(this, android.R.drawable.ic_media_next),
                    "Next",
                    nextIntent,
                ).build()
            )
            .addAction(
                Notification.Action.Builder(
                    Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel),
                    "Stop",
                    stopIntent,
                ).build()
            )
            .setStyle(
                Notification.MediaStyle()
                    .setMediaSession(session.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )

        if (subLine.isNotBlank()) {
            builder.setContentText(subLine)
        }
        if (contentIntent != null) {
            builder.setContentIntent(contentIntent)
        }
        return builder.build()
    }

    private fun servicePendingIntent(
        action: String,
        requestCode: Int,
        fromNotification: Boolean = false,
    ): PendingIntent {
        val intent = Intent(this, TtsPlaybackService::class.java).apply {
            this.action = action
            if (fromNotification) putExtra(EXTRA_FROM_NOTIFICATION, true)
        }
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Read Aloud",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Playback controls for Leeef Reader read aloud"
            setSound(null, null)
            enableVibration(false)
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    companion object {
        private const val TAG = "LeeefTtsService"
        private const val CHANNEL_ID = "leeef_tts_playback"
        private const val NOTIFICATION_ID = 0x4C5453

        const val ACTION_UPDATE = "dev.leeef.native_bridge.TTS_UPDATE"
        const val ACTION_PLAY_PAUSE = "dev.leeef.native_bridge.TTS_PLAY_PAUSE"
        const val ACTION_PREV = "dev.leeef.native_bridge.TTS_PREV"
        const val ACTION_NEXT = "dev.leeef.native_bridge.TTS_NEXT"
        const val ACTION_STOP = "dev.leeef.native_bridge.TTS_STOP"

        const val EXTRA_TITLE = "title"
        const val EXTRA_SUBTITLE = "subtitle"
        const val EXTRA_AUTHOR = "author"
        const val EXTRA_PLAYING = "playing"
        const val EXTRA_RATE = "rate"
        const val EXTRA_FROM_NOTIFICATION = "fromNotification"

        @Volatile
        private var remoteHandler: ((String) -> Unit)? = null

        fun setRemoteHandler(handler: ((String) -> Unit)?) {
            remoteHandler = handler
        }

        private fun dispatchRemote(eventType: String) {
            remoteHandler?.invoke(eventType)
        }

        fun update(
            context: Context,
            title: String?,
            subtitle: String?,
            author: String?,
            playing: Boolean,
            rate: Float,
        ) {
            val intent = Intent(context, TtsPlaybackService::class.java).apply {
                action = ACTION_UPDATE
                putExtra(EXTRA_TITLE, title ?: "Leeef Reader")
                putExtra(EXTRA_SUBTITLE, subtitle ?: "")
                putExtra(EXTRA_AUTHOR, author ?: "")
                putExtra(EXTRA_PLAYING, playing)
                putExtra(EXTRA_RATE, rate)
            }
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            }.onFailure { err ->
                Log.w(TAG, "Failed to start/update TTS service: ${err.message}")
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context, TtsPlaybackService::class.java).apply {
                action = ACTION_STOP
                putExtra(EXTRA_FROM_NOTIFICATION, false)
            }
            runCatching {
                context.stopService(intent)
            }
        }
    }
}
