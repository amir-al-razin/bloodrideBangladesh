package bd.bloodride.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import bd.bloodride.app.data.DeepLinks
import bd.bloodride.app.data.LocationReporter
import bd.bloodride.app.data.PushTokenManager
import bd.bloodride.app.ui.BloodRideTheme
import bd.bloodride.app.ui.Crimson
import bd.bloodride.app.ui.DmSans
import bd.bloodride.app.ui.DonorApp
import bd.bloodride.app.ui.ErrorLine
import bd.bloodride.app.ui.Muted
import bd.bloodride.app.ui.Obsidian
import bd.bloodride.app.ui.Paper
import bd.bloodride.app.ui.RiderApp
import bd.bloodride.app.ui.Sora
import bd.bloodride.app.ui.Onboarding
import bd.bloodride.app.ui.SignIn
import kotlin.concurrent.thread

/**
 * One binary per role, from one codebase. The donor flavor never contains the rider console and the
 * rider flavor never contains the donor's requests: the screen graph is chosen from the flavor, and
 * the server checks the role again on every call.
 */
class MainActivity : ComponentActivity() {

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    // A tapped notification, kept as observable state rather than a one-time intent read: a cold
    // start and a warm resume then travel the same road, and the screens react to the change.
    private var pendingTarget by mutableStateOf<String?>(null)
    private var pendingSeq by mutableStateOf(0)

    /**
     * Read the request/mission/link this intent carries. Called for the launch intent and again in
     * onNewIntent, which is where a warm app receives a notification because Push.kt sets
     * CLEAR_TOP or SINGLE_TOP. A link for the other role is ignored, never guessed at.
     */
    private fun readIntent(intent: Intent?) {
        val target = DeepLinks.targetForRole(
            role = Api.appRole,
            requestId = intent?.getStringExtra(DeepLinks.REQUEST_EXTRA),
            missionId = intent?.getStringExtra(DeepLinks.MISSION_EXTRA),
            url = intent?.getStringExtra(DeepLinks.URL_EXTRA) ?: intent?.dataString
        ) ?: return
        pendingTarget = target
        // The same target twice in a row is still a new tap: the counter makes it observable.
        pendingSeq += 1
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        readIntent(intent)
    }

