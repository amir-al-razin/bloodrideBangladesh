package bd.bloodride.app.data

/**
 * One tap on a notification or an SMS link has to land on the thing it is about, on a cold start
 * and on a warm one. This is the whole rule, in one pure function, so a test can walk it without
 * a phone.
 *
 * Three sources carry the same answer:
 *   1. a data push while the app is closed: `br_request_id` (donor) or `br_mission_id` (rider);
 *   2. a link inside the app: the same two extras handed in through `onNewIntent`;
 *   3. a link from outside: `https://bloodride.bd/alert/301`, `/trip/301`, or the app's own
 *      `bloodride://alert/301` scheme, opened by Android through the manifest's VIEW filter.
 *
 * The answer is written in the two words the screens already understand: `alert:<id>` for the
 * donor app and `trip:<id>` for the rider app. A link for the other role is ignored rather than
 * opening the wrong screen, because a donor has no cockpit and a rider has no alert.
 */
object DeepLinks {

    const val REQUEST_EXTRA = "br_request_id"
    const val MISSION_EXTRA = "br_mission_id"
    const val URL_EXTRA = "br_url"

    /** The role this install is: the donor screens open alerts, the rider screens open trips. */
    fun targetForRole(role: String, requestId: String?, missionId: String?, url: String?): String? {
        val fromExtras = fromExtras(requestId, missionId)
        val fromUrl = fromUrl(url)
        val target = fromExtras ?: fromUrl ?: return null
        return if (target.startsWith("alert:") && role != "rider") target
        else if (target.startsWith("trip:") && role == "rider") target
        else null
    }

    /**
     * The two notification extras. A request id wins when both are present, because the donor
     * alert is the narrower screen: it shows the trip that request produced anyway.
     */
    fun fromExtras(requestId: String?, missionId: String?): String? {
        positive(requestId)?.let { return "alert:$it" }
        positive(missionId)?.let { return "trip:$it" }
        return null
    }

    /**
     * `/alert/301` and `/trip/301`, with or without a host, a scheme, a trailing slash, a query or
     * a fragment. `https`, `http`, and the app's own `bloodride` scheme are all accepted, so the
     * same link works from an SMS, from the browser, and from a notification payload.
     */
    fun fromUrl(raw: String?): String? {
        val text = raw?.trim().orEmpty()
        if (text.isEmpty()) return null
        val path = pathOnly(text)
        if (path.isEmpty()) return null
        val parts = path.split('/').filter { it.isNotEmpty() }
        if (parts.size < 2) return null
        val id = positive(parts[1]) ?: return null
        return when (parts[0].lowercase()) {
            "alert", "alerts" -> "alert:$id"
            "trip", "trips" -> "trip:$id"
            else -> null
        }
    }

    /** The path of any URL-shaped string, without a scheme, host, query, or fragment. */
    private fun pathOnly(raw: String): String {
        var text = raw.trim().substringBefore('#').substringBefore('?')
        val schemeEnd = text.indexOf("://")
        if (schemeEnd >= 0) {
            val scheme = text.substring(0, schemeEnd).lowercase()
            val afterScheme = text.substring(schemeEnd + 3)
            // an http(s) link carries a host that is not part of the path; a custom scheme
            // such as bloodride://alert/301 is the path from the first segment onwards.
            text = if (scheme == "http" || scheme == "https") {
                afterScheme.substringAfter('/', "")
            } else {
                afterScheme
            }
        }
        return text.trim('/')
    }

    /** A path segment that is really an id: digits only, and never zero or negative. */
    private fun positive(value: String?): Int? {
        val parsed = value?.trim()?.toIntOrNull() ?: return null
        return if (parsed > 0) parsed else null
    }
}
