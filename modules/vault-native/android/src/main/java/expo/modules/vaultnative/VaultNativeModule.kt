package expo.modules.vaultnative

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Small Android-only helpers Vault needs that no Expo package offers. */
class VaultNativeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VaultNative")

    /**
     * Hides Vault's screen from the recent-apps preview while the app lock is on.
     * Android 13+: only the recents thumbnail is blanked — screenshots still work.
     * Older Android has no such option, so it falls back to FLAG_SECURE (no screenshots either).
     */
    AsyncFunction("setHiddenInRecents") { hidden: Boolean ->
      val activity = appContext.currentActivity ?: return@AsyncFunction
      activity.runOnUiThread {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          activity.setRecentsScreenshotEnabled(!hidden)
        } else if (hidden) {
          activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
          activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      }
    }

    /** Milliseconds since the phone booted — unaffected by changing the phone's clock. */
    Function("elapsedRealtime") {
      SystemClock.elapsedRealtime().toDouble()
    }

    /** "Alarms & reminders" allowed → expo-notifications schedules exact (on-time) alarms. */
    Function("canScheduleExactAlarms") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@Function true
      val context = appContext.reactContext ?: return@Function false
      val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      alarms.canScheduleExactAlarms()
    }

    /** Opens Android's "Alarms & reminders" page for Vault. */
    AsyncFunction("openExactAlarmSettings") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@AsyncFunction null
      val context = appContext.currentActivity ?: appContext.reactContext ?: return@AsyncFunction null
      val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
      if (context !is android.app.Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
  }
}
