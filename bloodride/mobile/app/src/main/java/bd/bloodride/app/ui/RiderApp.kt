package bd.bloodride.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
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
import org.json.JSONObject

/**
 * The rider's app. One trip at a time, one thumb, standing next to a bike.
 * Before accepting, a candidate trip carries the area and the distance only: the server never sends
 * the address, because the rider has not agreed to go there yet.
 */

@Composable
fun RiderApp(onSignedOut: () -> Unit) {
    var me by remember { mutableStateOf<JSONObject?>(null) }
    var trips by remember { mutableStateOf<JSONObject?>(null) }
    var openMission by remember { mutableStateOf<Int?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(reload) {
        Thread {
            try {
                me = Api.riderMe()
                trips = Api.riderTrips()
                error = null
            } catch (e: Exception) {
                if (e is Api.Failure && (e.status == 401 || e.status == 403)) onSignedOut() else error = e.message
            }
        }.start()
    }
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(7000)
            runCatching { trips = Api.riderTrips() }
        }
    }

    val active = trips?.optJSONArray("active")
    val open = trips?.optJSONArray("open")

    if (openMission != null) {
        TripScreen(openMission!!, onBack = { openMission = null; reload++ })
        return
    }

    Column(
        Modifier.fillMaxSize().background(Soft).verticalScroll(rememberScrollState()).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        val onDuty = me?.optBoolean("on_duty") ?: false
        Header(
            title = me?.optString("full_name") ?: "Rider console",
            subtitle = me?.let { "Bike ${it.optString("plate_no")} · ${it.optString("rider_type")}" },
            onSignOut = onSignedOut,
            extra = {
                Button(
                    onClick = {
                        Thread {
                            runCatching { Api.onDuty(!onDuty) }.onFailure { error = it.message }
                            runCatching { me = Api.riderMe() }
                        }.start()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = if (onDuty) Soft else Red)
                ) { Text(if (onDuty) "Go off duty" else "Go on duty", color = if (onDuty) Ink else Color.White) }
            }
        )
        ErrorLine(error)
        if (note != null) Text(note!!, color = Color(0xFF166534), fontSize = 13.sp)

        if (me == null) {
            Text("Loading…", color = Grey)
        }

        if (active != null) {
            for (i in 0 until active.length()) {
                val t = active.getJSONObject(i)
                Surface(
                    color = Color.White, shape = RoundedCornerShape(18.dp), tonalElevation = 1.dp,
                    onClick = { openMission = t.getInt("mission_id") }
                ) {
                    Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(
                                when (t.optString("status")) {
                                    "reserved" -> "Waiting for a rider"
                                    "en_route" -> if (t.optString("pickup_at") != "null" && t.optString("pickup_at").isNotBlank()) "Picked up, take them to the counter" else "On the way to the donor"
                                    "at_hospital" -> "At the blood bank"
                                    "resting" -> "Donor resting"
                                    "returning" -> "Taking the donor home"
                                    else -> t.optString("status")
                                },
                                fontWeight = FontWeight.Bold, fontSize = 16.sp
                            )
                            Pill(t.optString("blood_group"), Red, Color.White)
                        }
                        Text(t.optString("hospital"), color = Grey, fontSize = 13.sp)
                        Text(
                            "${t.optString("est_km")} km, about ${t.optInt("est_min")} min · fare Tk ${t.optInt("fare_bdt")}",
                            color = Grey, fontSize = 13.sp
                        )
                        if (t.optString("status") == "resting") {
                            val left = t.optInt("rest_minutes_left", 0)
                            Text(
                                if (left > 0) "$left minutes of rest left before the ride home." else "Rest is over. Take them home.",
                                color = Grey, fontSize = 13.sp
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            CodeBox("Pickup", t.optString("pickup_code"))
                            CodeBox("Drop-off", t.optString("dropoff_code"))
                        }
                        Text("Open the trip to enter the codes.", color = Grey, fontSize = 12.sp)
                    }
                }
            }
        }

        Label("Trips near you")
        if (open == null) {
            Text("Loading…", color = Grey, fontSize = 13.sp)
        } else if (open.length() == 0) {
            val busy = (active?.length() ?: 0) > 0
            Card(
                subtitle = when {
                    busy -> "Finish your current trip before taking another."
                    !onDuty -> "Go on duty to see trips."
                    else -> "Nothing waiting right now. Keep this open."
                }
            ) {}
        } else {
            for (i in 0 until open.length()) {
                val t = open.getJSONObject(i)
                Card(
                    title = "${t.optString("area")} · ${t.optString("distance_km")} km",
                    subtitle = "${t.optString("hospital")} · ${t.optString("est_km")} km, about ${t.optInt("est_min")} min · fare Tk ${t.optInt("fare_bdt")}"
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Pill(t.optString("blood_group"), Red, Color.White)
                        Button(
                            onClick = {
                                Thread {
                                    try {
                                        val r = Api.takeTrip(t.getInt("mission_id"))
                                        note = "Trip yours. Pickup code ${r.optString("pickup_code")}."
                                        me = Api.riderMe()
                                        trips = Api.riderTrips()
                                    } catch (e: Exception) {
                                        error = e.message
                                        runCatching { trips = Api.riderTrips() }
                                    }
                                }.start()
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Red)
                        ) { Text("Take this trip") }
                    }
                }
            }
        }
        Spacer(Modifier.height(20.dp))
    }
}

