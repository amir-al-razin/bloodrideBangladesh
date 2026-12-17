package bd.bloodride.app.ui

import android.app.Activity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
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

/**
 * The rider's app, built for one thumb, standing next to a bike. One action per screen.
 *
 * The rule this file lives by: a rider never receives, stores, or displays a verification code.
 * The donor reads four digits out loud. This app has an input box for those four digits and nothing
 * else, so a screenshot of a rider's phone cannot prove a pickup that never happened.
 */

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
            seenAt = clockNow()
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

