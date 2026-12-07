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
 * The base URL: on the emulator, 10.0.2.2 is the host machine's loopback, so the laptop's API on
 * port 8000 is reachable without any port forwarding.
 */
object Api {

    val base: String = BuildConfig.API_BASE

    private val cookies = CookieManager(null, CookiePolicy.ACCEPT_ALL).also {
        java.net.CookieHandler.setDefault(it)
    }

    class Failure(val status: Int, val code: String, message: String) : Exception(message)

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
        val parsed = runCatching {
            val detail = JSONObject(text).opt("detail")
            if (detail is JSONObject) {
                detail.optString("error", "error") to detail.optString("message", "Something went wrong")
            } else {
                "error" to "Something went wrong (${status})"
            }
        }.getOrNull()
        return if (parsed != null) {
            Failure(status, parsed.first, parsed.second)
        } else {
            Failure(status, "error", if (status == 401) "Please sign in" else "Cannot reach BloodRide (${status})")
        }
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

    /** A sign-in attempt: true when the server set a session cookie. */
    fun signIn(phone: String, password: String): Boolean {
        cookies.cookieStore.removeAll()
        val body = JSONObject().put("phone", phone).put("password", password)
        json("POST", "/api/auth/login", body)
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

    // ---- donor side -------------------------------------------------------------------------
    fun donorProfile() = json("GET", "/api/me/profile")
    fun myAlerts() = array("/api/me/alerts")
    fun alert(requestId: Int) = json("GET", "/api/alerts/$requestId")
    fun markSeen(requestId: Int) = runCatching { json("POST", "/api/alerts/$requestId/seen", JSONObject()) }
    fun accept(requestId: Int) = json("POST", "/api/alerts/$requestId/accept", JSONObject())
    fun decline(requestId: Int) = json("POST", "/api/alerts/$requestId/decline", JSONObject())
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

    fun setLimits(quietHours: String, maxKm: Double, perWeek: Int) = json(
        "POST", "/api/me/settings",
        JSONObject().put("quiet_hours", quietHours).put("max_km", maxKm).put("alerts_per_week", perWeek)
    )

    fun callMe(requestId: Int) = json("POST", "/api/alerts/$requestId/call-me", JSONObject())
    fun report(requestId: Int, reason: String) =
        json("POST", "/api/alerts/$requestId/report", JSONObject().put("reason", reason))

    fun certificates() = array("/api/me/certificates")

    // ---- rider side -------------------------------------------------------------------------
    fun riderMe() = json("GET", "/api/rider/me")
    fun riderTrips(lat: Double? = null, lng: Double? = null): JSONObject {
        val qs = if (lat != null && lng != null) "?lat=$lat&lng=$lng" else ""
        return json("GET", "/api/rider/trips$qs")
    }
    fun riderTrip(missionId: Int) = json("GET", "/api/rider/trips/$missionId")
    fun onDuty(value: Boolean) = json("POST", "/api/rider/me/on-duty", JSONObject().put("on_duty", value))
    fun takeTrip(missionId: Int) = json("POST", "/api/rider/trips/$missionId/accept", JSONObject())
    fun checklist(missionId: Int, helmet: Boolean, charged: Boolean) = json(
        "POST", "/api/rider/trips/$missionId/checklist",
        JSONObject().put("helmet", helmet).put("phone_charged", charged)
    )
    fun pickup(missionId: Int, code: String) =
        json("POST", "/api/rider/trips/$missionId/pickup", JSONObject().put("code", code))
    fun rideHome(missionId: Int) = json("POST", "/api/rider/trips/$missionId/return", JSONObject())
    fun dropOff(missionId: Int, code: String) =
        json("POST", "/api/rider/trips/$missionId/drop-off", JSONObject().put("code", code))

    val isEmulator get() = Build.FINGERPRINT.contains("generic") || Build.PRODUCT.contains("sdk")
    val appRole get() = BuildConfig.ROLE
}
