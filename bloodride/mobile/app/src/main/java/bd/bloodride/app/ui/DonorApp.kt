package bd.bloodride.app.ui

import android.app.Activity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
fun DonorApp(startAt: String? = null, startSeq: Int = 0, onSignedOut: () -> Unit) {
    var open by remember { mutableStateOf<Int?>(null) }
    // A notification tap, cold or warm, opens the alert it names. startSeq makes the same alert
    // tapped twice a new event instead of an ignored repeated value.
    LaunchedEffect(startAt, startSeq) {
        startAt?.removePrefix("alert:")?.toIntOrNull()?.let { open = it }
    }
    if (open != null) AlertScreen(open!!, onBack = { open = null })
    else DonorHome(onSignOut = onSignedOut, onOpen = { open = it })
}

@Composable
private fun DonorHome(onSignOut: () -> Unit, onOpen: (Int) -> Unit) {
    var profile by remember { mutableStateOf<JSONObject?>(null) }
    // /api/auth/me carries phone_verified and must_change_password; /api/me/profile does not.
    // Reading both keeps the account card honest without inventing fields on the donor profile.
    var account by remember { mutableStateOf<JSONObject?>(null) }
    var alerts by remember { mutableStateOf<JSONArray?>(null) }
    var circles by remember { mutableStateOf<JSONArray?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var reload by remember { mutableStateOf(0) }
    var selectedTab by remember { mutableStateOf(0) }
    val lang = LocalAppLang.current

    suspend fun load() = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        try {
            val p = Api.donorProfile()
            val a = Api.myAlerts()
            if (circles == null) runCatching { circles = Api.communities() }
            runCatching { account = Api.me() }
            if (p.toString() != profile?.toString()) profile = p
            if (a.toString() != alerts?.toString()) alerts = a
            error = null
        } catch (e: Exception) {
            if (e is Api.Failure && e.status == 401) onSignOut() else error = authErrorText(e, lang)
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

    if (loading && p == null) { Centered(text = text(lang, K.ReadingDonor)); return }

    val available = p?.optBoolean("is_available", true) ?: true
    val communityName = p?.optString("community")?.takeIf { it.isNotBlank() && it != "null" }
    AppShell(
        title = "BloodRide",
        subtitle = p?.optString("full_name")?.takeIf { it.isNotBlank() && it != "null" }
            ?: text(lang, K.DonorFallback),
        statusText = if (available) text(lang, K.AvailableStatus) else text(lang, K.PausedStatus),
        statusPositive = available,
        tabs = listOf(
            NavTab(text(lang, K.TabAlerts), pending),
            NavTab(text(lang, K.TabMissions)),
            NavTab(text(lang, K.TabCircle)),
            NavTab(text(lang, K.TabProfile))
        ),
        selectedTab = selectedTab,
        onSelectTab = { selectedTab = it },
        onRefresh = { reload++ },
        bottomNav = true,
        headerAction = { LangPill(lang = lang) }
    ) {
        ErrorLine(error)
        Note(note)

        when (selectedTab) {
            0 -> {
                // ---- Alerts tab: the action banner, the donor's own record, and recent requests
                if (pending > 0 && newestPending != null) {
                    StoneCard(colour = CrimsonSoft) {
                        Text(
                            if (pending == 1) text(lang, K.OneRequestWaiting)
                            else text(lang, K.ManyRequestsWaiting, pending),
                            fontFamily = LocalHeadingFamily.current, fontSize = 19.sp,
                            fontWeight = FontWeight.Bold, color = CrimsonPressed
                        )
                        Text(
                            text(lang, K.BannerExplain),
                            color = InkSoft, fontFamily = LocalBodyFamily.current,
                            fontSize = 14.sp, lineHeight = 20.sp
                        )
                        PrimaryCrimsonButton(
                            if (pending == 1) text(lang, K.SeeTheRequest)
                            else text(lang, K.StartWithNewest)
                        ) { onOpen(newestPending!!) }
                    }
                }

                if (p != null) {
                    DonorHeroCard(p, communityName, available) { next ->
                        Thread {
                            runCatching { Api.setAvailability(next) }
                                .onFailure { error = authErrorText(it, lang) }
                            reload++
                        }.start()
                    }
                }

                // ---- The rest rule, in days, and a deferral in words. This is the question
                // a donor actually opens the app to answer: when can I give again?
                p?.let { EligibilityCard(it) }

                if (list != null && list.length() > 0) {
                    Section(text(lang, K.RecentRequests), text(lang, K.TapToSee)) {
                        TextButton(onClick = { selectedTab = 1 }) {
                            Text(
                                text(lang, K.SeeAll), color = Crimson,
                                fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                    val count = minOf(3, list.length())
                    for (i in 0 until count) {
                        val a = list.getJSONObject(i)
                        RequestRow(a) { onOpen(a.optInt("request_id")) }
                    }
                } else {
                    Empty(
                        text(lang, K.AllQuiet),
                        text(lang, K.AllQuietExplain)
                    )
                }
            }

            1 -> {
                // ---- Missions tab: the full list
                Section(text(lang, K.YourRequests), text(lang, K.TapToSee))
                if (list == null) {
                    Text(text(lang, K.Loading), color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp)
                } else if (list.length() == 0) {
                    Empty(
                        text(lang, K.NothingYet),
                        text(lang, K.NothingYetExplain)
                    )
                } else {
                    for (i in 0 until list.length()) {
                        val a = list.getJSONObject(i)
                        RequestRow(a) { onOpen(a.optInt("request_id")) }
                    }
                }
            }

            2 -> {
                // ---- Circle tab: the trust proof, and the way into another circle
                val myCid = if (p != null && !p.isNull("community_id")) p.optInt("community_id") else null
                StoneCard {
                    Text(
                        text(lang, K.CircleTitle),
                        fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                        fontSize = 17.sp, color = Obsidian
                    )
                    Text(
                        communityName ?: text(lang, K.NotInCircle),
                        fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.Bold,
                        fontSize = 19.sp,
                        color = if (communityName != null) Crimson else Muted
                    )
                    Text(
                        text(lang, K.CircleExplain),
                        color = Muted, fontFamily = LocalBodyFamily.current,
                        fontSize = 13.sp, lineHeight = 19.sp
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        StatTile((p?.optInt("invites_joined") ?: 0).toString(), text(lang, K.FriendsJoined))
                        StatTile((p?.optInt("donations") ?: 0).toString(), text(lang, K.LivesHelped))
                    }
                }

                val cList = circles
                if (cList == null || cList.length() == 0) {
                    Empty(text(lang, K.LoadingCircles), text(lang, K.CirclesAppear))
                } else {
                    val circleRows = (0 until cList.length()).map { cList.getJSONObject(it) }
                    TonalDropdownField(
                        label = text(lang, K.SwitchCircle),
                        value = communityName ?: text(lang, K.NotInCircle),
                        options = circleRows.map { it.optString("name") },
                        onSelect = { picked ->
                            val c = circleRows.firstOrNull { it.optString("name") == picked }
                            if (c != null) {
                                val cid = c.optInt("community_id")
                                if (cid == myCid) {
                                    note = text(lang, K.AlreadyIn, picked)
                                } else if (c.optString("join_policy") == "open") {
                                    Thread {
                                        runCatching { Api.setCommunity(cid) }
                                            .onSuccess { note = text(lang, K.JoinedCircle, picked) }
                                            .onFailure { error = authErrorText(it, lang) }
                                        reload++
                                    }.start()
                                } else {
                                    note = text(lang, K.NeedsInvite, picked)
                                }
                            }
                        }
                    )
                    Text(
                        text(lang, K.CircleLockExplain),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
                    )
                }

                JoinWithCodeCard(
                    onJoined = { message -> note = message; reload++ },
                    onFailed = { message -> error = message }
                )
            }

            else -> {
                // ---- Profile tab: limits, record, account and security
                if (p != null) {
                    LimitsCard(p) { reload++ }
                    EligibilityCard(p)
                    RecordCard(p)
                    NextDayCheckInCard()
                    DonationCertificatesCard()
                    AccountSecurityPanel(
                        phone = account?.let { it.txt("phone") }.orEmpty().ifBlank { p.txt("phone") },
                        verified = if (account != null && account!!.has("phone_verified") && !account!!.isNull("phone_verified"))
                            account!!.optBoolean("phone_verified") else null,
                        mustChangePassword = account?.optBoolean("must_change_password", false) ?: false
                    )
                    StoneCard {
                        Text(
                            text(lang, K.YourAccount),
                            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                            fontSize = 17.sp, color = Obsidian
                        )
                        Text(
                            text(lang, K.NameAndGroup, p.optString("full_name"), p.optString("blood_group")),
                            color = Obsidian, fontFamily = LocalBodyFamily.current,
                            fontSize = 15.sp, fontWeight = FontWeight.Medium
                        )
                        Text(
                            text(lang, K.SignedInAs, p.optString("phone")),
                            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                        )
                        SecondaryTonalButton(text(lang, K.SignOut), onClick = onSignOut)
                    }
                }
            }
        }

        Text(
            text(lang, K.FreePromise),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp, lineHeight = 17.sp,
            modifier = Modifier.padding(top = 8.dp)
        )
    }
}

/**
 * The donor's own record, as the obsidian focal card: blood group, the health verdict, the
 * community, the three counts that matter, and the switch that pauses every alert.
 */
@Composable
private fun DonorHeroCard(
    p: JSONObject,
    communityName: String?,
    available: Boolean,
    onAvailableChange: (Boolean) -> Unit
) {
    val lang = LocalAppLang.current
    val verdict = p.optString("health_verdict")
    DarkCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(
                Modifier.size(64.dp).background(Crimson, RoundedCornerShape(14.dp)),
                contentAlignment = Alignment.Center
            ) {
                Text(p.optString("blood_group"), style = mono(24, FontWeight.Bold, Paper))
            }
            Column(Modifier.weight(1f)) {
                Text(
                    when (verdict) {
                        "can_donate" -> text(lang, K.CanDonateToday)
                        "wait" -> text(lang, K.DonateFrom, p.txt("can_donate_from"))
                        "cannot" -> text(lang, K.SpeakToDoctor)
                        else -> text(lang, K.HealthPending)
                    },
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                    fontSize = 17.sp,
                    color = if (verdict == "can_donate") EmeraldOnDark else Paper
                )
                Text(
                    communityName ?: text(lang, K.NoCircleJoined),
                    color = DarkMuted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    maxLines = 1, overflow = TextOverflow.Ellipsis
                )
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
            DarkStat(p.optInt("donations").toString(), text(lang, K.Donations))
            DarkStat("${p.txt("max_km")} km", text(lang, K.Radius))
            DarkStat(p.optInt("invites_joined").toString(), text(lang, K.Invited))
        }

        Box(Modifier.fillMaxWidth().height(1.dp).background(Paper.copy(alpha = 0.12f)))

        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.weight(1f)) {
                Text(
                    text(lang, K.ReceiveAlerts),
                    fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = Paper,
                    fontFamily = LocalBodyFamily.current
                )
                Text(
                    if (available) text(lang, K.UpToWeek, p.optInt("alerts_per_week"))
                    else text(lang, K.PausedUntilOn),
                    color = DarkMuted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                )
            }
            Switch(
                checked = available,
                onCheckedChange = onAvailableChange,
                colors = SwitchDefaults.colors(
                    checkedTrackColor = Crimson,
                    checkedThumbColor = Paper,
                    uncheckedTrackColor = Paper.copy(alpha = 0.22f),
                    uncheckedThumbColor = DarkMuted,
                    uncheckedBorderColor = Color.Transparent
                )
            )
        }
    }
}

@Composable
private fun RowScope.DarkStat(value: String, label: String) {
    Column(Modifier.weight(1f)) {
        Text(
            value,
            style = mono(18, FontWeight.Bold, Paper),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Text(label, color = DarkMuted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp)
    }
}

@Composable
private fun RequestRow(a: JSONObject, onClick: () -> Unit) {
    val lang = LocalAppLang.current
    val response = a.optString("response")
    // A door that says "answer" must not lead to a request that ended. The home count already
    // asks this question; the list row is the place a donor browses, so it asks it too.
    val closed = a.optString("request_status") !in listOf("open", "searching") &&
        response == "pending"
    StoneCard(onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(48.dp).background(CrimsonSoft, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center
            ) {
                Text(a.optString("blood_group"), style = mono(15, FontWeight.Bold, CrimsonPressed))
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    a.optString("hospital"),
                    fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = Obsidian,
                    fontFamily = LocalBodyFamily.current, maxLines = 1, overflow = TextOverflow.Ellipsis
                )
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        "${a.optString("distance_km")} km",
                        style = mono(12, FontWeight.Medium, Muted)
                    )
                    Text("|", color = Hairline, fontFamily = LocalBodyFamily.current, fontSize = 12.sp)
                    Text(
                        urgencyLabel(a.optString("urgency"), lang),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp
                    )
                }
            }
            Pill(
                when {
                    closed -> text(lang, K.Closed)
                    response == "pending" -> text(lang, K.NeedsYou)
                    response == "accepted" -> text(lang, K.YouSaidYes)
                    response == "backup" -> text(lang, K.Backup)
                    response == "declined" -> text(lang, K.YouSaidNo)
                    else -> response
                },
                if (closed) OchreSoft else if (response == "pending") Crimson else Paper,
                if (closed) Ochre else if (response == "pending") Paper else Muted
            )
            Spacer(Modifier.width(8.dp))
            Chevron()
        }
    }
}

