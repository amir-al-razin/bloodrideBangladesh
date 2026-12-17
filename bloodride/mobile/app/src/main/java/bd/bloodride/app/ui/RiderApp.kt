package bd.bloodride.app.ui

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import bd.bloodride.app.data.LocationReporter
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The rider's app, built for one thumb, standing next to a bike. One action per screen.
 *
 * The rule this file lives by: a rider never receives, stores, or displays a verification code.
 * The donor reads four digits out loud. This app has an input box for those four digits and nothing
 * else, so a screenshot of a rider's phone cannot prove a pickup that never happened.
 */

private const val POLL_SECONDS = 15
private fun JSONObject.txt(key: String): String = optString(key, "").let { if (it == "null") "" else it }

private fun clock(): String = SimpleDateFormat("HH:mm:ss", Locale.UK).format(Date())

/**
 * The rider's failures come from the one named-error table in Labels.kt, so BR039 (five wrong codes,
 * locked), BR046 (too far from the donor or the hospital), BR033 (checklist not ticked) and BR030
 * (still resting) read the same on both apps, and BR022 (a race lost) reads differently from BR024
 * (you already have a trip).
 */
@Composable
fun RiderApp(startAt: String? = null, startSeq: Int = 0, onSignedOut: () -> Unit) {
    // The same observable-state road as the donor app: a cold start and a warm notification tap
    // both land on the trip the payload names.
    var open by remember { mutableStateOf<Int?>(null) }
    LaunchedEffect(startAt, startSeq) {
        startAt?.removePrefix("trip:")?.toIntOrNull()?.let { open = it }
    }
    if (open != null) TripScreen(open!!, onBack = { open = null })
    else RiderHome(onSignOut = onSignedOut, onOpen = { open = it })
}

