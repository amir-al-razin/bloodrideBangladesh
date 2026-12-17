package bd.bloodride.app.ui

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import java.net.URLEncoder
import java.util.Locale

/**
 * One tap from the bike to turn-by-turn directions, with no API key and no bill.
 *
 * Google Maps already ships on the phones this app runs on, and it already has Dhaka in it. So the
 * app does not draw a second voice-guided map: it hands the destination to the navigation app the
 * rider already trusts. `google.navigation:` starts guidance directly; if no maps app answers, the
 * https directions link is still a real destination in a browser. Both are free.
 *
 * Nothing here knows about the network, the trip, or a code. It is a destination and two links,
 * which is why it can be tested without a device.
 */
data class NavTarget(
    /** A precise pin, when the server allows the app to know one. */
    val lat: Double? = null,
    val lng: Double? = null,
    /** An area name, used when only the neighbourhood is allowed to be known. */
    val area: String = "",
    /** What the rider is being taken to, in two or three words. */
    val label: String = ""
) {
    /** "23.7978,90.4254" when a pin exists, otherwise the area as typed. */
    fun destinationQuery(): String? {
        if (lat != null && lng != null) {
            return String.format(Locale.UK, "%.5f", lat) + "," + String.format(Locale.UK, "%.5f", lng)
        }
        return area.trim().takeIf { it.isNotEmpty() }
    }
}

/**
 * Where the bike should point next. The order is the order of the day:
 *
 *  1. before pickup, the donor - their consented pin if they shared one, otherwise the area they
 *     gave, never a doorstep;
 *  2. on the bike, the blood bank, because that is the only place the donor is going;
 *  3. on the way home, the donor's own area, because the server never sends a drop-off pin.
 *
 * Resting has no destination, so this returns null and the cockpit shows no Navigate button.
 */
fun riderNavTarget(
    status: String,
    pickedUp: Boolean,
    hospitalLat: Double?,
    hospitalLng: Double?,
    donorLat: Double?,
    donorLng: Double?,
    donorArea: String = "",
    hospitalName: String = "the blood bank"
): NavTarget? = when {
    status == "en_route" && !pickedUp ->
        if (donorLat != null && donorLng != null) NavTarget(donorLat, donorLng, "", "Pickup")
        else NavTarget(area = donorArea, label = "Pickup area")

    status == "en_route" || status == "at_hospital" ->
        if (hospitalLat != null && hospitalLng != null) {
            NavTarget(hospitalLat, hospitalLng, "", hospitalName)
        } else {
            null
        }

    status == "returning" -> NavTarget(area = donorArea, label = "Drop-off area")

    else -> null
}

/** The blood bank, for a donor who travels on their own. */
fun hospitalNavTarget(lat: Double?, lng: Double?, name: String = "the blood bank"): NavTarget? =
    if (lat != null && lng != null) NavTarget(lat, lng, "", name) else null

/**
 * A query string safe inside a `google.navigation:` or https destination, encoded by hand so this
 * file stays testable on a plain JVM (android.net.Uri is not available in a unit test).
 */
fun navEncode(raw: String): String = URLEncoder.encode(raw, "UTF-8")
    .replace("+", "%20")
    .replace("%2C", ",")

/** `google.navigation:q=<destination>&mode=l`: `mode=l` is Google's two-wheeler mode in South Asia. */
fun googleNavigationUri(target: NavTarget): String? {
    val query = target.destinationQuery() ?: return null
    return "google.navigation:q=" + navEncode(query) + "&mode=l"
}

/** The browser fallback: still free, still the same destination, still two-wheeler. */
fun googleMapsDirectionsUri(target: NavTarget): String? {
    val query = target.destinationQuery() ?: return null
    return "https://www.google.com/maps/dir/?api=1&destination=" + navEncode(query) +
        "&travelmode=two-wheeler"
}

/**
 * Compose hands out a ContextWrapper on some devices and the Activity itself on others. Unwrap to
 * the Activity, so a permission prompt or a navigation start still has a real window behind it.
 */
fun activityOf(context: Context): Activity? {
    var current: Context? = context
    while (current is android.content.ContextWrapper) {
        if (current is Activity) return current
        current = current.baseContext
    }
    return current as? Activity
}

/**
 * Start guidance. A maps app that answers the navigation scheme is used first; anything else lands
 * on the https link. A phone with neither is not an error, it is a phone with no maps app, and the
 * caller keeps working.
 */
fun openGoogleNavigation(context: Context, target: NavTarget) {
    val navigation = googleNavigationUri(target)
    val web = googleMapsDirectionsUri(target)
    val fromActivity = context is Activity
    if (navigation != null) {
        val started = runCatching {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(navigation)).apply {
                if (!fromActivity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(context.packageManager) == null) return@runCatching false
            context.startActivity(intent)
            true
        }.getOrDefault(false)
        if (started) return
    }
    if (web != null) {
        runCatching {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(web)).apply {
                if (!fromActivity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
    }
}
