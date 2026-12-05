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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api

val Red = Color(0xFFE11D48)
val Ink = Color(0xFF09090B)
val Grey = Color(0xFF71717A)
val Soft = Color(0xFFF4F4F5)

/** Shared bits: a card, a label, an error line, and the sign-in form both apps start with. */
@Composable
fun Card(title: String? = null, subtitle: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Surface(
        color = Color.White,
        shape = RoundedCornerShape(18.dp),
        tonalElevation = 1.dp,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (title != null) Text(title, fontWeight = FontWeight.Bold, fontSize = 17.sp)
            if (subtitle != null) Text(subtitle, color = Grey, fontSize = 13.sp)
            content()
        }
    }
}

@Composable
fun ErrorLine(message: String?) {
    if (!message.isNullOrBlank()) {
        Text(message, color = Red, fontSize = 13.sp)
    }
}

@Composable
fun Label(text: String) {
    Text(text.uppercase(), color = Grey, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
}

@Composable
fun Pill(text: String, background: Color = Soft, foreground: Color = Ink) {
    Surface(color = background, shape = RoundedCornerShape(50)) {
        Text(text, color = foreground, fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
    }
}

/** The sign-in screen. Same account the website uses, so there is one identity, not two. */
@Composable
fun SignIn(onSignedIn: () -> Unit, hint: String) {
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(
        Modifier.fillMaxSize().background(Color.White).padding(24.dp).verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Spacer(Modifier.height(40.dp))
        Text("BloodRide", color = Red, fontSize = 30.sp, fontWeight = FontWeight.Black)
        Text("Sign in with the same account you use on the website.", color = Grey, fontSize = 14.sp)

        OutlinedTextField(
            value = phone, onValueChange = { phone = it },
            label = { Text("Mobile number") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = password, onValueChange = { password = it },
            label = { Text("Password") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth()
        )
        ErrorLine(error)
        Button(
            onClick = {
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
            },
            enabled = !busy && phone.length >= 11 && password.isNotEmpty(),
            colors = ButtonDefaults.buttonColors(containerColor = Red),
            modifier = Modifier.fillMaxWidth().height(52.dp)
        ) { Text(if (busy) "Signing in…" else "Sign in", fontSize = 16.sp) }
        Text(hint, color = Grey, fontSize = 12.sp)
    }
}

@Composable
fun Header(title: String, subtitle: String?, onSignOut: () -> Unit, extra: (@Composable () -> Unit)? = null) {
    Column(Modifier.padding(top = 8.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.Bold, fontSize = 19.sp)
                if (subtitle != null) Text(subtitle, color = Grey, fontSize = 12.sp)
            }
            extra?.invoke()
            TextButton(onClick = onSignOut) { Text("Sign out", color = Grey, fontSize = 13.sp) }
        }
    }
}