/** Whole days from today (Dhaka) to a database date, or null when it cannot be read. */
private fun daysUntil(dateText: String): Long? = runCatching {
    val target = java.time.LocalDate.parse(dateText.take(10))
    val today = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Dhaka"))
    java.time.temporal.ChronoUnit.DAYS.between(today, target)
}.getOrNull()

/**
 * The cooldown, which the database owns: 90 days after a donation for a man, 120 for a woman, plus
 * a temporary or permanent deferral decided by a doctor. Showing the rule next to the date is the
 * difference between "the app says no" and "this is the rule, and here is when it lifts".
 */
@Composable
private fun EligibilityCard(p: JSONObject) {
    val lang = LocalAppLang.current
    val verdict = p.optString("health_verdict")
    val sex = p.optString("sex", "male").takeIf { it == "female" } ?: "male"
    val cooldownDays = if (sex == "female") 120 else 90
    val nextDate = p.txt("next_eligible_date").take(10)
    val waitDate = p.txt("can_donate_from").take(10)
    val days = if (nextDate.isNotBlank()) daysUntil(nextDate) else null

    DarkCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text(lang, K.GiveAgainTitle),
                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                fontSize = 17.sp, color = Paper
            )
            Spacer(Modifier.weight(1f))
            Pill(
                if (sex == "female") text(lang, K.FemaleRest) else text(lang, K.MaleRest),
                Paper.copy(alpha = 0.15f),
                Paper
            )
        }
        when {
            verdict == "cannot" -> {
                Text(
                    text(lang, K.Deferred),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.Bold,
                    fontSize = 19.sp, color = OchreOnDark
                )
                Text(
                    text(lang, K.DeferredBody),
                    color = DarkMuted, fontFamily = LocalBodyFamily.current,
                    fontSize = 13.sp, lineHeight = 19.sp
                )
            }

            verdict == "wait" && waitDate.isNotBlank() -> {
                Text(
                    text(lang, K.PausedUntilDate, waitDate),
                    fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.Bold,
                    fontSize = 19.sp, color = OchreOnDark
                )
                Text(
                    text(lang, K.DeferralBody),
                    color = DarkMuted, fontFamily = LocalBodyFamily.current,
                    fontSize = 13.sp, lineHeight = 19.sp
                )
            }

            days != null && days > 0 -> {
                Text(text(lang, K.DaysToGo, days), style = mono(24, FontWeight.Bold, Paper))
                Text(
                    text(lang, K.LastDonationBody, nextDate, if (sex == "female") "120" else "90"),
                    color = DarkMuted, fontFamily = LocalBodyFamily.current,
                    fontSize = 13.sp, lineHeight = 19.sp
                )
            }

            else -> Text(
                text(lang, K.NoCooldown, cooldownDays),
                color = Paper, fontFamily = LocalBodyFamily.current, fontSize = 14.sp, lineHeight = 20.sp
            )
        }
        Text(
            text(lang, K.RuleInDatabase, cooldownDays),
            color = DarkMuted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp, lineHeight = 17.sp
        )
    }
}

