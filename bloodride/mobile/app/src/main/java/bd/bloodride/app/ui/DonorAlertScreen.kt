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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import bd.bloodride.app.data.LocationReporter
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/** 2026-12-05T18:34:00+06:00 -> "5 Dec, 18:34": a person should not have to read ISO. */
private fun prettyDate(iso: String): String = runCatching {
    val d = java.time.OffsetDateTime.parse(iso)
    d.format(java.time.format.DateTimeFormatter.ofPattern("d MMM, HH:mm", Locale.UK))
}.getOrElse { iso.take(16) }

// ---------------------------------------------------------------------------
// One request, and the whole journey in order. This screen is where a donor
// should be able to answer "what happens now" without asking anyone.
// ---------------------------------------------------------------------------

@Composable
internal fun AlertScreen(requestId: Int, onBack: () -> Unit) {
    var a by remember { mutableStateOf<JSONObject?>(null) }
    var health by remember { mutableStateOf<JSONObject?>(null) }
    var messages by remember { mutableStateOf<JSONArray?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var text by remember { mutableStateOf("") }
    var seenAt by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }
    // The chat has its own error line: a rejected message (BR045) must not wipe the thread view
    // or the draft the donor was typing.
    var chatError by remember { mutableStateOf<String?>(null) }
    // Pre-accept readiness and how the donor will travel. Both local, both the donor's choice.
    var readyWeight by remember { mutableStateOf(false) }
    var readyFood by remember { mutableStateOf(false) }
    var readyWell by remember { mutableStateOf(false) }
    var needsRide by remember { mutableStateOf<Boolean?>(null) }
    var sharePin by remember { mutableStateOf(false) }
    // The two actions that used to be missing from this screen, and their honest states.
    var warn by remember { mutableStateOf<String?>(null) }
    var callAsked by remember { mutableStateOf(false) }
    var sharingPin by remember { mutableStateOf(false) }
    var confirmCancel by remember { mutableStateOf(false) }
    var cancelling by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val lang = LocalAppLang.current

    suspend fun load() {
        try {
            val fresh = Api.alert(requestId)
            val h = Api.canIDonate(requestId)
            val m = Api.messages(requestId)
            if (fresh.toString() != a?.toString()) a = fresh
            if (h.toString() != health?.toString()) health = h
            if (m.toString() != messages?.toString()) messages = m
            seenAt = clockNow()
            error = null
        } catch (e: Exception) {
            if (e is Api.Failure && e.status == 401) { onBack(); return }
            error = authErrorText(e, lang)
        }
    }

    LaunchedEffect(reload) {
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            load()
            runCatching { Api.markSeen(requestId) }
        }
    }
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(POLL_SECONDS * 1000L)
            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { load() }
        }
    }

    // One place that sends the pickup pin, so the pre-accept tick and the button after acceptance
    // cannot disagree. A missing fix is a sentence, never a silent no-op.
    fun sharePinNow() {
        val act = context as? Activity
        sharingPin = true
        warn = null
        if (act == null) {
            warn = text(lang, K.SharePinNoFix)
            sharingPin = false
            return
        }
        LocationReporter.requestFreshFix(act) { fix ->
            if (fix == null) {
                warn = text(lang, K.SharePinNoFix)
                sharingPin = false
            } else {
                Thread {
                    try {
                        Api.shareLocation(requestId, fix.first, fix.second)
                        note = text(lang, K.SharePinShared)
                        reload++
                    } catch (e: Exception) {
                        error = authErrorText(e, lang)
                    } finally {
                        sharingPin = false
                    }
                }.start()
            }
        }
    }

    // I cannot come anymore. The server promotes a backup donor or reopens the search, and the
    // screen reloads to show the copy the donor now sees (declined, with the reason in words).
    fun cancelNow() {
        cancelling = true
        confirmCancel = false
        Thread {
            try {
                val r = Api.cancelMission(requestId)
                note = if (r.optBoolean("promoted")) {
                    text(lang, K.CancelPromotedNote)
                } else {
                    text(lang, K.CancelledNote)
                }
                reload++
            } catch (e: Exception) {
                error = authErrorText(e, lang)
            } finally {
                cancelling = false
            }
        }.start()
    }

    // the system back button must go back to the list, not out of the app
    BackHandler { onBack() }

    val data = a
    if (data == null) {
        Centered(text = if (error == null) text(lang, K.OpeningRequest) else error!!)
        return
    }

    val response = data.optString("response")
    val status = data.optString("mission_status")
    val accepted = response == "accepted" || response == "backup"

    Page {
        TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
            Text(
                text(lang, K.BackToRequests), color = Muted,
                fontFamily = LocalBodyFamily.current, fontSize = 13.sp
            )
        }

        Text(
            data.optString("hospital"),
            fontFamily = LocalHeadingFamily.current, fontSize = 24.sp, fontWeight = FontWeight.Bold,
            color = Obsidian
        )
        Text(
            text(
                lang, K.AlertHeaderLine,
                data.optString("address"),
                data.optString("distance_km"),
                urgencyLabel(data.optString("urgency"), lang),
                prettyDate(data.txt("needed_by"))
            ),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )

        // What is needed, how it arrived, and how fast. The component is a blood bank word, not a
        // badge for show: a platelet request is a different donation from a whole-blood one.
        val urgency = data.optString("urgency")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Pill(
                urgencyLabel(urgency, lang),
                when (urgency) {
                    "emergency" -> Crimson
                    "urgent" -> OchreSoft
                    else -> Stone
                },
                when (urgency) {
                    "emergency" -> Paper
                    "urgent" -> Ochre
                    else -> Muted
                }
            )
            Pill(componentLabel(data.optString("component"), lang), Stone, Obsidian)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            Pill(requestModeLabel(data.optString("request_mode"), lang), Stone, Obsidian)
        }
        Freshness(seenAt, POLL_SECONDS, onRefresh = { reload++ })
        ErrorLine(error)
        Note(note)
        Note(warn, "warn")

        // ---- decide
        val requestStatus = data.optString("request_status")
        val closed = requestStatus !in listOf("open", "searching") && response == "pending"
        if (closed) {
            // A closed request with a pending answer is a dead end on the web donor view too. Say so
            // instead of offering a button the server will refuse.
            StoneCard(colour = OchreSoft) {
                Text(
                    text(lang, K.RequestClosedTitle),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.Bold,
                    fontSize = 18.sp, color = Ochre
                )
                Text(
                    text(lang, K.RequestClosedBody),
                    color = InkSoft, fontFamily = LocalBodyFamily.current,
                    fontSize = 14.sp, lineHeight = 20.sp
                )
                Text(
                    text(lang, K.ClosedExplain),
                    color = Muted, fontFamily = LocalBodyFamily.current,
                    fontSize = 12.sp, lineHeight = 17.sp
                )
            }
        } else if (response == "pending") {
            val blocked = health?.optString("verdict") != "can_donate"
            val filled = data.optString("request_status") == "filled"
            val distanceKm = data.optString("distance_km").toDoubleOrNull()
            val escorted = needsRide ?: ((distanceKm ?: 0.0) > 3.0)
            val ready = readyWeight && readyFood && readyWell
            StoneCard {
                Text(
                    if (filled) text(lang, K.DecideEnough) else text(lang, K.DecideAsk),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 18.sp, color = Obsidian
                )
                if (filled) {
                    Text(
                        text(lang, K.Covered),
                        color = Muted, fontFamily = LocalBodyFamily.current,
                        fontSize = 14.sp, lineHeight = 20.sp
                    )
                }
                Text(
                    when (health?.optString("verdict")) {
                        "can_donate" -> text(lang, K.CanDonateToday)
                        "wait" -> text(lang, K.HealthWait)
                        "cannot" -> text(lang, K.SpeakToDoctor)
                        else -> text(lang, K.HealthPendingMessage)
                    },
                    color = if (blocked) Ochre else Emerald,
                    fontFamily = LocalBodyFamily.current, fontSize = 14.sp, fontWeight = FontWeight.SemiBold
                )
                Text(
                    text(
                        lang, K.GiveAt,
                        componentLabel(data.optString("component"), lang).lowercase(),
                        data.optString("hospital")
                    ),
                    color = Muted, fontFamily = LocalBodyFamily.current,
                    fontSize = 14.sp, lineHeight = 20.sp
                )

                // A short readiness check about today, not a second questionnaire about the past:
                // the health verdict above already covers the medical history.
                Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))
                Text(
                    text(lang, K.BeforeYes),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 15.sp, color = Obsidian
                )
                Text(
                    text(lang, K.ThreeTicks),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    lineHeight = 19.sp
                )
                CheckRow(text(lang, K.ReadyWell), readyWell) { readyWell = it }
                CheckRow(text(lang, K.ReadyFood), readyFood) { readyFood = it }
                CheckRow(text(lang, K.ReadyWeight), readyWeight) { readyWeight = it }

                Text(
                    text(lang, K.HowGetThere),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 15.sp, color = Obsidian
                )
                SegmentedPillTrack(
                    options = listOf(
                        PillOption("escort", text(lang, K.EscortedRide)),
                        PillOption("self", text(lang, K.SelfTravel))
                    ),
                    selected = if (escorted) "escort" else "self",
                    onSelect = { choice ->
                        if (choice == "escort") {
                            needsRide = true
                            // A fix is only needed if they also choose to share the pin.
                            (context as? Activity)?.let { LocationReporter.startForDonor(it) }
                        } else {
                            needsRide = false
                            sharePin = false
                        }
                    }
                )
                Text(
                    if (escorted) text(lang, K.EscortExplain) else text(lang, K.SelfExplain),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    lineHeight = 19.sp
                )

                if (escorted) {
                    CheckRow(
                        text(lang, K.SharePin),
                        sharePin
                    ) { on ->
                        sharePin = on
                        if (on) (context as? Activity)?.let { LocationReporter.startForDonor(it) }
                    }
                    if (sharePin && LocationReporter.latest.value == null) {
                        Text(
                            text(lang, K.WaitingFix),
                            color = Ochre, fontFamily = LocalBodyFamily.current,
                            fontSize = 12.sp, lineHeight = 17.sp
                        )
                    }
                }

                PrimaryCrimsonButton(
                    if (filled) text(lang, K.BackupList) else text(lang, K.CanDonate),
                    enabled = !blocked && ready
                ) {
                    Thread {
                        try {
                            val fix = if (escorted && sharePin) LocationReporter.latest.value else null
                            // A ticked pin with no fix is a sentence, not a silent drop: the rider
                            // would otherwise arrive with only the area to go on.
                            warn = if (escorted && sharePin && fix == null) text(lang, K.SharePinNoFix) else null
                            Api.accept(
                                requestId,
                                needsRide = escorted,
                                pickupConsent = fix != null,
                                lat = fix?.first,
                                lng = fix?.second
                            )
                            note = if (filled) text(lang, K.BackupNote) else text(lang, K.Accepted)
                            reload++
                        } catch (e: Exception) {
                            error = authErrorText(e, lang)
                        }
                    }.start()
                }
                SecondaryTonalButton(text(lang, K.NotThisTime)) {
                    Thread {
                        try {
                            Api.decline(requestId)
                            reload++
                        } catch (e: Exception) {
                            error = authErrorText(e, lang)
                        }
                    }.start()
                }
                Text(
                    when {
                        blocked -> text(lang, K.BlockedNote)
                        !ready -> text(lang, K.TickAllNote)
                        else -> text(lang, K.SayYesNote)
                    },
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                    lineHeight = 17.sp
                )
            }
        }

        // ---- the journey, in order, with this donor's position in it
        if (accepted) {
            val steps = when (status) {
                "reserved" -> 0
                "en_route" -> if (data.txt("pickup_at").isBlank()) 1 else 2
                "at_hospital" -> 3
                "resting" -> 4
                "returning" -> 5
                "completed" -> 6
                else -> 0
            }
            StoneCard {
                Text(
                    text(lang, K.WhereUpTo),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 17.sp, color = Obsidian
                )
                JourneyStep(
                    text(lang, K.StepRider),
                    data.txt("rider_card").ifBlank { text(lang, K.StepRiderFallback) },
                    if (steps > 0) "done" else "now"
                )
                JourneyStep(
                    text(lang, K.StepCollect),
                    text(lang, K.StepCollectText),
                    if (steps > 1) "done" else if (steps == 1) "now" else "todo"
                )
                JourneyStep(
                    text(lang, K.StepArrive),
                    text(lang, K.StepArriveText),
                    if (steps > 3) "done" else if (steps >= 2) "now" else "todo"
                )
                JourneyStep(
                    text(lang, K.StepRest),
                    text(lang, K.StepRestText),
                    if (steps > 4) "done" else if (steps == 4) "now" else "todo"
                )
                JourneyStep(
                    text(lang, K.StepHome),
                    text(lang, K.StepHomeText),
                    if (steps > 5) "done" else if (steps == 5) "now" else "todo",
                    last = true
                )
            }

            // ---- the two things a donor can still do while the trip is theirs: share the pickup
            // pin on purpose, or leave before the rider sets off. Both close at pickup.
            val pickupConfirmed = data.txt("pickup_at").isNotBlank()
            val beforePickup = status in listOf("reserved", "en_route") && !pickupConfirmed
            if (beforePickup) {
                StoneCard {
                    Text(
                        text(lang, K.SharePinTitle),
                        fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                        fontSize = 17.sp, color = Obsidian
                    )
                    Text(
                        text(lang, K.SharePinBody),
                        color = Muted, fontFamily = LocalBodyFamily.current,
                        fontSize = 13.sp, lineHeight = 19.sp
                    )
                    SecondaryTonalButton(
                        text(lang, K.SharePickupPin),
                        enabled = !sharingPin
                    ) { sharePinNow() }
                    Text(
                        text(lang, K.SharePinOnlyBeforePickup),
                        color = Muted, fontFamily = LocalBodyFamily.current,
                        fontSize = 12.sp, lineHeight = 17.sp
                    )

                    Box(Modifier.fillMaxWidth().height(1.dp).background(Hairline))

                    if (!confirmCancel) {
                        SecondaryTonalButton(
                            text(lang, K.CancelMission),
                            enabled = !cancelling
                        ) { confirmCancel = true }
                        Text(
                            text(lang, K.CancelOnlyBeforePickup),
                            color = Muted, fontFamily = LocalBodyFamily.current,
                            fontSize = 12.sp, lineHeight = 17.sp
                        )
                    } else {
                        // Two presses, because a donor leaving is a person not covered. The second
                        // press is the one that calls the server.
                        Note(text(lang, K.CancelAsk), "warn")
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            PrimaryCrimsonButton(
                                text(lang, K.CancelYes),
                                modifier = Modifier.weight(1f),
                                enabled = !cancelling
                            ) { cancelNow() }
                            SecondaryTonalButton(
                                text(lang, K.CancelKeep),
                                modifier = Modifier.weight(1f),
                                enabled = !cancelling
                            ) { confirmCancel = false }
                        }
                    }
                }
            }

            // ---- the donor's own codes, inside the obsidian card, in the largest type on the
            // screen. Each one is only meaningful at one moment, so each appears only then.
            val pickupCode = data.txt("pickup_code")
            val arrivalCode = data.txt("arrival_code")
            val dropoffCode = data.txt("dropoff_code")
            val showPickup = pickupCode.isNotBlank() && status == "en_route" && data.txt("pickup_at").isBlank()
            val showArrival = arrivalCode.isNotBlank() && status in listOf("reserved", "en_route", "at_hospital")
            val showDropoff = dropoffCode.isNotBlank() && status == "returning"
            if (showPickup) {
                DonorCodeCard(
                    title = text(lang, K.PickupCode),
                    code = pickupCode,
                    hint = text(lang, K.PickupHint)
                )
            }
            if (showArrival) {
                DonorCodeCard(
                    title = text(lang, K.ArrivalCode),
                    code = arrivalCode,
                    hint = text(lang, K.ArrivalHint)
                )
            }
            if (showDropoff) {
                DonorCodeCard(
                    title = text(lang, K.DropoffCode),
                    code = dropoffCode,
                    hint = text(lang, K.DropoffHint)
                )
            }
            if (showPickup || showArrival || showDropoff) {
                Text(
                    text(lang, K.CodesOnlyHere),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                    lineHeight = 17.sp
                )
            }

            if (status == "resting") {
                // The database owns the twenty minutes (BR030). donated_at + rest_minutes is the
                // real end; rest_minutes_left is the server's rounded answer, used as a fallback.
                val restEnd = parseApiTime(data.txt("donated_at"))
                    ?.plus(data.optInt("rest_minutes", 20) * 60_000L)
                val seconds = RememberSecondsLeft(restEnd, data.optInt("rest_minutes_left", 0) * 60)
                DarkCard {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                if (seconds > 0) text(lang, K.MandatoryRest) else text(lang, K.RestFinished),
                                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                                fontSize = 18.sp,
                                color = if (seconds > 0) Paper else EmeraldOnDark
                            )
                            Text(
                                if (seconds > 0) text(lang, K.RestBody) else text(lang, K.RestDoneBody),
                                color = DarkMuted, fontFamily = LocalBodyFamily.current,
                                fontSize = 13.sp, lineHeight = 19.sp
                            )
                        }
                        Text(
                            mmss(seconds),
                            style = mono(32, FontWeight.Bold, if (seconds > 0) Paper else EmeraldOnDark)
                        )
                    }
                }
            }

            // ---- the map: the blood bank, and the rider while their phone has a position
            val hLat = data.txt("hospital_lat").toDoubleOrNull()
            val hLng = data.txt("hospital_lng").toDoubleOrNull()
            val rLat = data.txt("rider_lat").toDoubleOrNull()
            val rLng = data.txt("rider_lng").toDoubleOrNull()
            if (status != "completed" && hLat != null && hLng != null) {
                Section(
                    text(lang, K.TheMap),
                    if (rLat != null && rLng != null) text(lang, K.MapExplainRider)
                    else text(lang, K.MapExplainNoRider)
                )
                // The WebView map draws Latin pin labels only: Canvas/WebGL cannot shape Bengali
                // conjuncts there yet, so the two pins stay "Blood bank" and "Your rider".
                MapView(hLat, hLng, rLat, rLng, riderLabel = "Your rider")
                // A donor who travels on their own gets the same one tap to the blood bank, and so
                // does anyone standing at the counter wondering where the entrance is.
                val selfTravel = data.optString("travel_mode") == "self"
                val bloodBank = hospitalNavTarget(hLat, hLng, data.optString("hospital"))
                if (bloodBank != null && (selfTravel || status in listOf("at_hospital", "resting"))) {
                    SecondaryTonalButton(text(lang, K.DirectionsToHospital)) {
                        openGoogleNavigation(context, bloodBank)
                    }
                    Text(
                        text(lang, K.DirectionsExplain, data.optString("hospital")),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                        lineHeight = 17.sp
                    )
                }
            }

            if (data.txt("return_fare").isNotBlank()) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Pill(
                        text(lang, K.ReturnFarePill, data.txt("return_fare")),
                        Stone, Obsidian, numeric = true
                    )
                    Text(
                        text(lang, K.ReturnFareExplain),
                        color = Muted, fontFamily = LocalBodyFamily.current,
                        fontSize = 13.sp, lineHeight = 19.sp
                    )
                }
            }
        }
        if (response == "declined") {
            Empty(
                text(lang, K.DeclinedTitle),
                text(lang, K.DeclinedBody)
            )
        }
        if (response == "backup") {
            Note(text(lang, K.BackupNote), "ok")
        }

        // ---- help, always in the same place, never louder than the main action
        StoneCard {
            Text(
                text(lang, K.HelpTitle),
                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                fontSize = 15.sp, color = Obsidian
            )
            Text(
                text(lang, K.HelpBody),
                color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                lineHeight = 19.sp
            )
            SecondaryTonalButton(
                if (callAsked) text(lang, K.CallMeSent) else text(lang, K.CallMe),
                enabled = !callAsked
            ) {
                // The one direct line to a person. It must put a task on the ops desk, not just
                // print a promise: this button is why the ops "calls to make" list exists.
                Thread {
                    try {
                        Api.callMe(requestId)
                        callAsked = true
                        note = text(lang, K.CallMeNote)
                        warn = null
                    } catch (e: Exception) {
                        error = authErrorText(e, lang)
                    }
                }.start()
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                listOf(
                    "pressure" to K.ReportPressure,
                    "spam" to K.ReportSpam,
                    "offensive" to K.ReportRude
                ).forEach { (key, label) ->
                    ReportChip(text(lang, label), text(lang, K.ReportPrefix), Modifier.weight(1f)) {
                        Thread {
                            try {
                                Api.report(requestId, key)
                                note = text(lang, K.ReportRecorded)
                            } catch (e: Exception) {
                                error = authErrorText(e, lang)
                            }
                        }.start()
                    }
                }
            }
        }

        // ---- the thread, only once there is someone to talk to
        StoneCard {
            Text(
                text(lang, K.MessagesTitle),
                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                fontSize = 17.sp, color = Obsidian
            )
            Text(
                text(lang, K.MessagesExplain),
                color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                lineHeight = 19.sp
            )
            if (!accepted) {
                Text(
                    text(lang, K.MessagesLocked),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                )
            } else {
                val list = messages
                if (list == null || list.length() == 0) {
                    Text(
                        text(lang, K.MessagesEmpty),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                    )
                } else {
                    for (i in 0 until list.length()) {
                        val m = list.getJSONObject(i)
                        val mine = m.optString("from_role") == "donor"
                        Surface(
                            color = if (mine) EmeraldSoft else InputBg,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                                Text(
                                    if (mine) text(lang, K.YouLabel) else text(lang, K.FamilyLabel),
                                    color = if (mine) Emerald else Muted,
                                    fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium
                                )
                                Text(
                                    m.optString("body"),
                                    color = Obsidian, fontFamily = LocalBodyFamily.current,
                                    fontSize = 14.sp, lineHeight = 20.sp
                                )
                            }
                        }
                    }
                }
                // BR045: a number in a masked message is refused by the server. The sentence it
                // sends is shown here, under the box, and the draft stays where it was.
                if (chatError != null) Note(chatError, "warn")
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TonalTextField(
                        value = text,
                        onValueChange = { text = it },
                        label = text(lang, K.MessageHint),
                        modifier = Modifier.weight(1f)
                    )
                    PrimaryObsidianButton(
                        text(lang, K.Send),
                        modifier = Modifier.width(84.dp),
                        enabled = text.trim().isNotEmpty()
                    ) {
                        val body = text.trim()
                        if (body.isEmpty()) return@PrimaryObsidianButton
                        Thread {
                            try {
                                Api.sendMessage(requestId, body)
                                text = ""
                                chatError = null
                                reload++
                            } catch (e: Exception) {
                                // Keep the thread and the draft; only the send failed.
                                chatError = when (e) {
                                    is Api.Failure -> authErrorText(e, lang)
                                    else -> e.message ?: text(lang, K.MessageNotSent)
                                }
                            }
                        }.start()
                    }
                }
            }
        }
    }
}

/** A compact tonal pill for the three report reasons. Same shape as every other control. */
@Composable
private fun ReportChip(reason: String, prefix: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Surface(
        color = Paper,
        shape = RoundedCornerShape(999.dp),
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
        onClick = onClick,
        modifier = modifier.height(40.dp)
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.fillMaxSize()) {
            Text(
                "$prefix $reason",
                color = Obsidian,
                fontFamily = LocalBodyFamily.current,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1
            )
        }
    }
}