@Composable
private fun RiderHome(onSignOut: () -> Unit, onOpen: (Int) -> Unit) {
    var me by remember { mutableStateOf<JSONObject?>(null) }
    var account by remember { mutableStateOf<JSONObject?>(null) }
    var trips by remember { mutableStateOf<JSONObject?>(null) }
    var payouts by remember { mutableStateOf<JSONObject?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    // A race lost or a trip refused is not the rider's mistake, so it is a calm note, not a red line.
    var noteWarn by remember { mutableStateOf(false) }
    var seenAt by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var reload by remember { mutableStateOf(0) }
    var selectedTab by remember { mutableStateOf(0) }
    val lang = LocalAppLang.current

    suspend fun load() = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        try {
            val pos = LocationReporter.latest.value
            val m = Api.riderMe()
            val t = Api.riderTrips(pos?.first, pos?.second)
            if (m.toString() != me?.toString()) me = m
            if (t.toString() != trips?.toString()) trips = t
            runCatching { account = Api.me() }
            if (selectedTab == 2) runCatching { payouts = Api.riderPayouts() }
            seenAt = clock()
            error = null
        } catch (e: Exception) {
            if (e is Api.Failure && (e.status == 401 || e.status == 403)) onSignOut()
            else error = riderError(e, lang)
        } finally {
            loading = false
        }
    }

    LaunchedEffect(reload, selectedTab) { load() }
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(POLL_SECONDS * 1000L)
            if (lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)) load()
        }
    }

    if (loading && me == null) { Centered(text = text(lang, K.ReadingRider)); return }
    val onDuty = me?.optBoolean("on_duty") ?: false
    val active = trips?.optJSONArray("active")
    val openTrips = trips?.optJSONArray("open")
    val activeCount = active?.length() ?: 0
    val openCount = openTrips?.length() ?: 0
    val busy = activeCount > 0
    val summary = me?.optJSONObject("payout_summary")
    val acc = account

    AppShell(
        title = "BloodRide Rider",
        subtitle = text(lang, K.BikePlate, me?.txt("plate_no") ?: ""),
        statusText = if (onDuty) text(lang, K.OnDuty) else text(lang, K.OffDuty),
        statusPositive = onDuty,
        tabs = listOf(
            NavTab(text(lang, K.TabNearby), openCount),
            NavTab(text(lang, K.TabActive), activeCount),
            NavTab(text(lang, K.TabAccount))
        ),
        selectedTab = selectedTab,
        onSelectTab = { selectedTab = it },
        onRefresh = { reload++ },
        bottomNav = true,
        headerAction = { LangPill(lang = lang) }
    ) {
        ErrorLine(error)
        Note(note, if (noteWarn) "warn" else "ok")

        when (selectedTab) {
            0 -> {
                // ---- on duty switch card
                StoneCard {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                if (onDuty) text(lang, K.OnDutyTitle) else text(lang, K.OffDutyTitle),
                                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                                fontSize = 18.sp,
                                color = if (onDuty) Emerald else Obsidian
                            )
                            Text(
                                if (onDuty) text(lang, K.OnDutyBody) else text(lang, K.OffDutyBody),
                                color = Muted, fontFamily = LocalBodyFamily.current,
                                fontSize = 13.sp, lineHeight = 19.sp
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Switch(
                            checked = onDuty,
                            onCheckedChange = { next ->
                                Thread {
                                    runCatching { Api.onDuty(next) }
                                        .onFailure { error = riderError(it, lang) }
                                    reload++
                                }.start()
                            },
                            colors = SwitchDefaults.colors(
                                checkedTrackColor = Emerald,
                                checkedThumbColor = Paper,
                                uncheckedTrackColor = InputBg,
                                uncheckedThumbColor = Muted,
                                uncheckedBorderColor = Color.Transparent
                            )
                        )
                    }
                }

                // ---- the trip in hand, if there is one: the cockpit, in obsidian
                if (active != null && active.length() > 0) {
                    Section(text(lang, K.YourTrip), text(lang, K.FinishFirst))
                    for (i in 0 until active.length()) {
                        val t = active.getJSONObject(i)
                        val status = t.optString("status")
                        val pickedUp = t.txt("pickup_at").isNotBlank()
                        val restEnd = parseApiTime(t.txt("donated_at"))
                            ?.plus(t.optInt("rest_minutes", 20) * 60_000L)
                        val restLeft = RememberSecondsLeft(
                            if (status == "resting") restEnd else null,
                            if (status == "resting") t.optInt("rest_minutes_left", 0) * 60 else 0
                        )
                        DarkCard {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Pill("${t.optString("blood_group")}", Crimson, Paper)
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    statusLine(status, pickedUp, lang),
                                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                                    fontSize = 17.sp, color = Paper, maxLines = 1
                                )
                            }
                            Text(
                                t.optString("hospital"),
                                color = DarkMuted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Pill("${t.optString("est_km")} km", Paper.copy(alpha = 0.15f), Paper, numeric = true)
                                Pill(
                                    text(lang, K.AboutMin, t.optInt("est_min")),
                                    Paper.copy(alpha = 0.15f), Paper, numeric = true
                                )
                                Pill(
                                    text(lang, K.PerLegFare, t.optInt("fare_bdt")),
                                    Paper.copy(alpha = 0.15f), Paper, numeric = true
                                )
                            }
                            if (status == "resting") {
                                Text(
                                    if (restLeft > 0) {
                                        text(lang, K.StatusResting) + ": " + text(lang, K.LockedWith, mmss(restLeft))
                                    } else {
                                        text(lang, K.RestUnlockBody)
                                    },
                                    color = if (restLeft > 0) OchreOnDark else EmeraldOnDark,
                                    fontFamily = LocalBodyFamily.current, fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                            PrimaryObsidianButton(
                                when {
                                    status == "en_route" && !pickedUp -> text(lang, K.OpenCollect)
                                    status == "en_route" -> text(lang, K.OpenTakeCounter)
                                    status == "at_hospital" -> text(lang, K.OpenWaiting)
                                    status == "resting" -> text(lang, K.OpenWayHome)
                                    status == "returning" -> text(lang, K.OpenDropHome)
                                    else -> text(lang, K.OpenTrip)
                                }
                            ) { onOpen(t.optInt("mission_id")) }
                        }
                    }
                }

                // ---- what is available
                Section(
                    text(lang, K.TripsNearYou),
                    when {
                        busy -> text(lang, K.TripsBusyNote)
                        !onDuty -> text(lang, K.TripsOffDuty)
                        else -> text(lang, K.TripsAuto)
                    }
                )
                if (openTrips == null) {
                    Text(text(lang, K.Loading), color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp)
                } else if (openTrips.length() == 0) {
                    Empty(
                        if (busy) text(lang, K.OneTripAtATime) else text(lang, K.NothingWaiting),
                        if (busy) text(lang, K.OneTripBody) else text(lang, K.WaitingBody)
                    )
                } else {
                    for (i in 0 until openTrips.length()) {
                        val t = openTrips.getJSONObject(i)
                        val leg = t.optInt("fare_bdt")
                        StoneCard {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(
                                    Modifier.size(44.dp).background(CrimsonSoft, RoundedCornerShape(12.dp)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(t.optString("blood_group"), style = mono(15, FontWeight.Bold, CrimsonPressed))
                                }
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    val pickupKm = t.txt("pickup_distance_km")
                                    val distText = if (pickupKm.isNotBlank())
                                        text(lang, K.FromYouToHospital, pickupKm, t.optString("distance_km"))
                                    else text(lang, K.ToHospital, t.optString("distance_km"))
                                    Text(
                                        "${t.optString("area")}",
                                        fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = Obsidian,
                                        fontFamily = LocalBodyFamily.current, maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(distText, style = mono(12, FontWeight.Medium, Muted))
                                    Text(
                                        t.optString("hospital"),
                                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp
                                    )
                                }
                            }
                            // Split-leg pay, said before accepting so there is no surprise later.
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Pill(text(lang, K.LegPill, 1, leg), Stone, Obsidian, numeric = true)
                                Pill(text(lang, K.LegPill, 2, leg), Stone, Obsidian, numeric = true)
                                Pill(text(lang, K.TotalPill, leg * 2), EmeraldSoft, Emerald, numeric = true)
                            }
                            Text(
                                text(lang, K.AreaNotHouse),
                                color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                                lineHeight = 17.sp
                            )
                            PrimaryCrimsonButton(text(lang, K.TakeTrip), enabled = onDuty && !busy) {
                                Thread {
                                    try {
                                        val r = Api.takeTrip(t.optInt("mission_id"))
                                        note = text(lang, K.TookTrip, r.optInt("fare_bdt"))
                                        noteWarn = false
                                        reload++
                                    } catch (e: Exception) {
                                        // BR022 (another rider won it) and BR024 (you already have a
                                        // trip) are different sentences, and neither is an error.
                                        val refused = e is Api.Failure && e.code in listOf(
                                            "mission_taken", "BR022", "rider_busy", "BR024",
                                            "rider_not_available", "BR023"
                                        )
                                        if (refused) {
                                            note = riderError(e, lang)
                                            noteWarn = true
                                        } else {
                                            error = riderError(e, lang)
                                        }
                                        reload++
                                    }
                                }.start()
                            }
                        }
                    }
                }
            }

            1 -> {
                // ---- the trip in hand, one tap from the bottom thumb zone into the cockpit
                val inHand = active
                if (inHand != null && inHand.length() > 0) {
                    val t = inHand.getJSONObject(0)
                    val status = t.optString("status")
                    val pickedUp = t.txt("pickup_at").isNotBlank()
                    DarkCard {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Pill(t.optString("blood_group"), Crimson, Paper)
                            Spacer(Modifier.width(8.dp))
                            Text(
                                statusLine(status, pickedUp, lang),
                                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                                fontSize = 17.sp, color = Paper, maxLines = 1
                            )
                        }
                        Text(
                            "${t.optString("hospital")} - ${t.optString("area")}",
                            color = DarkMuted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                        )
                        Text(
                            text(lang, K.CockpitHint),
                            color = DarkMuted, fontFamily = LocalBodyFamily.current,
                            fontSize = 12.sp, lineHeight = 17.sp
                        )
                        PrimaryObsidianButton(text(lang, K.OpenCockpit), height = 52.dp) {
                            onOpen(t.optInt("mission_id"))
                        }
                    }
                } else {
                    Empty(
                        text(lang, K.NoActiveTrip),
                        text(lang, K.NoActiveTripBody)
                    )
                    PrimaryCrimsonButton(text(lang, K.GoToNearby)) { selectedTab = 0 }
                }
            }

            else -> {
                // ---- account: who you are, what you have earned, and account safety
                DarkCard {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                me?.optString("full_name") ?: text(lang, K.RiderFallback),
                                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.Bold,
                                fontSize = 20.sp, color = Paper
                            )
                            val bike = text(lang, K.BikePlate, me?.txt("plate_no") ?: "")
                            val kind = me?.txt("rider_type").orEmpty()
                            Text(
                                if (kind.isBlank()) bike else "$bike - $kind",
                                color = DarkMuted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                            )
                        }
                        Pill(
                            if (onDuty) text(lang, K.OnDuty) else text(lang, K.OffDuty),
                            if (onDuty) EmeraldSoft else Paper.copy(alpha = 0.15f),
                            if (onDuty) Emerald else Paper
                        )
                    }
                    SecondaryTonalButton(
                        if (onDuty) text(lang, K.OffDuty) else text(lang, K.OnDuty)
                    ) {
                        Thread {
                            runCatching { Api.onDuty(!onDuty) }
                                .onFailure { error = riderError(it, lang) }
                            reload++
                        }.start()
                    }
                }

                // ---- split-leg earnings, from the append-only ledger the server keeps
                val entries = payouts?.optJSONArray("entries")
                var leg1Paid = 0
                var leg2Paid = 0
                var weekPaid = 0
                val weekStart = System.currentTimeMillis() - 7L * 24L * 60L * 60L * 1000L
                if (entries != null) {
                    for (i in 0 until entries.length()) {
                        val e = entries.getJSONObject(i)
                        when (e.optInt("leg_no")) {
                            1 -> leg1Paid += e.optInt("amount_bdt")
                            2 -> leg2Paid += e.optInt("amount_bdt")
                        }
                        val paidAt = parseApiTime(e.txt("created_at"))
                        if (paidAt != null && paidAt >= weekStart) weekPaid += e.optInt("amount_bdt")
                    }
                }
                StoneCard {
                    Text(
                        text(lang, K.YourEarnings),
                        fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                        fontSize = 17.sp, color = Obsidian
                    )
                    Text(
                        text(lang, K.EarningsExplain),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                        lineHeight = 19.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        KpiTile("Tk $weekPaid", text(lang, K.ThisWeek))
                        KpiTile("Tk ${summary?.optInt("earned_bdt") ?: 0}", text(lang, K.TotalEarned))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        KpiTile("Tk $leg1Paid", text(lang, K.LegOnePaid))
                        KpiTile("Tk $leg2Paid", text(lang, K.LegTwoPaid))
                    }
                    val leg1Count = summary?.optInt("leg1_count") ?: 0
                    val leg2Count = summary?.optInt("leg2_count") ?: 0
                    Text(
                        text(lang, K.LegsDone) + ": " + leg1Count + " / " + leg2Count,
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp
                    )
                    if (entries != null && entries.length() > 0) {
                        Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
                        Text(
                            text(lang, K.RecentPayouts),
                            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                            fontSize = 15.sp, color = Obsidian
                        )
                        for (i in 0 until minOf(6, entries.length())) {
                            val e = entries.getJSONObject(i)
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        text(lang, K.LegHospital, e.optInt("leg_no"), e.optString("hospital")),
                                        fontWeight = FontWeight.SemiBold, fontSize = 14.sp,
                                        color = Obsidian, fontFamily = LocalBodyFamily.current,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text(lang, K.BloodMission, e.optString("blood_group"), e.optInt("mission_id")),
                                        color = Muted, fontFamily = PlexMono, fontSize = 12.sp
                                    )
                                }
                                Pill("+Tk ${e.optInt("amount_bdt")}", EmeraldSoft, Emerald)
                            }
                        }
                    } else if (payouts != null) {
                        Text(
                            text(lang, K.NoPayouts),
                            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                            lineHeight = 19.sp
                        )
                    }
                }

                StoneCard {
                    Text(
                        text(lang, K.RiderPromise),
                        fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                        fontSize = 17.sp, color = Obsidian
                    )
                    Text(
                        text(lang, K.RiderPromiseBody),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 14.sp,
                        lineHeight = 20.sp
                    )
                }

                // A duty phone is the one thing a rider cannot build from the app: publish it, and
                // dial it. GET /api/rider/ops-contact answers 404 until a deployment adds one.
                CallOpsCard()

                AccountSecurityPanel(
                    phone = acc?.let { it.txt("phone") } ?: "",
                    verified = if (acc != null && acc.has("phone_verified") && !acc.isNull("phone_verified"))
                        acc.optBoolean("phone_verified") else null,
                    mustChangePassword = acc?.optBoolean("must_change_password", false) ?: false
                )

                SecondaryTonalButton(text(lang, K.SignOut), onClick = onSignOut)
            }
        }

        Spacer(Modifier.height(6.dp))
        Text(
            text(lang, K.RiderFooter),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp, lineHeight = 17.sp
        )
    }
}

