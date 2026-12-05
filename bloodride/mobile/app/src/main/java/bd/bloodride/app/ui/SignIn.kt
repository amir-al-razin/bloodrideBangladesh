package bd.bloodride.app.ui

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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api

/** The same account the website uses, so there is one identity in the system, not two. */
@Composable
fun SignIn(role: String, onSignedIn: () -> Unit) {
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(
        Modifier.fillMaxSize().background(Color.White)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("BloodRide", color = Red, fontSize = 30.sp, fontWeight = FontWeight.Black)
        Text(
            if (role == "rider") "The rider console. Sign in with the account BloodRide gave you."
            else "Sign in with the same number and password you use on the website.",
            color = Grey, fontSize = 14.sp, lineHeight = 20.sp
        )
        Spacer(Modifier.height(26.dp))
        OutlinedTextField(
            value = phone, onValueChange = { phone = it }, singleLine = true,
            label = { Text("Mobile number") }, shape = RoundedCornerShape(12.dp),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password, onValueChange = { password = it }, singleLine = true,
            label = { Text("Password") }, shape = RoundedCornerShape(12.dp),
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(10.dp))
        ErrorLine(error)
        Spacer(Modifier.height(10.dp))
        Primary(if (busy) "Signing in…" else "Sign in", enabled = !busy && phone.length >= 11 && password.isNotEmpty()) {
            busy = true; error = null
            Thread {
                try {
                    Api.signIn(phone, password)
                    onSignedIn()
                } catch (e: Exception) {
                    error = e.message
                } finally {
                    busy = false
                }
            }.start()
        }
        Spacer(Modifier.height(16.dp))
        Text(
            if (role == "rider") "Demo rider: 01900000001 · password sprint2-login"
            else "Demo donor: 01800000001 · password bloodride123",
            color = Grey, fontSize = 12.sp, modifier = Modifier.align(Alignment.CenterHorizontally)
        )
    }
}
