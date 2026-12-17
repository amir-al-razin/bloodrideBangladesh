package bd.bloodride.app.data

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import androidx.compose.runtime.mutableStateOf
import org.json.JSONObject
import kotlin.concurrent.thread

/**
 * The rider's phone tells the server where it is, while a trip is open and only then: the server
 * refuses the call otherwise (BR038), so a rider is never tracked off duty. No map SDK, no
 * background service: a fix every 30 seconds from the platform LocationManager.
 *
 * A donor can start the same listener with upload = false, purely to have a fresh fix ready for the
 * one-time pickup pin they choose to share with their rider. Nothing is sent until they tap accept.
 */
object LocationReporter {

    // the family sees the dot within a second of each upload, so the upload is the only delay left.
    // 12 s while a trip is open, and nothing at all when it is not: the server refuses it anyway.
    private const val EVERY_MS = 12_000L

    // Live position for the rider's own map so the arrow rotates immediately on every GPS fix
    // instead of waiting for the next 15 s trip poll (Bug 12).
    val latest = mutableStateOf<Pair<Double, Double>?>(null)

    private var listening = false

    fun start(activity: Activity, upload: Boolean = true, onDenied: () -> Unit = {}) {
        if (listening) return
        if (Build.VERSION.SDK_INT >= 23 &&
            activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            activity.requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION), 4711)
            onDenied()
            return
        }
        val manager = activity.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return
        val listener = object : android.location.LocationListener {
            override fun onLocationChanged(location: android.location.Location) {
                latest.value = location.latitude to location.longitude
                if (!upload) return
                thread {
                    runCatching {
                        Api.json(
                            "POST", "/api/rider/me/location",
                            JSONObject().put("lat", location.latitude).put("lng", location.longitude)
                        )
                    }   // a refused position (not on a trip) is not an error worth showing
                }
            }
            override fun onProviderEnabled(provider: String) {}
            override fun onProviderDisabled(provider: String) {}
            override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
        }
        runCatching {
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, EVERY_MS, 10f, listener)
            manager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, EVERY_MS, 20f, listener)
            listening = true
        }
    }

    /** Donor-only: a fix for the optional pickup pin, with no trip tracking and no uploads. */
    fun startForDonor(activity: Activity) = start(activity, upload = false)

    /**
     * One fresh fix, now. The server geofences a pickup against the last position it stored
     * (BR046), so a rider whose phone has been idle for a minute is refused as "too far" while
     * standing next to the donor. This asks the platform for a single new fix and answers with the
     * best position known after at most eight seconds.
     */
    fun requestFreshFix(activity: Activity, onFix: (Pair<Double, Double>?) -> Unit) {
        if (Build.VERSION.SDK_INT >= 23 &&
            activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            activity.requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION), 4711)
            onFix(latest.value)
            return
        }
        val manager = activity.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        if (manager == null) {
            onFix(latest.value)
            return
        }
        val answered = java.util.concurrent.atomic.AtomicBoolean(false)
        val listener = object : android.location.LocationListener {
            override fun onLocationChanged(location: android.location.Location) {
                latest.value = location.latitude to location.longitude
                if (answered.compareAndSet(false, true)) {
                    runCatching { manager.removeUpdates(this) }
                    onFix(latest.value)
                }
            }
            override fun onProviderEnabled(provider: String) {}
            override fun onProviderDisabled(provider: String) {}
            override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
        }
        runCatching {
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 0L, 0f, listener)
            manager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 0L, 0f, listener)
        }
        thread {
            Thread.sleep(8000L)
            if (answered.compareAndSet(false, true)) {
                runCatching { manager.removeUpdates(listener) }
                onFix(latest.value)
            }
        }
    }
}
