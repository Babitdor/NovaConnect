package expo.modules.novalink

import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Starts and stops [LinkService], and passes its ticks to JavaScript as "tick" events. */
class NovaLinkModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NovaLink")

    Events("tick")

    OnCreate {
      LinkService.onTick = { sendEvent("tick", mapOf("at" to System.currentTimeMillis().toDouble())) }
    }

    OnDestroy {
      LinkService.onTick = null
    }

    /** Whether Android accepted the service. It refuses one started from the background. */
    Function("start") { title: String, text: String ->
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(context, LinkService::class.java)
        .putExtra("title", title)
        .putExtra("text", text)
      try {
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
        true
      } catch (error: Exception) {
        false
      }
    }

    Function("stop") {
      val context = appContext.reactContext ?: return@Function false
      context.stopService(Intent(context, LinkService::class.java))
    }
  }
}
