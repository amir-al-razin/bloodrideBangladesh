package bd.bloodride.app.data

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import bd.bloodride.app.BuildConfig
import bd.bloodride.app.MainActivity
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlin.concurrent.thread

/**
 * Bug 3: real closed-app push, without breaking a build that has no Firebase keys.
 *
 * Firebase is only initialised when app/google-services.json was present at build time (the
 * google-services Gradle plugin is applied conditionally, see app/build.gradle.kts). With no config
 * `FirebaseApp.getApps` is empty, `register` is a no-op, and the foreground poll in the two apps
 * keeps working exactly as before. Drop the file in, rebuild, and the token is registered on the
 * next sign-in: nothing else changes.
 */
object PushTokenManager {

    private const val PREFS = "bloodride"
    private const val KEY_TOKEN = "fcm_token"

    fun firebaseConfigured(context: Context): Boolean =
        runCatching { FirebaseApp.getApps(context).isNotEmpty() }.getOrDefault(false)

    /** After sign-in: obtain the FCM token, then hand it to the API for this flavour. */
    fun register(context: Context) {
        if (!firebaseConfigured(context)) return
        val app = context.applicationContext
        thread {
            runCatching {
                FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                    val token = if (task.isSuccessful) task.result else null
                    // The listener runs on the main thread; the API call inside save() may not.
                    if (!token.isNullOrBlank()) thread { save(app, token) }
                }
            }
        }
    }

    /** Firebase rotated the token (app reinstall, restore). Re-register the new one. */
    fun onNewToken(context: Context, token: String) {
        if (token.isBlank()) return
        val app = context.applicationContext
        thread { save(app, token) }
    }

    private fun save(context: Context, token: String) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val previous = prefs.getString(KEY_TOKEN, null)
        prefs.edit().putString(KEY_TOKEN, token).apply()
        // A rotated token replaces the old registration rather than piling up on the account.
        if (!previous.isNullOrBlank() && previous != token) {
            runCatching { Api.unregisterPushToken(previous) }
        }
        runCatching { Api.registerPushToken(token, BuildConfig.APP_FLAVOR) }
    }

    /**
     * On sign-out: remove this phone from the account before the session cookie goes away, so a
     * shared phone does not keep ringing for the nurse who signed out. Blocking on purpose, and the
     * caller runs it on a worker thread: the DELETE must happen while the session is still valid.
     */
    fun clear(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val token = prefs.getString(KEY_TOKEN, null)
        prefs.edit().remove(KEY_TOKEN).apply()
        if (!token.isNullOrBlank()) {
            runCatching { Api.unregisterPushToken(token) }
        }
    }
}

/**
 * Receives pushes while the app is closed. A message with a `notification` block is drawn by the
 * system and never reaches this class; a data-only message lands here and is drawn by us, so both
 * paths end up on the same channel and open the same screen.
 */
class BloodRideMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        PushTokenManager.onNewToken(this, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val title = message.notification?.title ?: message.data["title"] ?: "BloodRide"
        val body = message.notification?.body ?: message.data["body"] ?: message.data["message"] ?: return
        show(title, body, message.data)
    }

    private fun show(title: String, body: String, data: Map<String, String>) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED) {
            return
        }
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, "BloodRide alerts", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "A hospital request, a trip, or a code that needs you"
                }
            )
        }
        val open = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            data["request_id"]?.let { putExtra("br_request_id", it) }
            data["mission_id"]?.let { putExtra("br_mission_id", it) }
            // The web push carries a full /alert/ or /trip/ url too. Keep it as a fallback so a
            // payload that only has a link still opens the right screen.
            data["url"]?.let { putExtra("br_url", it) }
        }
        // One PendingIntent per request/mission: two alerts waiting on the phone must not overwrite
        // each other's extras, or the older notification opens the newer screen.
        val slot = (data["request_id"] ?: data["mission_id"] ?: data["url"] ?: title).hashCode()
        val pending = PendingIntent.getActivity(
            this, slot, open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(bd.bloodride.app.R.drawable.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        runCatching { manager.notify(slot, notification) }
    }

    private companion object {
        const val CHANNEL = "bloodride_alerts"
    }
}
