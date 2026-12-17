package bd.bloodride.app.data

import android.os.Build
import bd.bloodride.app.BuildConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.net.CookieManager
import java.net.CookiePolicy
import java.net.HttpURLConnection
import java.net.URL

/**
 * The whole API client, with no third-party library. One cookie jar holds the session the server set,
 * and every call goes to the same FastAPI the website uses. Nothing here knows about screens.
 *
 * The base URL comes from BuildConfig.API_BASE: a debug build points at the emulator's view of the
 * laptop (10.0.2.2), a release build points at an https host. See app/build.gradle.kts.
 *
 * Every response is parsed as JSONObject/JSONArray rather than through generated DTOs, so a field the
 * server adds later is simply ignored and a field it stops sending reads as empty. That is this
 * client's equivalent of `ignoreUnknownKeys = true`, and it is why an older APK keeps working against
 * a newer API.
 */
object Api {

    val base: String = BuildConfig.API_BASE

    /** The same base, read under the name the screens use when they build a browser link. */
    val baseUrl: String get() = base

    private val cookies = CookieManager(null, CookiePolicy.ACCEPT_ALL).also {
        java.net.CookieHandler.setDefault(it)
    }

    /**
     * A refused call, in the shape the API documents: {"detail": {"error": ..., "message": ...}}.
     * `code` is the named error (BR039 arrives as "code_locked", BR046 as "rider_too_far"), and
     * `attempts` is present on a wrong verification code.
     */
    class Failure(
        val status: Int,
        val code: String,
        message: String,
        val attempts: Int? = null
    ) : Exception(message)

