package bd.bloodride.app

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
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
import bd.bloodride.app.ui.DonorApp
import bd.bloodride.app.ui.ErrorLine
import bd.bloodride.app.ui.Grey
import bd.bloodride.app.ui.Red
import bd.bloodride.app.ui.RiderApp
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
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)

        setContent {
            MaterialTheme {
                Surface(color = Color(0xFFF4F4F5)) {
                    Root(
                        role = Api.appRole,
                        onSignedOut = { }
                    )
                }
            }
        }
    }
}

@Composable
private fun Root(role: String, onSignedOut: () -> Unit) {
    var state by remember { mutableStateOf("checking") }
    var error by remember { mutableStateOf<String?>(null) }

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

        "signed-out" -> SignIn(
            onSignedIn = { state = "signed-in" },
            hint = if (role == "rider") "Demo rider: 01900000001 · password sprint2-login"
            else "Demo donor: 01800000001 · password bloodride123"
        )

        else -> if (role == "rider") {
            RiderApp(onSignedOut = { Api.signOut(); state = "signed-out"; onSignedOut() })
        } else {
            DonorApp(onSignedOut = { Api.signOut(); state = "signed-out"; onSignedOut() })
        }
    }
}
