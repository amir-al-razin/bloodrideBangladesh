package bd.bloodride.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Face
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** The donor's app. One question per screen: is there anything for me to do, and what is it. */

private const val POLL_SECONDS = 15

/** JSON gives us the four letters 'null' as a string when a column is empty; treat it as empty. */
private fun JSONObject.txt(key: String): String = optString(key, "").let { if (it == "null") "" else it }

/** 2026-12-05T18:34:00+06:00 -> "5 Dec, 18:34": a person should not have to read ISO. */
private fun prettyDate(iso: String): String = runCatching {
    val d = java.time.OffsetDateTime.parse(iso)
    d.format(java.time.format.DateTimeFormatter.ofPattern("d MMM, HH:mm", Locale.UK))
}.getOrElse { iso.take(16) }

private fun clock(): String = SimpleDateFormat("HH:mm:ss", Locale.UK).format(Date())

@Composable
fun DonorApp(startAt: String? = null, onSignedOut: () -> Unit) {
    var open by remember { mutableStateOf(startAt?.removePrefix("alert:")?.toIntOrNull()) }
    if (open != null) AlertScreen(open!!, onBack = { open = null })
    else DonorHome(onSignOut = onSignedOut, onOpen = { open = it })
}

@Composable
private fun DonorHome(onSignOut: () -> Unit, onOpen: (Int) -> Unit) {
    var profile by remember { mutableStateOf<JSONObject?>(null) }
    var alerts by remember { mutableStateOf<JSONArray?>(null) }
    var circles by remember { mutableStateOf<JSONArray?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var reload by remember { mutableStateOf(0) }
    var selectedTab by remember { mutableStateOf(0) }

    suspend fun load() = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        try {
            val p = Api.donorProfile()
            val a = Api.myAlerts()
            if (circles == null) runCatching { circles = Api.communities() }
            if (p.toString() != profile?.toString()) profile = p
            if (a.toString() != alerts?.toString()) alerts = a
            error = null
        } catch (e: Exception) {
            if (e is Api.Failure && e.status == 401) onSignOut() else error = e.message
        } finally {
            loading = false
        }
    }

    LaunchedEffect(reload) { load() }
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(POLL_SECONDS * 1000L)
            if (lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)) load()
        }
    }

    val p = profile
    val list = alerts
    var pending = 0
    var newestPending: Int? = null
    if (list != null) for (i in 0 until list.length()) {
        val a = list.getJSONObject(i)
        val stillOpen = a.optString("request_status") in listOf("open", "searching")
        if (a.optString("response") == "pending" && stillOpen) {
            pending++
            if (newestPending == null) newestPending = a.optInt("request_id")
        }
    }

    if (loading && p == null) { Centered(text = "Reading your record from BloodRide"); return }

    val available = p?.optBoolean("is_available", true) ?: true
    val communityName = p?.optString("community")?.takeIf { it.isNotBlank() && it != "null" }

    AppShell(
        title = "BloodRide",
        subtitle = p?.optString("full_name")?.takeIf { it.isNotBlank() && it != "null" } ?: "Donor",
        statusText = if (available) "Available" else "Paused",
        statusPositive = available,
        tabs = listOf(
            NavTab("Home", Icons.Rounded.Home),
            NavTab("Requests", Icons.Rounded.Notifications, badge = pending),
            NavTab("Circle", Icons.Rounded.Face),
            NavTab("Settings", Icons.Rounded.Settings)
        ),
        selectedTab = selectedTab,
        onSelectTab = { selectedTab = it },
        onRefresh = { reload++ }
    ) {
        ErrorLine(error)
        Note(note)

        when (selectedTab) {
            0 -> {
                // ---- Home tab: action banner + structured eligibility hero card + recent requests
                if (pending > 0 && newestPending != null) {
                    Card(colour = Color(0xFFFFF1F2)) {
                        Text(
                            if (pending == 1) "One request is waiting for you" else "$pending requests are waiting for you",
                            fontSize = 19.sp, fontWeight = FontWeight.Black, color = RedDeep
                        )
                        Text(
                            "Approved by a hospital blood bank near you. Open to view distance and answer.",
                            color = Color(0xFF52525B), fontSize = 13.sp, lineHeight = 18.sp
                        )
                        Primary(if (pending == 1) "See the request" else "Start with the newest", onClick = { onOpen(newestPending!!) })
                    }
                }

                if (p != null) {
                    Card {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Surface(
                                color = Red,
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.size(52.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text(p.optString("blood_group"), color = Color.White, fontWeight = FontWeight.Black, fontSize = 18.sp)
                                }
                            }
                            Column(Modifier.weight(1f)) {
                                Text(
                                    when (p.optString("health_verdict")) {
                                        "can_donate" -> "You can donate today"
                                        "wait" -> "Donate from ${p.optString("can_donate_from")}"
                                        "cannot" -> "Speak to the blood bank doctor"
                                        else -> "Health check pending"
                                    },
                                    fontWeight = FontWeight.Bold, fontSize = 16.sp,
                                    color = if (p.optString("health_verdict") == "can_donate") Green else Ink
                                )
                                Text(
                                    communityName ?: "No trusted circle joined yet",
                                    color = Grey, fontSize = 12.sp, maxLines = 1
                                )
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            StatTile(p.optInt("donations").toString(), "Donations")
                            StatTile("${p.optString("max_km")} km", "Radius")
                            StatTile(p.optInt("invites_joined").toString(), "Invited")
                        }

                        HorizontalDivider(color = Soft, thickness = 1.dp)
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.weight(1f)) {
                                Text("Receive nearby alerts", fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = Ink)
                                Text(
                                    if (available) "Up to ${p.optInt("alerts_per_week")} a week" else "Paused until you turn this back on",
                                    color = Grey, fontSize = 12.sp
                                )
                            }
                            Switch(
                                checked = available,
                                onCheckedChange = { next ->
                                    Thread {
                                        runCatching { Api.setAvailability(next) }.onFailure { error = it.message }
                                        reload++
                                    }.start()
                                },
                                colors = SwitchDefaults.colors(checkedTrackColor = Red, checkedThumbColor = Color.White)
                            )
                        }
                    }
                }

                if (list != null && list.length() > 0) {
                    Section("Recent requests", "Tap one to see where it got to.") {
                        TextButton(onClick = { selectedTab = 1 }) { Text("See all", color = Red, fontSize = 12.sp) }
                    }
                    val count = minOf(3, list.length())
                    for (i in 0 until count) {
                        val a = list.getJSONObject(i)
                        RequestRow(a) { onOpen(a.optInt("request_id")) }
                    }
                } else {
                    Empty("All quiet nearby", "When a hospital approves a request matching your blood group within your limits, it appears here.")
                }
            }

            1 -> {
                // ---- Requests tab: full list
                Section("Your requests", "Tap one to see where it got to.")
                if (list == null) {
                    Text("Loading…", color = Grey, fontSize = 13.sp)
                } else if (list.length() == 0) {
                    Empty("Nothing yet", "You have not been alerted for anything. When you are, it appears here and on your phone.")
                } else {
                    for (i in 0 until list.length()) {
                        val a = list.getJSONObject(i)
                        RequestRow(a) { onOpen(a.optInt("request_id")) }
                    }
                }
            }

            2 -> {
                // ---- Circle & Referrals tab
                val myCid = if (p != null && !p.isNull("community_id")) p.optInt("community_id") else null
                Card {
                    Text("Your trusted circle", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = Ink)
                    Text(
                        communityName ?: "Not in a circle yet",
                        fontWeight = FontWeight.Black, fontSize = 20.sp, color = if (communityName != null) Red else Grey
                    )
                    Text(
                        "Requests from your circle reach you first (Round 0) before the general distance search starts.",
                        color = Grey, fontSize = 12.sp, lineHeight = 17.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        StatTile((p?.optInt("invites_joined") ?: 0).toString(), "Friends joined")
                        StatTile((p?.optInt("donations") ?: 0).toString(), "Lives helped")
                    }
                }

                Section("Switch or join a circle", "Campus, blood club, or area communities.")
                val cList = circles
                if (cList == null || cList.length() == 0) {
                    Empty("Loading circles…", "Available campus and blood club circles will appear here.")
                } else {
                    for (i in 0 until cList.length()) {
                        val c = cList.getJSONObject(i)
                        val cid = c.optInt("community_id")
                        val joined = cid == myCid
                        Surface(
                            color = if (joined) Color(0xFFFFF1F2) else Color.White,
                            shape = RoundedCornerShape(16.dp),
                            tonalElevation = 1.dp,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(Modifier.padding(14.dp).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(c.optString("name"), fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = Ink)
                                    Text(c.optString("kind"), color = Grey, fontSize = 12.sp)
                                }
                                if (joined) {
                                    Pill("Joined", GreenSoft, Green)
                                } else {
                                    TextButton(onClick = {
                                        Thread {
                                            runCatching { Api.setCommunity(cid) }
                                                .onSuccess { note = "Joined ${c.optString("name")}." }
                                                .onFailure { error = it.message }
                                            reload++
                                        }.start()
                                    }) { Text("Join", color = Red, fontWeight = FontWeight.Bold) }
                                }
                            }
                        }
                    }
                }
            }

            else -> {
                // ---- Settings tab: limits + account
                if (p != null) {
                    LimitsCard(p) { reload++ }
                    Card {
                        Text("Your account", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                        Text("${p.optString("full_name")} · ${p.optString("blood_group")}", color = Ink, fontSize = 14.sp)
                        Text("Signed in as ${p.optString("phone")}", color = Grey, fontSize = 12.sp)
                        Secondary("Sign out", onClick = onSignOut)
                    }
                }
            }
        }

        Text(
            "Blood is always free. A donor never pays, and nobody is paid for blood.",
            color = Grey, fontSize = 11.sp, modifier = Modifier.padding(top = 8.dp)
        )
    }
}