/**
 * A circle is a trust proof: an open campus circle joins with a tap, a blood club needs the
 * JOIN-... code its leader generated. A wrong or used-up code comes back as invite_bad, and the
 * app repeats the server's sentence rather than "something went wrong".
 */
@Composable
private fun JoinWithCodeCard(onJoined: (String) -> Unit, onFailed: (String) -> Unit) {
    val lang = LocalAppLang.current
    var invite by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    StoneCard {
        Text(
            text(lang, K.HaveInvite),
            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp, color = Obsidian
        )
        Text(
            text(lang, K.InviteExplain),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )
        TonalTextField(
            value = invite,
            onValueChange = { invite = it.uppercase().filter { c -> c.isLetterOrDigit() || c == '-' }.take(20) },
            label = text(lang, K.InviteLabel),
            textStyle = mono(16, FontWeight.Bold)
        )
        PrimaryCrimsonButton(text(lang, K.JoinWithCode), enabled = !busy && invite.length >= 6) {
            busy = true
            Thread {
                try {
                    val r = Api.joinWithInvite(invite)
                    val name = r.optString("community").takeIf { it.isNotBlank() && it != "null" }
                    onJoined(
                        if (name != null) text(lang, K.YouJoined, name) else text(lang, K.CodeAccepted)
                    )
                    invite = ""
                } catch (e: Exception) {
                    // invite_bad is a sentence for the donor, not a crash.
                    onFailed(authErrorText(e, lang))
                } finally {
                    busy = false
                }
            }.start()
        }
    }
}

