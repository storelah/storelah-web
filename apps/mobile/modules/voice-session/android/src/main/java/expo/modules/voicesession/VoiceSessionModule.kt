package expo.modules.voicesession

import android.content.Context
import android.content.Intent
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Starts and stops VoiceSessionService, the microphone foreground service a LiveKit voice session runs under, so the
 * conversation keeps going while the app is in the background. Voice sessions only: dock captures stop when the app
 * leaves the foreground and never start it.
 */
class VoiceSessionModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("StorelahVoiceSession")

    // A plain start, not startForegroundService: a session starts from a tap with the app on screen, where a started
    // service may promote itself (VoiceSessionService.onStartCommand) and simply stop if the system refuses. After
    // startForegroundService the system requires startForeground within seconds and crashes the app when it never
    // comes (ForegroundServiceDidNotStartInTimeException). From the background startService throws instead, which
    // reaches JS (session-service.ts) and the session runs without the service.
    Function("start") { title: String, text: String ->
      val intent = Intent(context, VoiceSessionService::class.java)
        .setAction(VoiceSessionService.ACTION_START)
        .putExtra(VoiceSessionService.EXTRA_TITLE, title)
        .putExtra(VoiceSessionService.EXTRA_TEXT, text)
      context.startService(intent)
    }

    Function("stop") {
      context.stopService(Intent(context, VoiceSessionService::class.java))
    }
  }
}
