package bd.bloodride.app

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import bd.bloodride.app.data.LocationReporter
import bd.bloodride.app.ui.DonorApp
import bd.bloodride.app.ui.ErrorLine
import bd.bloodride.app.ui.Grey
import bd.bloodride.app.ui.Red
import bd.bloodride.app.ui.RiderApp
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

        // verification build only: sign in and open a screen from the launch intent, because this
        // device refuses adb input injection. Absent from every normal build.
        var startAt: String? = null
        if (BuildConfig.VERIFY_HOOKS) {
            intent.getStringExtra("br_phone")?.let { phone ->
                intent.getStringExtra("br_password")?.let { pw ->
                    // off the main thread, and waited for: HttpURLConnection refuses to run on main
                    val job = Thread { runCatching { Api.signIn(phone, pw) } }
                    job.start()
                    job.join(5000)
                }
            }
            startAt = intent.getStringExtra("br_open")
        }
        val openAt = startAt

        setContent {
            MaterialTheme {
                Surface(color = Color(0xFFF4F4F5), modifier = Modifier.fillMaxSize()) {
                    Root(role = Api.appRole, startAt = openAt, onSignedOut = { })
                }
            }
        }
    }
}

@Composable
private fun Root(role: String, startAt: String?, onSignedOut: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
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
                error = e.message
                state = "signed-out"
            }
        }
    }

    when (state) {
        "checking" -> Column(
            Modifier.fillMaxSize().background(Color.White),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text("BloodRide", color = Red, fontSize = 26.sp, fontWeight = FontWeight.Black)
            Spacer(Modifier.height(8.dp))
            Text("one moment", color = Grey, fontSize = 13.sp)
            Spacer(Modifier.height(8.dp))
            ErrorLine(error)
        }

        "signed-out" -> SignIn(role = role, onSignedIn = { state = "signed-in" })

        else -> if (role == "rider") {
            RiderApp(startAt = startAt, onSignedOut = { Api.signOut(); state = "signed-out"; onSignedOut() })
        } else {
            DonorApp(startAt = startAt, onSignedOut = { Api.signOut(); state = "signed-out"; onSignedOut() })
        }
    }
}