@Composable
private fun RequestRow(a: JSONObject, onClick: () -> Unit) {
    val response = a.optString("response")
    Surface(color = Color.White, shape = RoundedCornerShape(16.dp), tonalElevation = 1.dp, onClick = onClick) {
        Row(Modifier.padding(16.dp).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(52.dp)) {
                Text(a.optString("blood_group"), fontWeight = FontWeight.Black, fontSize = 18.sp, color = Red)
            }
            Column(Modifier.weight(1f)) {
                Text(a.optString("hospital"), fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                Text(
                    "${a.optString("distance_km")} km · ${a.optString("urgency")}",
                    color = Grey, fontSize = 12.sp
                )
            }
            Pill(
                when (response) {
                    "pending" -> "Needs you"
                    "accepted" -> "You said yes"
                    "backup" -> "Backup"
                    "declined" -> "You said no"
                    else -> response
                },
                if (response == "pending") Red else Soft,
                if (response == "pending") Color.White else Grey
            )
            Spacer(Modifier.width(6.dp))
            Chevron()
        }
    }
}

/** The donor's own limits. The search obeys them; this card only writes them down. */
@Composable
private fun LimitsCard(p: JSONObject, onSaved: () -> Unit) {
    var quiet by remember { mutableStateOf(p.optString("quiet_hours").takeIf { it != "null" } ?: "") }
    var km by remember { mutableStateOf(p.optString("max_km", "15")) }
    var perWeek by remember { mutableStateOf(p.optInt("alerts_per_week", 6).toString()) }
    var note by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    Card(colour = Soft) {
        Text("How often we may ask", fontWeight = FontWeight.Bold, fontSize = 15.sp)
        Text(
            "These are your limits, not ours. We cannot alert you more often, further away, or during " +
                "your quiet hours. A true emergency is the only exception, and it is marked as one.",
            color = Grey, fontSize = 12.sp, lineHeight = 17.sp
        )
        OutlinedTextField(
            value = quiet, onValueChange = { quiet = it }, singleLine = true,
            label = { Text("Quiet hours, for example 22:00-07:00") },
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(
                value = km, onValueChange = { km = it.filter { c -> c.isDigit() || c == '.' } },
                singleLine = true, label = { Text("km") }, modifier = Modifier.weight(1f)
            )
            OutlinedTextField(
                value = perWeek, onValueChange = { perWeek = it.filter { c -> c.isDigit() }.take(2) },
                singleLine = true, label = { Text("alerts a week") }, modifier = Modifier.weight(1f)
            )
        }
        Primary("Save my limits", enabled = !busy) {
            busy = true; note = null
            Thread {
                try {
                    Api.setLimits(quiet.trim(), km.toDoubleOrNull() ?: 15.0, perWeek.toIntOrNull() ?: 6)
                    note = "Saved."
                    onSaved()
                } catch (e: Exception) {
                    note = e.message
                } finally {
                    busy = false
                }
            }.start()
        }
        if (note != null) Text(note!!, color = Grey, fontSize = 12.sp)
    }
}

