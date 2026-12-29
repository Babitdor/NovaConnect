package expo.modules.novalink

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/**
 * Keeps NovaConnect running while it is in the background, so its relay
 * WebSocket stays open and the chat is current when the person comes back.
 *
 * A foreground service is what Android asks for here: without one, a
 * background app is frozen within seconds and its connection dies quietly.
 * React Native also stops the app's JavaScript timers in the background, so
 * this service ticks every [TICK_MS] in their place; each tick reaches the
 * relay code as an event, and it sends its keep-alive ping or reconnects.
 */
class LinkService : Service() {
  companion object {
    /** Set by [NovaLinkModule] while the JavaScript side is listening. */
    @Volatile
    var onTick: (() -> Unit)? = null

    private const val CHANNEL = "novaconnect-link"
    private const val NOTIFICATION_ID = 4711
    /** The relay's keep-alive interval (PING_MS in src/lib/relay.ts). */
    private const val TICK_MS = 25_000L
  }

  private val handler = Handler(Looper.getMainLooper())
  private val tick = object : Runnable {
    override fun run() {
      onTick?.invoke()
      handler.postDelayed(this, TICK_MS)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = notification(
      intent?.getStringExtra("title") ?: "NovaConnect",
      intent?.getStringExtra("text") ?: "Connected to your computers",
    )
    try {
      if (Build.VERSION.SDK_INT >= 34) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (error: Exception) {
      // Android refused (started from the background, or the type is not allowed):
      // the app works as before, reconnecting when it comes back.
      stopSelf()
      return START_NOT_STICKY
    }
    handler.removeCallbacks(tick)
    handler.postDelayed(tick, TICK_MS)
    // Not sticky: after Android kills the app, the app starts the link again when it opens.
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacks(tick)
    super.onDestroy()
  }

  private fun notification(title: String, text: String): Notification {
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(CHANNEL, "Connection", NotificationManager.IMPORTANCE_MIN).apply {
        description = "Shown while NovaConnect stays connected to your computers in the background."
        setShowBadge(false)
      }
      getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    // expo-notifications' monochrome icon, or the app icon on a build without it.
    val icon = resources.getIdentifier("notification_icon", "drawable", packageName).takeIf { it != 0 }
      ?: applicationInfo.icon
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    return builder
      .setContentTitle(title)
      .setContentText(text)
      .setSmallIcon(icon)
      .setOngoing(true)
      .setShowWhen(false)
      .setCategory(Notification.CATEGORY_SERVICE)
      .setContentIntent(open)
      .build()
  }
}
