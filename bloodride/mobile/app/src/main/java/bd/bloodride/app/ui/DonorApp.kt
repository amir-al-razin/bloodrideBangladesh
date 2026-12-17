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
import org.json.JSONArray
import org.json.JSONObject

/** The donor's app. One question per screen: is there anything for me to do, and what is it. */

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
    val communityName = p?.txt("community")?.ifBlank { null }
    AppShell(
        title = "BloodRide",
        subtitle = p?.txt("full_name")?.ifBlank { null }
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
                    val name = r.txt("community").ifBlank { null }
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
    var quiet by remember { mutableStateOf(p.txt("quiet_hours")) }
    var km by remember { mutableStateOf(p.optString("max_km", "15").toDoubleOrNull()?.toInt() ?: 15) }
    var perWeek by remember { mutableStateOf(p.optInt("alerts_per_week", 6)) }
    var sex by remember { mutableStateOf(p.txt("sex").takeIf { it == "female" } ?: "male") }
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

