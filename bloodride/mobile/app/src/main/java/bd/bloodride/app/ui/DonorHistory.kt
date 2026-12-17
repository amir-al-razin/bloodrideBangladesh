package bd.bloodride.app.ui

import android.app.Activity
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import org.json.JSONArray
import java.util.Locale

/**
 * The next-day check-in, asked once per donation and never with a reason box.
 *
 * It is one tap: fine, or not well. Only "not well" reaches a human, and the donor is never asked
 * to type a symptom, because a verdict is all this system is allowed to keep.
 */
@Composable
internal fun NextDayCheckInCard() {
    val lang = LocalAppLang.current
    var donationId by remember { mutableStateOf<Int?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        donationId = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            runCatching {
                val list = Api.certificates()
                (0 until list.length())
                    .map { list.getJSONObject(it) }
                    .firstOrNull { it.txt("checked_in_at").isBlank() }
                    ?.optInt("donation_id")
            }.getOrNull()
        }
    }

    val id = donationId ?: return

    fun record(feeling: String) {
        busy = true
        Thread {
            try {
                Api.checkIn(id, feeling)
                note = text(lang, K.CheckInThanks)
                donationId = null
            } catch (e: Exception) {
                note = authErrorText(e, lang)
            } finally {
                busy = false
            }
        }.start()
    }

    StoneCard {
        Text(
            text(lang, K.CheckInTitle),
            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp, color = Obsidian
        )
        Text(
            text(lang, K.CheckInBody),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
            SecondaryTonalButton(
                text(lang, K.CheckInFine),
                modifier = Modifier.weight(1f),
                enabled = !busy
            ) { record("fine") }
            SecondaryTonalButton(
                text(lang, K.CheckInUnwell),
                modifier = Modifier.weight(1f),
                enabled = !busy
            ) { record("unwell") }
        }
        Note(note)
    }
}

/**
 * Every donation through BloodRide, and one tap to the certificate the website already draws.
 *
 * The certificate lives at /certificate/{id} on the public site, so the app does not redraw a second
 * version of it: it opens the one that prints and saves. A donor with no donation yet reads that,
 * instead of an empty card that looks broken.
 */
@Composable
internal fun DonationCertificatesCard() {
    val lang = LocalAppLang.current
    val context = LocalContext.current
    var list by remember { mutableStateOf<JSONArray?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        list = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            try {
                Api.certificates()
            } catch (e: Exception) {
                error = authErrorText(e, lang)
                null
            }
        }
    }

    StoneCard {
        Text(
            text(lang, K.YourDonations),
            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp, color = Obsidian
        )
        Text(
            text(lang, K.YourDonationsBody),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )
        ErrorLine(error)
        val rows = list
        when {
            rows == null -> Text(
                text(lang, K.Loading), color = Muted,
                fontFamily = LocalBodyFamily.current, fontSize = 13.sp
            )
            rows.length() == 0 -> Text(
                text(lang, K.NoDonationsYet), color = Muted,
                fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
            )
            else -> for (i in 0 until minOf(6, rows.length())) {
                val d = rows.getJSONObject(i)
                val donationId = d.optInt("donation_id")
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            prettyDay(d.txt("donated_on")),
                            style = mono(14, FontWeight.SemiBold, Obsidian)
                        )
                        Text(
                            d.optString("hospital"),
                            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                            maxLines = 1, overflow = TextOverflow.Ellipsis
                        )
                    }
                    if (donationId > 0) {
                        TextButton(
                            onClick = {
                                openInBrowser(context, Api.baseUrl + "/certificate/" + donationId)
                            },
                            contentPadding = PaddingValues(horizontal = 6.dp)
                        ) {
                            Text(
                                text(lang, K.OpenCertificate), color = Crimson,
                                fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }
    }
}

/** A web page opened in the device browser, which is where a printable page belongs. */
private fun openInBrowser(context: android.content.Context, url: String) {
    runCatching {
        val intent = android.content.Intent(
            android.content.Intent.ACTION_VIEW,
            android.net.Uri.parse(url)
        )
        if (context !is Activity) intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    }
}

/** "2026-12-05" -> "5 Dec 2026": a date a donor can read, never an ISO string. */
private fun prettyDay(dateText: String): String = runCatching {
    java.time.LocalDate.parse(dateText.take(10))
        .format(java.time.format.DateTimeFormatter.ofPattern("d MMM yyyy", Locale.UK))
}.getOrElse { dateText.take(10) }
