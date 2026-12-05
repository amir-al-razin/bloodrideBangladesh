package bd.bloodride.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import org.json.JSONArray
import org.json.JSONObject

/**
 * The donor's app. Home shows the one thing a donor needs before anything else: can I give today.
 * The alert screen is the only place with a decision on it, and the decision is refused by the
 * server if the health gate says no.
 */

@Composable
fun DonorApp(onSignedOut: () -> Unit) {
    var screen by remember { mutableStateOf("home") }
    var openRequest by remember { mutableStateOf<Int?>(null) }

    when {
        screen == "alert" && openRequest != null ->
            AlertScreen(openRequest!!, onBack = { screen = "home"; openRequest = null })
        else -> DonorHome(onSignOut = onSignedOut, onOpen = { openRequest = it; screen = "alert" })
    }
}

@Composable
private fun DonorHome(onSignOut: () -> Unit, onOpen: (Int) -> Unit) {
    var profile by remember { mutableStateOf<JSONObject?>(null) }
    var alerts by remember { mutableStateOf<JSONArray?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var tick by remember { mutableStateOf(0) }

    LaunchedEffect(tick) {
        Thread {
            try {
                profile = Api.donorProfile()
                alerts = Api.myAlerts()
                error = null
            } catch (e: Exception) {
                if (e is Api.Failure && e.status == 401) onSignOut() else error = e.message
            }
            tick = tick // no-op, keeps the state read
        }.start()
    }
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(8000)
            runCatching { alerts = Api.myAlerts() }
        }
    }

    val p = profile
    Column(
        Modifier.fillMaxSize().background(Soft).verticalScroll(rememberScrollState()).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Header("BloodRide", p?.optString("community")?.takeIf { it.isNotBlank() } ?: "Donor", onSignOut)
        ErrorLine(error)

        if (p != null) {
            val verdict = p.optString("health_verdict", "")
            val when_ = p.optString("can_donate_from", "")
            val headline = when (verdict) {
                "can_donate" -> "You can donate today"
                "wait" -> "You can donate from $when_"
                "cannot" -> "Please talk to the blood bank doctor"
                else -> "Answer the health questions on the website"
            }
            Card(title = headline, subtitle = "${p.optString("blood_group")} · ${p.optInt("donations")} donation(s) · invited ${p.optInt("invites_joined")}") {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val available = p.optBoolean("is_available", true)
                    Pill(if (available) "Available for alerts" else "Paused", if (available) Color(0xFFDCFCE7) else Soft)
                    p.optString("next_eligible_date").takeIf { it.isNotBlank() && it != "null" }?.let {
                        Pill("next: $it")
                    }
                }
                Spacer(Modifier.height(4.dp))
                Button(
                    onClick = {
                        Thread {
                            runCatching { Api.setAvailability(!p.optBoolean("is_available", true)) }
                                .onFailure { error = it.message }
                            runCatching { profile = Api.donorProfile() }
                        }.start()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = if (p.optBoolean("is_available", true)) Soft else Red),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        if (p.optBoolean("is_available", true)) "Pause alerts" else "Start receiving alerts",
                        color = if (p.optBoolean("is_available", true)) Ink else Color.White
                    )
                }
            }
        }

        Label("Requests")
        val list = alerts
        if (list == null) {
            Text("Loading…", color = Grey, fontSize = 13.sp)
        } else if (list.length() == 0) {
            Card(subtitle = "Nothing yet. You are only alerted for your blood group, near you, from a hospital-approved request.") {}
        } else {
            for (i in 0 until list.length()) {
                val a = list.getJSONObject(i)
                val pending = a.optString("response") == "pending"
                Surface(
                    color = Color.White, shape = RoundedCornerShape(16.dp), tonalElevation = 1.dp,
                    onClick = { onOpen(a.getInt("request_id")) }
                ) {
                    Row(Modifier.padding(16.dp).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(a.optString("blood_group"), color = Red, fontWeight = FontWeight.Black, fontSize = 20.sp)
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(a.optString("hospital"), fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text(
                                "${a.optString("distance_km")} km · ${a.optString("urgency")}",
                                color = Grey, fontSize = 12.sp
                            )
                        }
                        Pill(
                            when (a.optString("response")) {
                                "pending" -> if (pending) "Needs you" else "Seen"
                                "accepted" -> "You said yes"
                                "backup" -> "Backup"
                                else -> "No"
                            },
                            if (a.optString("response") == "pending") Red else Soft,
                            if (a.optString("response") == "pending") Color.White else Ink
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AlertScreen(requestId: Int, onBack: () -> Unit) {
    var data by remember { mutableStateOf<JSONObject?>(null) }
    var health by remember { mutableStateOf<JSONObject?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf("") }
    var messages by remember { mutableStateOf<JSONArray?>(null) }
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(reload) {
        Thread {
            try {
                data = Api.alert(requestId)
                health = Api.canIDonate(requestId)
                messages = Api.messages(requestId)
                error = null
                Api.markSeen(requestId)
            } catch (e: Exception) {
                error = e.message
            }
        }.start()
    }
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(5000)
            runCatching { data = Api.alert(requestId); messages = Api.messages(requestId) }
        }
    }

    val a = data
    Column(
        Modifier.fillMaxSize().background(Soft).verticalScroll(rememberScrollState()).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) { Text("← All my requests", color = Grey) }

        if (a == null) {
            Text("Loading the request…", color = Grey)
            ErrorLine(error)
            return@Column
        }

        Card(
            title = a.optString("hospital"),
            subtitle = "${a.optString("address")} · ${a.optString("distance_km")} km from you"
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Pill(a.optString("blood_group"), Red, Color.White)
                Pill("${a.optInt("bags_filled")} of ${a.optInt("bags_needed")} found")
                Pill("Approved by the blood bank")
            }
        }

        ErrorLine(error)
        if (note != null) Text(note!!, color = Color(0xFF166534), fontSize = 13.sp)

        if (a.optString("response") == "pending") {
            val blocked = health?.optString("verdict") != "can_donate"
            Card(title = "Can you donate?", subtitle = health?.optString("message")) {
                if (blocked) {
                    Text(
                        "The blood bank decides on the day. This is our own check so you do not travel for nothing.",
                        color = Grey, fontSize = 12.sp
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = {
                            Thread {
                                try {
                                    val r = Api.accept(requestId)
                                    note = r.optString("message")
                                    data = Api.alert(requestId)
                                } catch (e: Exception) {
                                    error = e.message
                                }
                            }.start()
                        },
                        enabled = !blocked,
                        colors = ButtonDefaults.buttonColors(containerColor = Red),
                        modifier = Modifier.weight(1f).height(50.dp)
                    ) { Text(if (a.optInt("bags_filled") >= a.optInt("bags_needed")) "Join the backup list" else "I can donate") }
                    OutlinedButton(
                        onClick = {
                            Thread {
                                runCatching { Api.decline(requestId) }.onFailure { error = it.message }
                                runCatching { data = Api.alert(requestId) }
                            }.start()
                        },
                        modifier = Modifier.height(50.dp)
                    ) { Text("Not this time") }
                }
                Text("Blood is free. Never accept money for it.", color = Grey, fontSize = 12.sp)
            }
        } else {
            val status = a.optString("mission_status")
            Card(
                title = when (status) {
                    "reserved" -> "We are finding a rider for you"
                    "en_route" -> "A rider is coming to you"
                    "at_hospital" -> "You are at the blood bank"
                    "resting" -> "Resting, then the ride home"
                    "returning" -> "On the way home"
                    "completed" -> "Done. Thank you."
                    else -> "You are reserved"
                },
                subtitle = a.optString("rider_card").takeIf { it.isNotBlank() && it != "null" }?.let { "Rider: $it" }
            ) {
                if (a.optBoolean("car_booked_at")) {
                    Text("No rider was free, so we booked and paid for a car.", color = Grey, fontSize = 13.sp)
                }
                val arrival = a.optString("arrival_code")
                if (arrival.isNotBlank() && arrival != "null" && status != "completed") {
                    Surface(color = Soft, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("Show this at the blood bank counter", color = Grey, fontSize = 12.sp)
                            Text(arrival, fontSize = 38.sp, fontWeight = FontWeight.Black, letterSpacing = 10.sp)
                        }
                    }
                }
                if (status == "resting") {
                    val left = a.optInt("rest_minutes_left", 0)
                    Text(
                        if (left > 0) "$left minutes of rest left. The ride home unlocks by itself. Have some juice."
                        else "Your rest is over. The ride home is ready.",
                        color = Grey, fontSize = 13.sp
                    )
                }
            }
        }

        // The thread only opens once the donor has said yes: the server refuses a stranger's message,
        // so the app must not offer a box that cannot work.
        val canMessage = a.optString("response") in listOf("accepted", "backup")
        Card(title = "Messages with the family", subtitle = "No phone numbers. Closes when the donation is done.") {
            if (!canMessage) {
                Text("The message box opens when you say yes to this request.", color = Grey, fontSize = 13.sp)
            } else {
                val list = messages
                if (list != null && list.length() > 0) {
                    for (i in 0 until list.length()) {
                        val m = list.getJSONObject(i)
                        val mine = m.optString("from_role") == "donor"
                        Text(
                            (if (mine) "You: " else "The family: ") + m.optString("body"),
                            color = if (mine) Ink else Grey, fontSize = 13.sp
                        )
                    }
                } else {
                    Text("Nothing yet. You can tell them you are on your way.", color = Grey, fontSize = 13.sp)
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = message, onValueChange = { message = it },
                        label = { Text("On my way, five minutes") }, singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        onClick = {
                            val text = message.trim()
                            if (text.isEmpty()) return@Button
                            Thread {
                                try {
                                    Api.sendMessage(requestId, text)
                                    message = ""
                                    messages = Api.messages(requestId)
                                } catch (e: Exception) {
                                    error = e.message
                                }
                            }.start()
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Ink)
                    ) { Text("Send") }
                }
            }
        }
        Spacer(Modifier.height(20.dp))
    }
}
