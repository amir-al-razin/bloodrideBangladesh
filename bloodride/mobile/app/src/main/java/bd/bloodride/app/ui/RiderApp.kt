package bd.bloodride.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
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
import bd.bloodride.app.data.LocationReporter
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** The rider's app, built for one thumb, standing next to a bike. One action per screen. */

private const val POLL_SECONDS = 15
private fun JSONObject.txt(key: String): String = optString(key, "").let { if (it == "null") "" else it }

private fun clock(): String = SimpleDateFormat("HH:mm:ss", Locale.UK).format(Date())

@Composable
fun RiderApp(startAt: String? = null, onSignedOut: () -> Unit) {
    var open by remember { mutableStateOf(startAt?.removePrefix("trip:")?.toIntOrNull()) }
    if (open != null) TripScreen(open!!, onBack = { open = null })
    else RiderHome(onSignOut = onSignedOut, onOpen = { open = it })
}

@Composable
private fun RiderHome(onSignOut: () -> Unit, onOpen: (Int) -> Unit) {
    var me by remember { mutableStateOf<JSONObject?>(null) }
    var trips by remember { mutableStateOf<JSONObject?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var seenAt by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var reload by remember { mutableStateOf(0) }

    suspend fun load() {
        try {
            val m = Api.riderMe()
            val t = Api.riderTrips()
            if (m.toString() != me?.toString()) me = m
            if (t.toString() != trips?.toString()) trips = t
            seenAt = clock()
            error = null
        } catch (e: Exception) {
            if (e is Api.Failure && (e.status == 401 || e.status == 403)) onSignOut() else error = e.message
        } finally {
            loading = false
        }
    }

    LaunchedEffect(reload) { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { load() } }
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(POLL_SECONDS * 1000L)
            load()
        }
    }

    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    if (loading && me == null) { Centered(text = "Reading your rider record"); return }
    val onDuty = me?.optBoolean("on_duty") ?: false
    val active = trips?.optJSONArray("active")
    val openTrips = trips?.optJSONArray("open")
    val busy = (active?.length() ?: 0) > 0

    Page {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(me?.optString("full_name") ?: "Rider", fontSize = 22.sp, fontWeight = FontWeight.Black)
                Text("Bike ${me?.optString("plate_no")} · ${me?.optString("rider_type")}", color = Grey, fontSize = 12.sp)
            }
            TextButton(onClick = { reload++ }) { Text("Refresh", color = Ink, fontSize = 12.sp) }
            TextButton(onClick = onSignOut) { Text("Sign out", color = Grey, fontSize = 12.sp) }
        }
        Freshness(seenAt, POLL_SECONDS, onRefresh = { reload++ })
        ErrorLine(error)
        Note(note)

        // ---- on duty or not, said plainly, with the switch that changes it
        Card(if (onDuty) GreenSoft else Color.White) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(if (onDuty) "You are on duty" else "You are off duty", fontWeight = FontWeight.Black, fontSize = 19.sp,
                        color = if (onDuty) Green else Ink)
                    Text(
                        if (onDuty) "Trips near you appear below. You get one at a time."
                        else "Nothing is sent to you until you go on duty. You decide when you work.",
                        color = Grey, fontSize = 12.sp, lineHeight = 17.sp
                    )
                }
                Spacer(Modifier.width(10.dp))
                Button(
                    onClick = {
                        Thread {
                            runCatching { Api.onDuty(!onDuty) }.onFailure { error = it.message }
                            reload++
                        }.start()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = if (onDuty) Color.White else Red, contentColor = if (onDuty) Ink else Color.White),
                    shape = RoundedCornerShape(12.dp)
                ) { Text(if (onDuty) "Go off duty" else "Go on duty", fontSize = 13.sp) }
            }
        }

        // ---- the trip in hand, if there is one
        if (active != null && active.length() > 0) {
            Section("Your trip", "Finish this one before taking another.")
            for (i in 0 until active.length()) {
                val t = active.getJSONObject(i)
                val status = t.optString("status")
                val pickedUp = t.txt("pickup_at").isNotBlank()
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Pill(t.optString("blood_group"), Red, Color.White)
                        Spacer(Modifier.width(8.dp))
                        Text(statusLine(status, pickedUp), fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    }
                    Text(t.optString("hospital"), color = Grey, fontSize = 12.sp)
                    Text(
                        "${t.optString("est_km")} km · about ${t.optInt("est_min")} min · fare Tk ${t.optInt("fare_bdt")}",
                        color = Grey, fontSize = 12.sp
                    )
                    if (status == "resting") {
                        val left = t.optInt("rest_minutes_left", 0)
                        Text(
                            if (left > 0) "The donor is resting: $left minutes left." else "Rest finished.",
                            color = if (left > 0) Amber else Green, fontSize = 13.sp, fontWeight = FontWeight.SemiBold
                        )
                    }
                    Primary(
                        when {
                            status == "en_route" && !pickedUp -> "Open: collect the donor"
                            status == "en_route" -> "Open: take them to the counter"
                            status == "at_hospital" -> "Open: waiting at the blood bank"
                            status == "resting" -> "Open: the way home"
                            status == "returning" -> "Open: drop the donor home"
                            else -> "Open the trip"
                        }
                    ) { onOpen(t.optInt("mission_id")) }
                }
            }
        }

        // ---- what is available
        Section(
            "Trips near you",
            when {
                busy -> "You already have a trip. Finish it and you can take another."
                !onDuty -> "Go on duty and trips appear here."
                else -> "New trips appear here by themselves."
            }
        )
        if (openTrips == null) {
            Text("Loading…", color = Grey, fontSize = 13.sp)
        } else if (openTrips.length() == 0) {
            Empty(
                if (busy) "One trip at a time" else "Nothing waiting right now",
                if (busy) "The app will not offer you a second trip while yours is open. That is on purpose."
                else "Keep this screen open, or leave the app running. An alert arrives when a hospital approves a request near you."
            )
        } else {
            for (i in 0 until openTrips.length()) {
                val t = openTrips.getJSONObject(i)
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Pill(t.optString("blood_group"), Red, Color.White)
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)) {
                            Text("${t.optString("area")} · ${t.optString("distance_km")} km", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                            Text(t.optString("hospital"), color = Grey, fontSize = 12.sp)
                        }
                    }
                    Text(
                        "${t.optString("est_km")} km, about ${t.optInt("est_min")} min · fare Tk ${t.optInt("fare_bdt")}",
                        color = Grey, fontSize = 12.sp
                    )
                    Text("You see the area, not the house. The exact pickup appears once you take it.",
                        color = Grey, fontSize = 11.sp)
                    Primary("Take this trip", enabled = onDuty && !busy) {
                        Thread {
                            try {
                                val r = Api.takeTrip(t.optInt("mission_id"))
                                note = "Yours. Pickup code ${r.optString("pickup_code")}. Open the trip."
                                reload++
                            } catch (e: Exception) {
                                error = e.message
                                reload++
                            }
                        }.start()
                    }
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text("Blood is free. Your fare is paid by the family, per leg, and recorded when the trip closes.",
            color = Grey, fontSize = 11.sp)
    }
}

