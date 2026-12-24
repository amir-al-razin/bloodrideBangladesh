package bd.bloodride.app.ui

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import bd.bloodride.app.data.LocationReporter
import org.json.JSONArray
import org.json.JSONObject

/**
 * The active trip cockpit: everything a rider needs once a trip is theirs.
 *
 * Map at the top with the stage on it, then one row of thumb actions (Navigate, Call donor, Refresh
 * GPS), then exactly one thing to do. The Navigate button hands the destination to Google Maps with
 * `mode=l`, its two-wheeler mode, so the rider gets spoken turns in Dhaka traffic for free.
 *
 * A rider still never receives, stores or displays a verification code: the pad below is empty on
 * every open, and the four digits exist only in the donor's own app and in the donor's hand.
 */
@Composable
internal fun TripScreen(missionId: Int, onBack: () -> Unit) {
    var t by remember { mutableStateOf<JSONObject?>(null) }
    var payouts by remember { mutableStateOf<JSONArray?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var code by remember { mutableStateOf("") }
    val context = LocalContext.current
    // The two checklist ticks are kept until the server has them: a rider beside the bike with one
    // bar of signal must not lose five seconds of work to an activity restart.
    val checkPrefs = remember {
        context.getSharedPreferences("bloodride_checklist", android.content.Context.MODE_PRIVATE)
    }
    val helmetKey = "helmet_$missionId"
    val chargedKey = "charged_$missionId"
    var helmet by remember { mutableStateOf(checkPrefs.getBoolean(helmetKey, false)) }
    var charged by remember { mutableStateOf(checkPrefs.getBoolean(chargedKey, false)) }
    var seenAt by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }
    var gpsBusy by remember { mutableStateOf(false) }
    var released by remember { mutableStateOf(false) }
    val activity = activityOf(context)
    val lang = LocalAppLang.current

    suspend fun load() = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        try {
            val fresh = Api.riderTrip(missionId)
            if (fresh.toString() != t?.toString()) t = fresh
            seenAt = clockNow()
            error = null
        } catch (e: Exception) {
            // A released claim or a cancelled mission answers 404. Keeping the cockpit, the pad and
            // the donor's name on screen would be a lie, so this goes back to the list and says why.
            if (e is Api.Failure && e.status == 404) released = true
            else error = riderError(e, lang)
        }
    }

    suspend fun loadPayouts() = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        runCatching { payouts = Api.riderPayouts().optJSONArray("entries") }
    }

    LaunchedEffect(reload) {
        load()
        loadPayouts()
    }
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(POLL_SECONDS * 1000L)
            load()
        }
    }

    BackHandler { onBack() }

    LaunchedEffect(released) {
        if (released) {
            error = text(lang, K.TripReleased)
            kotlinx.coroutines.delay(1600)
            onBack()
        }
    }

    // Once the server holds the checklist, the local copy has done its job.
    LaunchedEffect(t?.txt("checklist_at")) {
        if (!t?.txt("checklist_at").isNullOrBlank()) {
            checkPrefs.edit().remove(helmetKey).remove(chargedKey).apply()
        }
    }

    val trip = t
    if (trip == null) {
        Centered(text = if (error == null) text(lang, K.OpeningTrip) else error!!)
        return
    }

    val status = trip.optString("status")
    val pickedUp = trip.txt("pickup_at").isNotBlank()
    val checked = trip.txt("checklist_at").isNotBlank()
    val locked = trip.txt("code_locked_at").isNotBlank()
    val attempts = trip.optInt("code_attempts", 0)
    val restEnd = parseApiTime(trip.txt("donated_at"))
        ?.plus(trip.optInt("rest_minutes", 20) * 60_000L)
    val restLeft = RememberSecondsLeft(
        if (status == "resting") restEnd else null,
        if (status == "resting") trip.optInt("rest_minutes_left", 0) * 60 else 0
    )
    val hLat = trip.txt("lat").toDoubleOrNull()
    val hLng = trip.txt("lng").toDoubleOrNull()
    val dLat = trip.txt("donor_lat").toDoubleOrNull()
    val dLng = trip.txt("donor_lng").toDoubleOrNull()
    val livePos = LocationReporter.latest.value
    val myLat = livePos?.first ?: trip.txt("rider_lat").toDoubleOrNull()
    val myLng = livePos?.second ?: trip.txt("rider_lng").toDoubleOrNull()
    val quoted = trip.optInt("quoted_fare_bdt")
    val hospital = trip.optString("hospital")
    val donorPhone = trip.txt("donor_phone")
    // Strictly pre-pickup, and strictly only when the server chose to send one.
    val canCallDonor = status == "en_route" && !pickedUp && donorPhone.isNotBlank()
    val navTarget = riderNavTarget(
        status = status,
        pickedUp = pickedUp,
        hospitalLat = hLat,
        hospitalLng = hLng,
        donorLat = dLat,
        donorLng = dLng,
        donorArea = trip.txt("pickup_landmark"),
        hospitalName = hospital.ifBlank { "the blood bank" }
    )
    val hud = tripHud(status, pickedUp, hospital, lang)
    val entries = payouts
    val mine = (0 until (entries?.length() ?: 0))
        .map { entries!!.getJSONObject(it) }
        .filter { it.optInt("mission_id") == missionId }
    val leg1 = mine.firstOrNull { it.optInt("leg_no") == 1 }?.optInt("amount_bdt")
    val leg2 = mine.firstOrNull { it.optInt("leg_no") == 2 }?.optInt("amount_bdt")

    // One place that submits a code, so pickup and drop-off cannot drift apart.
    fun submit(action: String) {
        if (code.length != 4) return
        Thread {
            try {
                // A fresh position first: the server geofences against its stored last fix (BR046).
                val fresh = LocationReporter.latest.value
                if (fresh != null) runCatching { Api.whereIAm(fresh.first, fresh.second) }
                // Send the fix we have, fresh if possible, otherwise the last one the server knows.
                val pos = fresh ?: trip.txt("rider_lat").toDoubleOrNull()?.let { lat ->
                    trip.txt("rider_lng").toDoubleOrNull()?.let { lng -> lat to lng }
                }
                val r = when (action) {
                    "pickup" -> Api.pickup(missionId, code, pos?.first, pos?.second)
                    else -> Api.dropOff(missionId, code, pos?.first, pos?.second)
                }
                code = ""
                note = if (action == "pickup") {
                    text(lang, K.PickupDone, hospital)
                } else {
                    text(lang, K.DropDone, r.optString("status"))
                }
                reload++
            } catch (e: Exception) {
                error = riderError(e, lang)
                reload++
            }
        }.start()
    }

    // One press, one fresh fix, no waiting for the next 12-second report.
    fun refreshGps() {
        val act = activity
        if (act == null) {
            error = text(lang, K.LocationNeeded)
            return
        }
        gpsBusy = true
        error = null
        LocationReporter.requestFreshFix(act) { fix ->
            Thread {
                try {
                    if (fix != null) {
                        Api.whereIAm(fix.first, fix.second)
                        note = text(lang, K.PositionRefreshed)
                    } else {
                        error = text(lang, K.NoFixRetry)
                    }
                    reload++
                } catch (e: Exception) {
                    error = riderError(e, lang)
                } finally {
                    gpsBusy = false
                }
            }.start()
        }
    }

    Page {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
                Text(
                    "<- " + text(lang, K.Trips), color = Muted,
                    fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                )
            }
            Spacer(Modifier.weight(1f))
            Pill(
                when {
                    status == "en_route" && !pickedUp -> text(lang, K.Collecting)
                    status == "en_route" -> text(lang, K.ToHospitalPill)
                    status == "returning" -> text(lang, K.WayHome)
                    else -> statusLine(status, pickedUp, lang)
                },
                if (status == "resting") OchreSoft else Stone,
                if (status == "resting") Ochre else Obsidian
            )
        }
        Text(
            statusLine(status, pickedUp, lang),
            fontFamily = LocalHeadingFamily.current, fontSize = 22.sp,
            fontWeight = FontWeight.Bold, color = Obsidian
        )
        Text(
            "$hospital - ${trip.optString("hospital_address")}",
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )

        // ---- the cockpit: the map with the stage on it, then everything a thumb needs
        if (hLat != null && hLng != null && status != "completed") {
            LiveMap(
                hospitalLat = hLat, hospitalLng = hLng,
                riderLat = myLat, riderLng = myLng,
                donorLat = dLat, donorLng = dLng,
                riderLabel = "You",
                height = 250,
                hudBadge = hud?.first,
                hudText = hud?.second
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                if (navTarget != null) {
                    QuickAction(text(lang, K.Navigate), Modifier.weight(1f)) {
                        openGoogleNavigation(context, navTarget)
                    }
                }
                if (canCallDonor) {
                    QuickAction(text(lang, K.CallDonor), Modifier.weight(1f)) {
                        dialSafely(context, donorPhone)
                    }
                }
                QuickAction(
                    if (gpsBusy) text(lang, K.GpsBusy) else text(lang, K.RefreshGps),
                    Modifier.weight(1f),
                    enabled = !gpsBusy
                ) { refreshGps() }
            }
            if (canCallDonor) {
                Text(
                    text(lang, K.CallOnlyPrePickup),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                    lineHeight = 17.sp
                )
            }
            if (dLat != null && dLng != null && !pickedUp) {
                Text(
                    text(lang, K.GreenPin),
                    color = Emerald, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                    lineHeight = 17.sp
                )
            }
        }

        Freshness(seenAt, POLL_SECONDS, onRefresh = { reload++ })
        ErrorLine(error)
        Note(note)

        if (status == "en_route" || status == "returning") {
            if (livePos == null) {
                Note(text(lang, K.NearNoFix), "warn")
                // Permission denied once is permanent until a person changes it in Settings, and
                // no in-app button can undo that: hand them the exact screen instead.
                SecondaryTonalButton(text(lang, K.OpenGpsSettings)) {
                    openAppSettings(context)
                }
                Text(
                    text(lang, K.GpsOffExplain),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                    lineHeight = 17.sp
                )
            }
            Text(
                text(lang, K.GeofenceText),
                color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                lineHeight = 17.sp
            )
        }

        // The cockpit card: who is on the bike, and what this leg pays, in the obsidian focal card.
        DarkCard {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(
                    Modifier.size(52.dp).background(Crimson, RoundedCornerShape(12.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    Text(trip.optString("blood_group"), style = mono(17, FontWeight.Bold, Paper))
                }
                Column(Modifier.weight(1f)) {
                    // First name only: a rider carries a person, not a file.
                    Text(
                        trip.optString("donor_first_name"),
                        fontWeight = FontWeight.SemiBold, fontSize = 17.sp, color = Paper,
                        fontFamily = LocalHeadingFamily.current, maxLines = 1
                    )
                    Text(
                        text(lang, K.DonorBloodType), color = DarkMuted,
                        fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                    )
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text("Tk $quoted", style = mono(18, FontWeight.Bold, Paper))
                    Text(
                        text(lang, K.PerLeg), color = DarkMuted,
                        fontFamily = LocalBodyFamily.current, fontSize = 12.sp
                    )
                }
            }
        }

        // ---- one thing at a time, in the order it has to happen. No codes are ever shown here.
        when {
            status == "en_route" && !checked -> StoneCard {
                Text(
                    text(lang, K.ChecklistTitle),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 17.sp, color = Obsidian
                )
                Text(
                    text(lang, K.ChecklistBody),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    lineHeight = 19.sp
                )
                if (helmet || charged) {
                    // The ticks survived a reload. Say so quietly, so the rider trusts them.
                    Text(
                        text(lang, K.ChecklistRestored),
                        color = Emerald, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                        lineHeight = 17.sp
                    )
                }
                CheckRow(text(lang, K.Helmet), helmet) {
                    helmet = it
                    checkPrefs.edit().putBoolean(helmetKey, it).apply()
                }
                CheckRow(text(lang, K.Charged), charged) {
                    charged = it
                    checkPrefs.edit().putBoolean(chargedKey, it).apply()
                }
                PrimaryCrimsonButton(
                    text(lang, K.ChecklistDone),
                    enabled = helmet && charged,
                    height = 52.dp
                ) {
                    Thread {
                        try {
                            Api.checklist(missionId, helmet, charged)
                            checkPrefs.edit().remove(helmetKey).remove(chargedKey).apply()
                            note = text(lang, K.ChecklistSaved)
                            reload++
                        } catch (e: Exception) {
                            error = riderError(e, lang)
                        }
                    }.start()
                }
            }

            status == "en_route" && !pickedUp -> StoneCard {
                Text(
                    text(lang, K.PickupTitle),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 17.sp, color = Obsidian
                )
                Text(
                    text(lang, K.PickupBody),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    lineHeight = 19.sp
                )
                if (locked) {
                    ErrorLine(text(lang, K.LockedHelp))
                    // BR039 is the one failure the rider cannot resolve alone.
                    CallOpsCard()
                } else {
                    Text(
                        text(lang, K.PickupPrompt),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                        fontWeight = FontWeight.Medium
                    )
                    PinPad(value = code, onValueChange = { code = it }, length = 4)
                    if (attempts > 0) {
                        Text(
                            text(lang, K.AttemptsUsed, attempts),
                            color = Ochre, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                        )
                    }
                    PrimaryCrimsonButton(
                        text(lang, K.ConfirmPickup),
                        enabled = code.length == 4,
                        height = 52.dp
                    ) { submit("pickup") }
                }
            }

            status == "at_hospital" -> StoneCard {
                Text(
                    text(lang, K.CounterTitle),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 17.sp, color = Obsidian
                )
                Text(
                    text(lang, K.CounterBody),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    lineHeight = 19.sp
                )
                Note(text(lang, K.CounterNote), "ok")
            }

            status == "resting" -> DarkCard {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            if (restLeft > 0) text(lang, K.RestTitleLocked)
                            else text(lang, K.RestTitleDone),
                            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                            fontSize = 18.sp,
                            color = if (restLeft > 0) Paper else EmeraldOnDark
                        )
                        Text(
                            if (restLeft > 0) text(lang, K.RestRuleBody) else text(lang, K.RestUnlockBody),
                            color = DarkMuted, fontFamily = LocalBodyFamily.current,
                            fontSize = 13.sp, lineHeight = 19.sp
                        )
                    }
                    Text(
                        mmss(restLeft),
                        style = mono(32, FontWeight.Bold, if (restLeft > 0) Paper else EmeraldOnDark)
                    )
                }
                PrimaryObsidianButton(
                    if (restLeft > 0) text(lang, K.LockedWith, mmss(restLeft))
                    else text(lang, K.UnlockReturn),
                    enabled = restLeft <= 0,
                    height = 52.dp
                ) {
                    Thread {
                        try {
                            val r = Api.rideHome(missionId)
                            note = text(lang, K.ReturnBooked, r.optInt("fare_bdt"))
                            reload++
                        } catch (e: Exception) {
                            error = riderError(e, lang)
                            reload++
                        }
                    }.start()
                }
            }

            status == "returning" -> StoneCard {
                Text(
                    text(lang, K.DropTitle),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 17.sp, color = Obsidian
                )
                Text(
                    text(lang, K.DropBody),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    lineHeight = 19.sp
                )
                if (locked) {
                    ErrorLine(text(lang, K.LockedDropoff))
                    CallOpsCard()
                } else {
                    Text(
                        text(lang, K.DropPrompt),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                        fontWeight = FontWeight.Medium
                    )
                    PinPad(value = code, onValueChange = { code = it }, length = 4)
                    if (attempts > 0) {
                        Text(
                            text(lang, K.AttemptsUsed, attempts),
                            color = Ochre, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                        )
                    }
                    PrimaryCrimsonButton(
                        text(lang, K.ConfirmDropoff),
                        enabled = code.length == 4,
                        height = 52.dp
                    ) { submit("dropoff") }
                }
            }

            (status == "cancelled" || status == "failed_screening") && trip.optBoolean("return_eligible", false) -> DarkCard {
                Text(
                    text(lang, K.WayHome),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 18.sp, color = Paper
                )
                Text(
                    text(lang, K.RestUnlockBody),
                    color = DarkMuted, fontFamily = LocalBodyFamily.current,
                    fontSize = 13.sp, lineHeight = 19.sp
                )
                PrimaryObsidianButton(
                    text(lang, K.UnlockReturn),
                    enabled = true,
                    height = 52.dp
                ) {
                    Thread {
                        try {
                            val r = Api.rideHome(missionId)
                            note = text(lang, K.ReturnBooked, r.optInt("fare_bdt"))
                            reload++
                        } catch (e: Exception) {
                            error = riderError(e, lang)
                            reload++
                        }
                    }.start()
                }
            }

            else -> Empty(text(lang, K.TripClosed), text(lang, K.TripClosedBody))
        }

        // ---- what this trip pays, and what it has already paid
        StoneCard {
            Text(
                text(lang, K.FareTitle),
                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                fontSize = 15.sp, color = Obsidian
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                Pill(text(lang, K.LegPill, 1, leg1 ?: quoted), Stone, Obsidian, numeric = true)
                Pill(text(lang, K.LegPill, 2, leg2 ?: quoted), Stone, Obsidian, numeric = true)
                Pill(
                    text(lang, K.TotalPill, (leg1 ?: quoted) + (leg2 ?: quoted)),
                    EmeraldSoft, Emerald, numeric = true
                )
            }
            Text(
                text(lang, K.FareExplain),
                color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                lineHeight = 17.sp
            )
        }
    }
}