    private fun open(method: String, path: String, body: String?): HttpURLConnection {
        val conn = URL(base + path).openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 8000
        conn.readTimeout = 15000
        conn.setRequestProperty("Accept", "application/json")
        if (body != null) {
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(body.toByteArray()) }
        }
        return conn
    }

    private fun error(status: Int, text: String): Failure {
        val detail = runCatching { JSONObject(text).opt("detail") }.getOrNull()
        if (detail is JSONObject) {
            return Failure(
                status,
                detail.optString("error", "error"),
                detail.optString("message", "Something went wrong"),
                if (detail.has("attempts") && !detail.isNull("attempts")) detail.optInt("attempts") else null
            )
        }
        val fallback = when (status) {
            401 -> "Please sign in"
            403 -> "This account cannot do that"
            404 -> "That page is not on this server yet"
            429 -> "Too many requests. Wait a minute."
            else -> "Cannot reach BloodRide ($status)"
        }
        return Failure(status, "error", fallback)
    }

    private fun raw(method: String, path: String, body: JSONObject? = null): String {
        val conn = open(method, path, body?.toString())
        val status = conn.responseCode
        val stream = if (status in 200..299) conn.inputStream else conn.errorStream
        val text = stream?.bufferedReader()?.use(BufferedReader::readText).orEmpty()
        conn.disconnect()
        if (status !in 200..299) throw error(status, text)
        return text
    }

    fun json(method: String, path: String, body: JSONObject? = null): JSONObject {
        val text = raw(method, path, body)
        return if (text.isBlank()) JSONObject() else JSONObject(text)
    }

    fun array(path: String): JSONArray {
        val text = raw("GET", path)
        return if (text.isBlank()) JSONArray() else JSONArray(text)
    }

    // ---- session ------------------------------------------------------------------------------
    /** A sign-in attempt: true when the server set a session cookie. */
    fun signIn(phone: String, password: String): Boolean {
        cookies.cookieStore.removeAll()
        val body = JSONObject().put("phone", phone).put("password", password)
        json("POST", "/api/auth/login", body)
        return true
    }

    /**
     * A new donor account, on the same rules the website uses: the number is unique, the blood
     * group is a real one, and the health questionnaire follows at the next step. Returns true
     * once the server has set a session for the new account.
     */
    fun signUp(
        fullName: String,
        phone: String,
        password: String,
        bloodGroup: String,
        lat: Double,
        lng: Double,
        inviteCode: String? = null
    ): Boolean {
        cookies.cookieStore.removeAll()
        val body = JSONObject()
            .put("full_name", fullName.trim())
            .put("phone", phone)
            .put("password", password)
            .put("blood_group", bloodGroup)
            .put("lat", lat)
            .put("lng", lng)
            .put("health_yes", JSONArray())
        if (!inviteCode.isNullOrBlank()) body.put("invite_code", inviteCode.trim().uppercase())
        json("POST", "/api/auth/signup", body)
        return true
    }

    fun signOut() {
        runCatching { json("POST", "/api/auth/logout", JSONObject()) }
        cookies.cookieStore.removeAll()
    }

    /** The signed-in account, or null when the session is gone. */
    fun me(): JSONObject? = try {
        json("GET", "/api/auth/me")
    } catch (f: Failure) {
        if (f.status == 401) null else throw f
    }

    /**
     * Phone verification. The server owns the SMS; the app only asks and confirms. If a deployment
     * has not switched this on yet, the app shows the server's answer instead of pretending.
     */
    fun requestOtp(phone: String, purpose: String = "verify_phone") = json(
        "POST", "/api/auth/otp/request",
        JSONObject().put("phone", phone).put("purpose", purpose)
    )

    fun verifyOtp(phone: String, code: String, purpose: String = "verify_phone") = json(
        "POST", "/api/auth/otp/verify",
        JSONObject().put("phone", phone).put("code", code).put("purpose", purpose)
    )

    fun changePassword(currentPassword: String, newPassword: String) = json(
        "POST", "/api/auth/change-password",
        JSONObject().put("current_password", currentPassword).put("new_password", newPassword)
    )

    // ---- device push registration -------------------------------------------------------------
    /** Called after sign-in once Firebase has a token, and again whenever the token rotates. */
    fun registerPushToken(token: String, appFlavor: String) = json(
        "POST", "/api/devices/push-token",
        JSONObject().put("platform", "android").put("token", token).put("app_flavor", appFlavor)
    )

    /** Called on sign-out so this phone stops receiving alerts for the account that left. */
    fun unregisterPushToken(token: String) = json(
        "DELETE",
        "/api/devices/push-token?token=" + java.net.URLEncoder.encode(token, "UTF-8")
    )

    // ---- donor side ---------------------------------------------------------------------------
    fun donorProfile() = json("GET", "/api/me/profile")
    fun myAlerts() = array("/api/me/alerts")
    fun alert(requestId: Int) = json("GET", "/api/alerts/$requestId")
    fun markSeen(requestId: Int) = runCatching { json("POST", "/api/alerts/$requestId/seen", JSONObject()) }
    fun decline(requestId: Int) = json("POST", "/api/alerts/$requestId/decline", JSONObject())

    /**
     * I can donate. `needsRide` is the travel-mode choice the donor makes on the alert: an escorted
     * two-way bike ride, or their own way to the blood bank. `pickupConsent` shares a doorstep pin
     * with the assigned rider for this trip only, and it is hidden again once pickup is confirmed.
     */
    fun accept(
        requestId: Int,
        needsRide: Boolean,
        pickupConsent: Boolean = false,
        lat: Double? = null,
        lng: Double? = null
    ): JSONObject {
        val body = JSONObject().put("needs_ride", needsRide)
        if (pickupConsent && lat != null && lng != null) {
            body.put("pickup_consent", true).put("lat", lat).put("lng", lng)
        }
        return json("POST", "/api/alerts/$requestId/accept", body)
    }

    fun canIDonate(requestId: Int) = json("GET", "/api/alerts/$requestId/health")
    fun healthQuestions() = array("/api/health/questions")
    fun answerHealth(yes: List<String>) =
        json("POST", "/api/me/health", JSONObject().put("yes", JSONArray(yes)))

    fun messages(requestId: Int) = array("/api/alerts/$requestId/messages")
    fun sendMessage(requestId: Int, text: String) =
        json("POST", "/api/alerts/$requestId/messages", JSONObject().put("body", text))

    fun setAvailability(available: Boolean) =
        json("POST", "/api/me/settings", JSONObject().put("is_available", available))

    fun communities() = array("/api/communities")
    fun setCommunity(communityId: Int?) = json(
        "POST", "/api/me/settings",
        if (communityId != null) JSONObject().put("community_id", communityId)
        else JSONObject().put("clear_community", true)
    )

    /** A JOIN-... proof code from a circle leader. The server decides whether it is still usable. */
    fun joinWithInvite(inviteCode: String) =
        json("POST", "/api/me/settings", JSONObject().put("invite_code", inviteCode.trim().uppercase()))

    fun setLimits(quietHours: String, maxKm: Double, perWeek: Int, sex: String? = null) = json(
        "POST", "/api/me/settings",
        JSONObject().put("quiet_hours", quietHours).put("max_km", maxKm).put("alerts_per_week", perWeek)
            .apply { if (sex == "male" || sex == "female") put("sex", sex) }
    )

    fun callMe(requestId: Int) = json("POST", "/api/alerts/$requestId/call-me", JSONObject())

    /**
     * I cannot come anymore, before the rider confirms pickup. The server cancels the mission,
     * promotes a backup donor if there is one, and reopens the search if there is not.
     */
    fun cancelMission(requestId: Int) = json("POST", "/api/alerts/$requestId/cancel", JSONObject())

    /**
     * The pickup pin, shared on purpose for this one trip. The server keeps it only until pickup
     * is confirmed, then hides it again: the rider never learns the door of a donor who is home.
     */
    fun shareLocation(requestId: Int, lat: Double, lng: Double) = json(
        "POST", "/api/alerts/$requestId/share-location",
        JSONObject().put("lat", lat).put("lng", lng)
    )
    fun report(requestId: Int, reason: String) =
        json("POST", "/api/alerts/$requestId/report", JSONObject().put("reason", reason))

    fun certificates() = array("/api/me/certificates")

    /** The next-day check-in: "fine" or "unwell", and only "unwell" reaches a person. */
    fun checkIn(donationId: Int, feeling: String) = json(
        "POST", "/api/me/check-in/$donationId", JSONObject().put("feeling", feeling)
    )

    // ---- rider side ---------------------------------------------------------------------------
    fun riderMe() = json("GET", "/api/rider/me")

    /** Split-leg ledger: Leg 1 at arrival, Leg 2 at drop-off, append-only on the server. */
    fun riderPayouts() = json("GET", "/api/rider/payouts")

    fun riderTrips(lat: Double? = null, lng: Double? = null): JSONObject {
        val qs = if (lat != null && lng != null) "?lat=$lat&lng=$lng" else ""
        return json("GET", "/api/rider/trips$qs")
    }

    fun riderTrip(missionId: Int) = json("GET", "/api/rider/trips/$missionId")

    /**
     * The ops duty phone, when this deployment publishes one. A 404, 403 or 405 means it does not
     * (yet), and the cockpit then says so rather than drawing a button that dials nothing.
     */
    fun opsContact(): JSONObject? = try {
        json("GET", "/api/rider/ops-contact")
    } catch (f: Failure) {
        if (f.status == 404 || f.status == 403 || f.status == 405) null else throw f
    }
    fun onDuty(value: Boolean) = json("POST", "/api/rider/me/on-duty", JSONObject().put("on_duty", value))
    fun takeTrip(missionId: Int) = json("POST", "/api/rider/trips/$missionId/accept", JSONObject())

    fun whereIAm(lat: Double, lng: Double) = json(
        "POST", "/api/rider/me/location", JSONObject().put("lat", lat).put("lng", lng)
    )

    fun checklist(missionId: Int, helmet: Boolean, charged: Boolean) = json(
        "POST", "/api/rider/trips/$missionId/checklist",
        JSONObject().put("helmet", helmet).put("phone_charged", charged)
    )

    /**
     * The donor reads four digits out loud; the rider types them. The rider receives no code from
     * the server, in any endpoint, ever. The position is sent with the confirmation so the BR046
     * geofence (300 m at pickup, 350 m at drop-off) is measured against a fresh fix.
     */
    fun pickup(missionId: Int, code: String, lat: Double? = null, lng: Double? = null): JSONObject {
        val body = JSONObject().put("code", code)
        if (lat != null && lng != null) body.put("lat", lat).put("lng", lng)
        return json("POST", "/api/rider/trips/$missionId/pickup", body)
    }

    fun rideHome(missionId: Int) = json("POST", "/api/rider/trips/$missionId/return", JSONObject())

    fun dropOff(missionId: Int, code: String, lat: Double? = null, lng: Double? = null): JSONObject {
        val body = JSONObject().put("code", code)
        if (lat != null && lng != null) body.put("lat", lat).put("lng", lng)
        return json("POST", "/api/rider/trips/$missionId/drop-off", body)
    }

    val isEmulator get() = Build.FINGERPRINT.contains("generic") || Build.PRODUCT.contains("sdk")
    val appRole get() = BuildConfig.ROLE
}