private fun statusLine(status: String, pickedUp: Boolean): String = when (status) {
    "reserved" -> "Waiting for a rider"
    "en_route" -> if (pickedUp) "Donor on the bike" else "Go to the donor"
    "at_hospital" -> "At the blood bank"
    "resting" -> "Donor resting"
    "returning" -> "Taking the donor home"
    "completed" -> "Completed"
    else -> status
}

@Composable
private fun TripScreen(missionId: Int, onBack: () -> Unit) {
    var t by remember { mutableStateOf<JSONObject?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var code by remember { mutableStateOf("") }
    var helmet by remember { mutableStateOf(false) }
    var charged by remember { mutableStateOf(false) }
    var seenAt by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }

    suspend fun load() {
        try {
            val fresh = Api.riderTrip(missionId)
            if (fresh.toString() != t?.toString()) t = fresh
            seenAt = clock()
            error = null
        } catch (e: Exception) {
            error = e.message
        }
    }

    LaunchedEffect(reload) { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { load() } }
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(POLL_SECONDS * 1000L)
            load()
        }
    }

    BackHandler { onBack() }

    val trip = t
    if (trip == null) { Centered(text = if (error == null) "Opening the trip" else error!!); return }

    val status = trip.optString("status")
    val pickedUp = trip.txt("pickup_at").isNotBlank()
    val checked = trip.txt("checklist_at").isNotBlank()
    val restLeft = trip.optInt("rest_minutes_left", 0)
    val hLat = trip.txt("lat").toDoubleOrNull()
    val hLng = trip.txt("lng").toDoubleOrNull()
    val livePos = LocationReporter.latest.value
    val myLat = livePos?.first ?: trip.txt("rider_lat").toDoubleOrNull()
    val myLng = livePos?.second ?: trip.txt("rider_lng").toDoubleOrNull()

    Page {
        TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) {
            Text("← Trips", color = Grey, fontSize = 13.sp)
        }
        Text(statusLine(status, pickedUp), fontSize = 24.sp, fontWeight = FontWeight.Black)
        Text("${trip.optString("hospital")} · ${trip.optString("hospital_address")}", color = Grey, fontSize = 12.sp, lineHeight = 17.sp)
        Freshness(seenAt, POLL_SECONDS, onRefresh = { reload++ })
        ErrorLine(error)
        Note(note)

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Pill(trip.optString("blood_group"), Red, Color.White)
            Pill("donor ${trip.optString("donor_first_name")}")
            Pill("fare Tk ${trip.optInt("quoted_fare_bdt")}")
        }

        if (hLat != null && hLng != null && status != "completed") {
            MapView(hLat, hLng, myLat, myLng, riderLabel = "You")
            if (myLat == null) {
                Text(
                    "Location is off or has not reported yet, so the family cannot see you on this map. " +
                        "Allow location for BloodRide Rider, if you are willing to be seen while you ride.",
                    color = Grey, fontSize = 11.sp, lineHeight = 16.sp
                )
            }
        }

        // ---- one thing at a time, in the order it has to happen
        when {
            status == "en_route" && !checked -> Card {
                Text("Before anyone gets on", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Text("Both, every time. It takes five seconds and it is the difference between a rider people trust and one they complain about.",
                    color = Grey, fontSize = 12.sp, lineHeight = 17.sp)
                CheckRow("Spare helmet in the box", helmet) { helmet = it }
                CheckRow("Phone charged enough for the map", charged) { charged = it }
                Primary("Checklist done", enabled = helmet && charged) {
                    Thread {
                        try {
                            Api.checklist(missionId, helmet, charged)
                            note = "Saved. Now the pickup code."
                            reload++
                        } catch (e: Exception) {
                            error = e.message
                        }
                    }.start()
                }
            }

            status == "en_route" && !pickedUp -> Card {
                Text("The donor reads you four digits", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Text("Ask for the code on their phone. Never ask for their number, and never take money.",
                    color = Grey, fontSize = 12.sp, lineHeight = 17.sp)
                CodeField(code) { code = it }
                Primary("Picked up", enabled = code.length == 4) {
                    Thread {
                        try {
                            Api.pickup(missionId, code)
                            code = ""
                            note = "Picked up. The blood bank is expecting you."
                            reload++
                        } catch (e: Exception) {
                            error = e.message
                        }
                    }.start()
                }
            }

            status == "at_hospital" -> Card {
                Text("Hand the donor to the counter", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Text("The blood bank types the code on the donor's phone. Wait for the result: donated, not today, or cannot accept.",
                    color = Grey, fontSize = 12.sp, lineHeight = 17.sp)
                BigCode("Your drop-off code, for later", trip.optString("dropoff_code"))
            }

            status == "resting" -> Card {
                Text(if (restLeft > 0) "The donor is resting: $restLeft minutes" else "Rest finished",
                    fontWeight = FontWeight.Black, fontSize = 20.sp, color = if (restLeft > 0) Ink else Green)
                Text(
                    if (restLeft > 0) "Twenty minutes. Stay close; the app unlocks the ride home by itself."
                    else "Take the donor home whenever they are ready.",
                    color = Grey, fontSize = 13.sp, lineHeight = 18.sp
                )
                Primary(
                    if (restLeft > 0) "Locked, $restLeft min" else "Take the donor home",
                    enabled = restLeft <= 0
                ) {
                    Thread {
                        try {
                            val r = Api.rideHome(missionId)
                            note = "Way home booked, fare Tk ${r.optInt("fare_bdt")}."
                            reload++
                        } catch (e: Exception) {
                            error = e.message
                        }
                    }.start()
                }
            }

            status == "returning" -> Card {
                Text("Drop them at their door", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Text("The donor reads you the drop-off code, and the trip closes. Both legs are paid.",
                    color = Grey, fontSize = 12.sp, lineHeight = 17.sp)
                BigCode("Drop-off code", trip.optString("dropoff_code"))
                CodeField(code) { code = it }
                Primary("Trip done", enabled = code.length == 4) {
                    Thread {
                        try {
                            Api.dropOff(missionId, code)
                            note = "Trip completed. Thank you."
                            reload++
                        } catch (e: Exception) {
                            error = e.message
                        }
                    }.start()
                }
            }

            else -> Empty("This trip is closed", "Nothing more to do here.")
        }

        if (status != "completed") {
            Card(colour = Soft) {
                Text("The codes, in one place", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Pill("pickup ${trip.optString("pickup_code")}")
                    Pill("arrival ${trip.optString("arrival_code")}")
                    Pill("drop-off ${trip.optString("dropoff_code")}")
                }
                Text("The donor shows the arrival code to the counter, not to you. Yours are the pickup and the drop-off.",
                    color = Grey, fontSize = 11.sp, lineHeight = 16.sp)
            }
        }
    }
}

@Composable
private fun CheckRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked = checked, onCheckedChange = onChange)
        Text(label, fontSize = 14.sp)
    }
}

@Composable
private fun CodeField(value: String, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = { onChange(it.filter { c -> c.isDigit() }.take(4)) },
        label = { Text("4 digits") },
        singleLine = true,
        textStyle = LocalTextStyle.current.copy(fontSize = 24.sp, fontWeight = FontWeight.Bold, letterSpacing = 8.sp),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = Modifier.fillMaxWidth()
    )
}