internal fun statusLine(status: String, pickedUp: Boolean, lang: AppLang = AppLang.EN): String =
    when (status) {
        "reserved" -> text(lang, K.StatusReserved)
        "en_route" -> if (pickedUp) text(lang, K.StatusDonorOnBike) else text(lang, K.StatusGoToDonor)
        "at_hospital" -> text(lang, K.StatusAtBank)
        "resting" -> text(lang, K.StatusResting)
        "returning" -> text(lang, K.StatusReturning)
        "completed" -> text(lang, K.StatusCompleted)
        else -> status
    }

/**
 * The stage, in two lines, for the floating pill over the map. A rider reads this without
 * stopping: the badge says which part of the job it is, the text says where it points.
 */
internal fun tripHud(
    status: String,
    pickedUp: Boolean,
    hospital: String,
    lang: AppLang = AppLang.EN
): Pair<String, String>? {
    val bank = hospital.ifBlank { text(lang, K.HudBloodBank) }
    return when {
        status == "en_route" && !pickedUp -> text(lang, K.HudEnRoute) to text(lang, K.HudPickup)
        status == "en_route" -> text(lang, K.HudToHospital) to bank
        status == "at_hospital" -> text(lang, K.HudAtCounter) to text(lang, K.HudWaiting, bank)
        status == "resting" -> text(lang, K.HudResting) to text(lang, K.HudRestingText)
        status == "returning" -> text(lang, K.HudToDropoff) to text(lang, K.HudRideHome)
        else -> null
    }
}

/**
 * The rider's active trip, shaped like a ride-hailing cockpit because that is what a rider can
 * operate with one thumb beside a motorbike.
 *
 * Map at the top with the stage on it, then one row of thumb actions (Navigate, Call donor, Refresh
 * GPS), then exactly one thing to do. The Navigate button hands the destination to Google Maps with
 * `mode=l`, its two-wheeler mode, so the rider gets spoken turns in Dhaka traffic for free.
 *
 * A rider still never receives, stores or displays a verification code: the pad below is empty on
 * every open, and the four digits exist only in the donor's own app and in the donor's hand.
 */
@Composable
private fun TripScreen(missionId: Int, onBack: () -> Unit) {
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
            seenAt = clock()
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
private fun CallOpsCard() {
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

@Composable
private fun CheckRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(
            checked = checked,
            onCheckedChange = onChange,
            colors = CheckboxDefaults.colors(
                checkedColor = Crimson,
                uncheckedColor = Muted,
                checkmarkColor = Paper
            )
        )
        Text(
            label,
            fontFamily = LocalBodyFamily.current,
            fontSize = 14.sp,
            color = Obsidian,
            modifier = Modifier.padding(end = 8.dp)
        )
    }
}