    /** A grant that arrives after the first fix attempt is still a fix: restart the reporter. */
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 4711 && grantResults.isNotEmpty() &&
            grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            if (Api.appRole == "rider") LocationReporter.start(this)
            else LocationReporter.startForDonor(this)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        // Request the highest refresh rate supported by the display (e.g. 120 Hz on HyperOS/MIUI).
        runCatching {
            val modes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                display?.supportedModes
            } else {
                @Suppress("DEPRECATION")
                windowManager.defaultDisplay?.supportedModes
            }
            val best = modes?.maxByOrNull { it.refreshRate }
            if (best != null) {
                window.attributes = window.attributes.apply {
                    preferredDisplayModeId = best.modeId
                }
            }
        }
        if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)

        // the rider app reports position while a trip is open; the server refuses it otherwise
        if (Api.appRole == "rider") LocationReporter.start(this)

        // A tap that started the app cold, read exactly as a warm one is: the notification extras,
        // the /alert/ and /trip/ links, and the app's own scheme. Never behind VERIFY_HOOKS.
        readIntent(intent)

        // verification build only: sign in and open a screen from the launch intent, because this
        // device refuses adb input injection. Absent from every normal build.
        if (BuildConfig.VERIFY_HOOKS) {
            intent.getStringExtra("br_phone")?.let { phone ->
                intent.getStringExtra("br_password")?.let { pw ->
                    // off the main thread, and waited for: HttpURLConnection refuses to run on main
                    val job = Thread { runCatching { Api.signIn(phone, pw) } }
                    job.start()
                    job.join(5000)
                }
            }
            intent.getStringExtra("br_open")?.let { opened ->
                if (pendingTarget == null) {
                    pendingTarget = opened
                    pendingSeq += 1
                }
            }
        }

        setContent {
            // The one language choice, read before the first frame and written through the pill.
            // Everything below it (theme, type, every screen) reads this and cannot disagree.
            val context = androidx.compose.ui.platform.LocalContext.current
            var lang by remember { mutableStateOf(bd.bloodride.app.ui.LangPrefs.read(context)) }
            BloodRideTheme(lang = lang) {
                CompositionLocalProvider(
                    bd.bloodride.app.ui.LocalAppLang provides lang,
                    bd.bloodride.app.ui.LocalSetAppLang provides { next ->
                        lang = next
                        bd.bloodride.app.ui.LangPrefs.write(context, next)
                    }
                ) {
                    Surface(color = Paper, modifier = Modifier.fillMaxSize()) {
                        Root(
                            role = Api.appRole,
                            startAt = pendingTarget,
                            startSeq = pendingSeq,
                            onSignedOut = { }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Root(role: String, startAt: String?, startSeq: Int, onSignedOut: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val lang = bd.bloodride.app.ui.LocalAppLang.current
    val prefs = remember { context.getSharedPreferences("bloodride", android.content.Context.MODE_PRIVATE) }
    var onboarded by remember { mutableStateOf(prefs.getBoolean("onboarded_$role", false)) }
    var state by remember { mutableStateOf("checking") }
    var error by remember { mutableStateOf<String?>(null) }

    // three screens, once. A donor who opens this cold should not have to guess what it is for.
    if (!onboarded) {
        Onboarding(role) {
            prefs.edit().putBoolean("onboarded_$role", true).apply()
            onboarded = true
        }
        return
    }

    LaunchedEffect(Unit) {
        thread {
            try {
                state = if (Api.me() == null) "signed-out" else "signed-in"
            } catch (e: Exception) {
                error = bd.bloodride.app.ui.authErrorText(e, lang)
                state = "signed-out"
            }
        }
    }

    // Bug 3: with a Firebase config present, this is where the phone becomes reachable while the
    // app is closed. With no config it does nothing and the foreground poll carries on.
    LaunchedEffect(state) {
        if (state == "signed-in") PushTokenManager.register(context)
    }

    when (state) {
        "checking" -> Column(
            Modifier.fillMaxSize().background(Paper).windowInsetsPadding(WindowInsets.safeDrawing),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                Modifier.size(44.dp).background(Crimson, androidx.compose.foundation.shape.RoundedCornerShape(13.dp)),
                contentAlignment = Alignment.Center
            ) {
                Text("B", color = Paper, fontFamily = Sora, fontWeight = FontWeight.Bold, fontSize = 22.sp)
            }
            Spacer(Modifier.height(14.dp))
            Text(
                "BloodRide", color = Obsidian, fontFamily = Sora,
                fontSize = 24.sp, fontWeight = FontWeight.Bold
            )
            Spacer(Modifier.height(6.dp))
            Text(
                bd.bloodride.app.ui.loc(bd.bloodride.app.ui.K.Wait),
                color = Muted, fontFamily = bd.bloodride.app.ui.LocalBodyFamily.current,
                fontSize = 13.sp
            )
            Spacer(Modifier.height(12.dp))
            ErrorLine(error)
        }

        "signed-out" -> SignIn(role = role, onSignedIn = { state = "signed-in" })

        else -> if (role == "rider") {
            RiderApp(startAt = startAt, startSeq = startSeq, onSignedOut = {
                signOut(context) { state = "signed-out"; onSignedOut() }
            })
        } else {
            DonorApp(startAt = startAt, startSeq = startSeq, onSignedOut = {
                signOut(context) { state = "signed-out"; onSignedOut() }
            })
        }
    }
}

/**
 * Signing out touches the network twice (deactivate the push token, then end the session), in that
 * order, and neither may run on the main thread. The session cookie is still valid for the DELETE.
 */
private fun signOut(context: android.content.Context, onDone: () -> Unit) {
    thread {
        PushTokenManager.clear(context)
        Api.signOut()
        onDone()
    }
}