/** The readiness ticks a donor makes about themselves before saying yes. Nothing is stored. */
@Composable
private fun ReadyRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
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
            lineHeight = 20.sp,
            color = Obsidian,
            modifier = Modifier.padding(end = 8.dp)
        )
    }
}

/** The record itself. A blood group is a medical fact, so this card shows it and says who owns it. */
@Composable
private fun RecordCard(p: JSONObject) {
    val lang = LocalAppLang.current
    val group = p.optString("blood_group")
    var hint by remember { mutableStateOf<String?>(null) }
    StoneCard {
        Text(
            text(lang, K.YourBloodGroup),
            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp, color = Obsidian
        )
        Text(
            text(lang, K.BloodGroupExplain),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )
        BloodGroupSelector(
            groups = BloodGroups,
            selected = group,
            onSelect = { picked ->
                hint = if (picked != group && group.isNotBlank()) {
                    text(lang, K.GroupMismatch, group, picked)
                } else {
                    null
                }
            }
        )
        if (hint != null) {
            Text(hint!!, color = Ochre, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp)
        }
    }
}

/** The donor's own limits. The search obeys them; this card only writes them down. */
@Composable
private fun LimitsCard(p: JSONObject, onSaved: () -> Unit) {
    val lang = LocalAppLang.current
    var quiet by remember { mutableStateOf(p.optString("quiet_hours").takeIf { it != "null" } ?: "") }
    var km by remember { mutableStateOf(p.optString("max_km", "15").toDoubleOrNull()?.toInt() ?: 15) }
    var perWeek by remember { mutableStateOf(p.optInt("alerts_per_week", 6)) }
    var sex by remember { mutableStateOf(p.optString("sex", "male").takeIf { it == "female" } ?: "male") }
    var note by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    StoneCard {
        Text(
            text(lang, K.LimitsTitle),
            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp, color = Obsidian
        )
        Text(
            text(lang, K.LimitsExplain),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
            KpiTile(quiet.ifBlank { text(lang, K.AnyTime) }, text(lang, K.QuietHours))
            KpiTile("$km km", text(lang, K.MaxTravel))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
            KpiTile("$perWeek", text(lang, K.AlertsPerWeek))
            KpiTile(if (sex == "female") "120 d" else "90 d", text(lang, K.Cooldown))
        }
        TonalTextField(
            value = quiet,
            onValueChange = { quiet = it },
            label = text(lang, K.QuietField)
        )
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text(lang, K.MaxTravel), color = Muted,
                    fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                    fontWeight = FontWeight.Medium
                )
                InlineStepper(value = km, onChange = { km = it }, min = 1, max = 60, suffix = " km")
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text(lang, K.AlertsWeekField), color = Muted,
                    fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                    fontWeight = FontWeight.Medium
                )
                InlineStepper(value = perWeek, onChange = { perWeek = it }, min = 1, max = 50)
            }
        }
        Text(
            text(lang, K.RestRuleUses),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
            fontWeight = FontWeight.Medium
        )
        SegmentedPillTrack(
            options = listOf(
                PillOption("male", text(lang, K.MaleRest)),
                PillOption("female", text(lang, K.FemaleRest))
            ),
            selected = sex,
            onSelect = { sex = it }
        )
        Text(
            text(lang, K.RestRuleExplain),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp, lineHeight = 17.sp
        )
        PrimaryCrimsonButton(text(lang, K.SaveLimits), enabled = !busy) {
            busy = true; note = null
            Thread {
                try {
                    Api.setLimits(quiet.trim(), km.toDouble(), perWeek, sex)
                    note = text(lang, K.Saved)
                    onSaved()
                } catch (e: Exception) {
                    note = authErrorText(e, lang)
                } finally {
                    busy = false
                }
            }.start()
        }
        if (note != null) {
            Text(note!!, color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp)
        }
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
            seenAt = clock()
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
                ReadyRow(text(lang, K.ReadyWell), readyWell) { readyWell = it }
                ReadyRow(text(lang, K.ReadyFood), readyFood) { readyFood = it }
                ReadyRow(text(lang, K.ReadyWeight), readyWeight) { readyWeight = it }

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
                    ReadyRow(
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

/**
 * The next-day check-in, asked once per donation and never with a reason box.
 *
 * It is one tap: fine, or not well. Only "not well" reaches a human, and the donor is never asked
 * to type a symptom, because a verdict is all this system is allowed to keep.
 */
@Composable
private fun NextDayCheckInCard() {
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
                    .firstOrNull {
                        val checked = it.optString("checked_in_at")
                        checked.isBlank() || checked == "null"
                    }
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
private fun DonationCertificatesCard() {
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