/** A dial intent that never crashes on a phone with no dialer and never needs the NEW_TASK flag. */
private fun dialSafely(context: android.content.Context, phone: String) {
    runCatching {
        val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phone"))
        if (context !is Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    }
}

/**
 * The ops duty phone, when this deployment publishes one, as a button a thumb can press beside a
 * bike. The number is never invented here: with no published contact the card says so, because a
 * button that dials nothing is worse than no button.
 */
@Composable
internal fun CallOpsCard() {
    val lang = LocalAppLang.current
    val context = LocalContext.current
    var contact by remember { mutableStateOf<JSONObject?>(null) }
    var asked by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        contact = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            runCatching { Api.opsContact() }.getOrNull()
        }
        asked = true
    }
    if (!asked) return

    val phone = contact?.txt("phone").orEmpty()
    StoneCard {
        Text(
            text(lang, K.CallOpsExplain),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )
        if (phone.isNotBlank()) {
            val name = contact?.txt("name").orEmpty()
            Text(
                if (name.isBlank()) phone else "$name - $phone",
                color = Obsidian, fontFamily = PlexMono, fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold
            )
            SecondaryTonalButton(text(lang, K.CallOps)) { dialSafely(context, phone) }
        } else {
            Text(
                text(lang, K.CallOpsUnavailable),
                color = Ochre, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
            )
        }
    }
}

/** The app's own settings page: the only place a denied location permission can be undone. */
private fun openAppSettings(context: android.content.Context) {
    runCatching {
        val intent = Intent(
            android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:" + context.packageName)
        )
        if (context !is Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
    }
}
