package bd.bloodride.app.ui

import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

internal const val POLL_SECONDS = 15

/** JSON gives us the four letters 'null' as a string when a column is empty; treat it as empty. */
fun JSONObject.txt(key: String): String =
    optString(key, "").let { if (it.isBlank() || it == "null") "" else it }

fun clockNow(): String = SimpleDateFormat("HH:mm:ss", Locale.UK).format(Date())