@Composable
private fun CodeBox(label: String, code: String) {
    Surface(color = Soft, shape = RoundedCornerShape(12.dp)) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(label, color = Grey, fontSize = 11.sp)
            Text(if (code.isBlank() || code == "null") "----" else code, fontSize = 24.sp, fontWeight = FontWeight.Black, letterSpacing = 6.sp)
        }
    }
}

@Composable
private fun TripScreen(missionId: Int, onBack: () -> Unit) {
    var trip by remember { mutableStateOf<JSONObject?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var code by remember { mutableStateOf("") }
    var helmet by remember { mutableStateOf(false) }
    var charged by remember { mutableStateOf(false) }
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(reload) {
        Thread {
            try {
                trip = Api.riderTrip(missionId)
                error = null
            } catch (e: Exception) {
                error = e.message
            }
        }.start()
    }

    val t = trip
    Column(
        Modifier.fillMaxSize().background(Soft).verticalScroll(rememberScrollState()).padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) { Text("← Trips", color = Grey) }
        ErrorLine(error)
        if (note != null) Text(note!!, color = Color(0xFF166534), fontSize = 13.sp)

        if (t == null) {
            Text("Loading the trip…", color = Grey)
            return@Column
        }

        Card(
            title = when (t.optString("status")) {
                "en_route" -> if (t.optString("pickup_at").let { it != "null" && it.isNotBlank() }) "Take the donor to the counter" else "Go to the donor"
                "at_hospital" -> "At the blood bank"
                "resting" -> "The donor is resting"
                "returning" -> "Take the donor home"
                "completed" -> "Done"
                else -> t.optString("status")
            },
            subtitle = "${t.optString("hospital")} · ${t.optString("hospital_address")}"
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Pill(t.optString("blood_group"), Red, Color.White)
                Pill("donor: ${t.optString("donor_first_name")}")
                Pill("fare Tk ${t.optInt("quoted_fare_bdt")}")
            }
            Text("Never ask a donor for their number. They are only ever a name and a code.", color = Grey, fontSize = 12.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                CodeBox("Pickup", t.optString("pickup_code"))
                CodeBox("Drop-off", t.optString("dropoff_code"))
            }
        }

        // 1. the two things a rider must have, then 2. the pickup code
        if (t.optString("status") == "en_route" && t.optString("checklist_at").let { it == "null" || it.isBlank() }) {
            Card(title = "Before the donor gets on", subtitle = "Two things, every time.") {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = helmet, onCheckedChange = { helmet = it })
                    Text("Spare helmet in the box", fontSize = 14.sp)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = charged, onCheckedChange = { charged = it })
                    Text("Phone charged enough for the map", fontSize = 14.sp)
                }
                Button(
                    onClick = {
                        Thread {
                            try {
                                Api.checklist(missionId, helmet, charged)
                                note = "Checklist saved."
                                trip = Api.riderTrip(missionId)
                            } catch (e: Exception) {
                                error = e.message
                            }
                        }.start()
                    },
                    enabled = helmet && charged,
                    colors = ButtonDefaults.buttonColors(containerColor = Ink)
                ) { Text("Checklist done") }
            }
        }

        if (t.optString("status") == "en_route" && t.optString("pickup_at").let { it == "null" || it.isBlank() }) {
            CodeEntry(
                title = "The donor reads four digits",
                code = code, onChange = { code = it },
                action = "Picked up",
                onSubmit = {
                    Thread {
                        try {
                            Api.pickup(missionId, code)
                            code = ""
                            note = "Picked up. Take the donor to the blood bank counter."
                            trip = Api.riderTrip(missionId)
                        } catch (e: Exception) {
                            error = e.message
                        }
                    }.start()
                }
            )
        }

        if (t.optString("status") == "resting") {
            val left = t.optInt("rest_minutes_left", 0)
            Card(title = "The way home", subtitle = if (left > 0) "$left minutes of rest left." else "The rest is over.") {
                Button(
                    onClick = {
                        Thread {
                            try {
                                val r = Api.rideHome(missionId)
                                note = "Way home unlocked. Fare Tk ${r.optInt("fare_bdt")}."
                                trip = Api.riderTrip(missionId)
                            } catch (e: Exception) {
                                error = e.message
                            }
                        }.start()
                    },
                    enabled = left <= 0,
                    colors = ButtonDefaults.buttonColors(containerColor = Red),
                    modifier = Modifier.fillMaxWidth().height(50.dp)
                ) { Text(if (left > 0) "Locked, $left min" else "Take the donor home") }
            }
        }

        if (t.optString("status") == "returning") {
            CodeEntry(
                title = "Drop-off code, and the trip is closed",
                code = code, onChange = { code = it },
                action = "Trip done",
                onSubmit = {
                    Thread {
                        try {
                            Api.dropOff(missionId, code)
                            note = "Trip completed. Thank you."
                            trip = Api.riderTrip(missionId)
                        } catch (e: Exception) {
                            error = e.message
                        }
                    }.start()
                }
            )
        }
        Spacer(Modifier.height(20.dp))
    }
}

@Composable
private fun CodeEntry(title: String, code: String, onChange: (String) -> Unit, action: String, onSubmit: () -> Unit) {
    Card(title = title) {
        OutlinedTextField(
            value = code,
            onValueChange = { onChange(it.filter { c -> c.isDigit() }.take(4)) },
            label = { Text("4 digits") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.fillMaxWidth()
        )
        Button(
            onClick = onSubmit,
            enabled = code.length == 4,
            colors = ButtonDefaults.buttonColors(containerColor = Red),
            modifier = Modifier.fillMaxWidth().height(50.dp)
        ) { Text(action) }
    }
}