// ---------------------------------------------------------------------------
// One request, and the whole journey in order. This screen is where a donor
// should be able to answer "what happens now" without asking anyone.
// ---------------------------------------------------------------------------

@Composable
private fun AlertScreen(requestId: Int, onBack: () -> Unit) {
    var a by remember { mutableStateOf<JSONObject?>(null) }
    var health by remember { mutableStateOf<JSONObject?>(null) }
    var messages by remember { mutableStateOf<JSONArray?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var text by remember { mutableStateOf("") }
    var seenAt by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }

    suspend fun load() {
        try {
            val fresh = Api.alert(requestId)
            val h = Api.canIDonate(requestId)
            val m = Api.messages(requestId)
            if (fresh.toString() != a?.toString()) a = fresh
            if (h.toString() != health?.toString()) health = h
            if (m.toString() != messages?.toString()) messages = m
            seenAt = clock()
            error = null
        } catch (e: Exception) {
            if (e is Api.Failure && e.status == 401) { onBack(); return }
            error = e.message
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

    // the system back button must go back to the list, not out of the app
    BackHandler { onBack() }

    val data = a
    if (data == null) {
        Centered(text = if (error == null) "Opening the request" else error!!)
        return
    }

    val response = data.optString("response")
    val status = data.optString("mission_status")
    val accepted = response == "accepted" || response == "backup"

    Page {
        TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
            Text("← Back to my requests", color = Grey, fontSize = 13.sp)
        }

        Text(data.optString("hospital"), fontSize = 24.sp, fontWeight = FontWeight.Black, color = Ink)
        Text(
            "${data.optString("address")} · ${data.optString("distance_km")} km from you · " +
                "${data.optString("urgency")}, needed by " + prettyDate(data.txt("needed_by")),
            color = Grey, fontSize = 12.sp, lineHeight = 17.sp
        )
        Freshness(seenAt, POLL_SECONDS, onRefresh = { reload++ })
        ErrorLine(error)
        Note(note)

        // ---- decide
        if (response == "pending") {
            val blocked = health?.optString("verdict") != "can_donate"
            val filled = data.optString("request_status") == "filled"
            Card {
                Text(
                    if (filled) "Enough donors said yes" else "Can you donate this one?",
                    fontWeight = FontWeight.Bold, fontSize = 17.sp
                )
                if (filled) {
                    Text(
                        "This request is covered. If you still say yes you join the backup list, and we call you " +
                            "only if the first donor cannot come.",
                        color = Grey, fontSize = 13.sp, lineHeight = 18.sp
                    )
                }
                Text(
                    health?.optString("message") ?: "Checking your health status",
                    color = if (blocked) Amber else Green, fontSize = 13.sp, fontWeight = FontWeight.SemiBold
                )
                Text(
                    "You would be giving one bag (450 ml) at ${data.optString("hospital")}. " +
                        "A rider collects you, waits, and takes you home. Allow about two hours in total.",
                    color = Grey, fontSize = 13.sp, lineHeight = 18.sp
                )
                Primary(if (filled) "Put me on the backup list" else "I can donate", enabled = !blocked) {
                    Thread {
                        try {
                            note = Api.accept(requestId).optString("message")
                            reload++
                        } catch (e: Exception) {
                            error = e.message
                        }
                    }.start()
                }
                Secondary("Not this time") {
                    Thread {
                        try {
                            Api.decline(requestId)
                            reload++
                        } catch (e: Exception) {
                            error = e.message
                        }
                    }.start()
                }
                Text(
                    if (blocked) "The blood bank decides on the day; this check exists so you do not travel for nothing."
                    else "If you say yes, please go. A family is counting on it.",
                    color = Grey, fontSize = 11.sp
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
            Card {
                Text("Where this is up to", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                JourneyStep("A rider is assigned", data.txt("rider_card").ifBlank { "We are finding one for you" }, if (steps > 0) "done" else "now")
                JourneyStep("They collect you", "You give them four digits before you get on", if (steps > 1) "done" else if (steps == 1) "now" else "todo")
                JourneyStep("You arrive and donate", "Show the counter the code below", if (steps > 3) "done" else if (steps >= 2) "now" else "todo")
                JourneyStep("Twenty minutes of rest", "Juice, biscuits, and a chair", if (steps > 4) "done" else if (steps == 4) "now" else "todo")
                JourneyStep("Home again, trip closed", "The ride home is booked for you", if (steps > 5) "done" else if (steps == 5) "now" else "todo", last = true)
            }

            if (steps in 2..3) {
                BigCode("Show this at the blood bank counter", data.txt("arrival_code"))
                Text(
                    "The counter types it in, and that is how the hospital knows you are the donor we promised.",
                    color = Grey, fontSize = 12.sp
                )
            }

            if (status == "resting") {
                val left = data.optInt("rest_minutes_left", 0)
                Card(if (left > 0) Color.White else GreenSoft) {
                    Text(
                        if (left > 0) "$left minutes of rest to go" else "Rest finished",
                        fontWeight = FontWeight.Black, fontSize = 20.sp,
                        color = if (left > 0) Ink else Green
                    )
                    Text(
                        if (left > 0) "Stay seated and drink something. The ride home unlocks by itself when the twenty minutes are up."
                        else "Your rider can take you home now.",
                        color = Grey, fontSize = 13.sp, lineHeight = 18.sp
                    )
                }
            }

            // ---- the map: the blood bank, and the rider while their phone has a position
            val hLat = data.txt("hospital_lat").toDoubleOrNull()
            val hLng = data.txt("hospital_lng").toDoubleOrNull()
            val rLat = data.txt("rider_lat").toDoubleOrNull()
            val rLng = data.txt("rider_lng").toDoubleOrNull()
            if (status != "completed" && hLat != null && hLng != null) {
                Section(
                    "The map",
                    if (rLat != null && rLng != null) "The red dot is the blood bank. The black dot is your rider, as of their phone's last position."
                    else "The blood bank. Your rider's dot appears once their phone reports a position during the trip."
                )
                MapView(hLat, hLng, rLat, rLng, riderLabel = "Your rider")
            }

            if (data.txt("return_fare").isNotBlank()) {
                Text("The ride home is booked: Tk ${data.txt("return_fare")}, paid by the family. You pay nothing.",
                    color = Grey, fontSize = 12.sp)
            }
        }
        if (response == "declined") {
            Empty("You said not this time", "Nothing else happens. Thank you for answering; we will not ask twice about this request.")
        }
        if (response == "backup") {
            Note("You are on the backup list. If the first donor cannot come, we call you.", "ok")
        }

        // ---- help, always in the same place, never louder than the main action
        Card(colour = Soft) {
            Text("Something wrong, or a question?", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            Text(
                "One press asks our team to ring you. Nobody gets your number from this; we make the call.",
                color = Grey, fontSize = 12.sp, lineHeight = 17.sp
            )
            Secondary("Ask BloodRide to call me") {
                Thread {
                    try {
                        note = Api.callMe(requestId).optString("message")
                    } catch (e: Exception) {
                        error = e.message
                    }
                }.start()
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("pressure" to "Pressure", "spam" to "Spam", "offensive" to "Rude").forEach { (key, label) ->
                    OutlinedButton(
                        onClick = {
                            Thread {
                                try {
                                    Api.report(requestId, key)
                                    note = "Recorded. Nobody is told who reported."
                                } catch (e: Exception) {
                                    error = e.message
                                }
                            }.start()
                        },
                        shape = RoundedCornerShape(12.dp)
                    ) { Text("Report $label", fontSize = 11.sp) }
                }
            }
        }

        // ---- the thread, only once there is someone to talk to
        Card {
            Text("Messages with the family", fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Text(
                "No phone numbers, either way. The thread closes when the donation is done.",
                color = Grey, fontSize = 12.sp
            )
            if (!accepted) {
                Text("Opens when you say yes to this request.", color = Grey, fontSize = 12.sp)
            } else {
                val list = messages
                if (list == null || list.length() == 0) {
                    Text("Nothing yet. You could say you are on your way.", color = Grey, fontSize = 12.sp)
                } else {
                    for (i in 0 until list.length()) {
                        val m = list.getJSONObject(i)
                        val mine = m.optString("from_role") == "donor"
                        Surface(
                            color = if (mine) GreenSoft else Soft,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(Modifier.padding(10.dp)) {
                                Text(if (mine) "You" else "The family", color = Grey, fontSize = 10.sp)
                                Text(m.optString("body"), fontSize = 13.sp)
                            }
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = text, onValueChange = { text = it }, singleLine = true,
                        label = { Text("On my way, five minutes") }, modifier = Modifier.weight(1f)
                    )
                    Button(
                        onClick = {
                            val body = text.trim()
                            if (body.isEmpty()) return@Button
                            Thread {
                                try {
                                    Api.sendMessage(requestId, body)
                                    text = ""
                                    reload++
                                } catch (e: Exception) {
                                    error = e.message
                                }
                            }.start()
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Ink),
                        shape = RoundedCornerShape(12.dp)
                    ) { Text("Send") }
                }
            }
        }
    }
}
