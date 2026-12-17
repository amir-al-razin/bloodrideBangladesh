package bd.bloodride.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import bd.bloodride.app.data.LocationReporter

/**
 * The same account the website uses, so there is one identity in the system, not two.
 *
 * Two ways in, because a rider's hands are busy and a password is long: the password they were
 * given, or a six-digit code by SMS in a pad they can tap with a thumb. Both open the same
 * thirty-day session, and neither tells the server anything the other does not.
 *
 * A donor can also open an account here, with the same four facts the website asks for. A rider
 * cannot: ops creates rider accounts, and this screen says so instead of pretending.
 */
@Composable
fun SignIn(role: String, onSignedIn: () -> Unit) {
    val lang = LocalAppLang.current
    val setLang = LocalSetAppLang.current
    var signingUp by remember { mutableStateOf(false) }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var fullName by remember { mutableStateOf("") }
    var group by remember { mutableStateOf("O+") }
    var invite by remember { mutableStateOf("") }
    var mode by remember { mutableStateOf("password") }
    var code by remember { mutableStateOf("") }
    var codeSent by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }

    Column(
        Modifier.fillMaxSize().background(Paper)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(44.dp).background(Crimson, RoundedCornerShape(13.dp)),
                contentAlignment = Alignment.Center
            ) {
                Text("B", color = Paper, fontFamily = Sora, fontWeight = FontWeight.Bold, fontSize = 22.sp)
            }
            Spacer(Modifier.width(4.dp))
            Spacer(Modifier.weight(1f))
            LangPill(lang = lang, onToggle = { setLang(lang.next()) })
        }
        Spacer(Modifier.height(16.dp))
        Text(
            "BloodRide",
            color = Obsidian, fontFamily = LocalHeadingFamily.current, fontSize = 28.sp,
            fontWeight = FontWeight.Bold, letterSpacing = if (lang == AppLang.BN) 0.sp else (-0.6).sp
        )
        Text(
            text(lang, if (role == "rider") K.SignInRiderLead else K.SignInDonorLead),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 15.sp, lineHeight = 22.sp
        )
        Spacer(Modifier.height(22.dp))

        if (signingUp && role != "rider") {
            SignupForm(
                fullName = fullName,
                onFullName = { fullName = it },
                phone = phone,
                onPhone = { phone = it.filter { c -> c.isDigit() || c == '+' }.take(14) },
                password = password,
                onPassword = { password = it },
                group = group,
                onGroup = { group = it },
                invite = invite,
                onInvite = { invite = it.uppercase().filter { c -> c.isLetterOrDigit() || c == '-' }.take(20) },
                busy = busy,
                error = error,
                note = note,
                onCreate = {
                    busy = true; error = null; note = null
                    Thread {
                        try {
                            // A sign-up needs a place inside Bangladesh. The last fix is honest;
                            // Dhaka's centre is the calm fallback when there is no fix yet.
                            val fix = LocationReporter.latest.value
                            Api.signUp(
                                fullName = fullName,
                                phone = phone,
                                password = password,
                                bloodGroup = group,
                                lat = fix?.first ?: 23.8103,
                                lng = fix?.second ?: 90.4125,
                                inviteCode = invite.ifBlank { null }
                            )
                            onSignedIn()
                        } catch (e: Exception) {
                            error = authErrorText(e, lang)
                        } finally {
                            busy = false
                        }
                    }.start()
                }
            )
            TextButton(
                onClick = { signingUp = false; error = null; note = null },
                contentPadding = PaddingValues(horizontal = 4.dp)
            ) {
                Text(
                    text(lang, K.HaveAccount),
                    color = Obsidian, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        } else {
            SegmentedPillTrack(
                options = listOf(
                    PillOption("password", text(lang, K.Password)),
                    PillOption("code", text(lang, K.SmsCode))
                ),
                selected = mode,
                onSelect = { mode = it; error = null; note = null }
            )
            Spacer(Modifier.height(14.dp))
            TonalTextField(
                value = phone,
                onValueChange = { phone = it.filter { c -> c.isDigit() || c == '+' }.take(14) },
                label = text(lang, K.MobileNumber),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                textStyle = mono(16, FontWeight.Medium)
            )
            Spacer(Modifier.height(12.dp))

            if (mode == "password") {
                TonalTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = text(lang, K.Password),
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
                )
                Spacer(Modifier.height(12.dp))
                ErrorLine(error)
                Note(note)
                Spacer(Modifier.height(12.dp))
                PrimaryCrimsonButton(
                    if (busy) text(lang, K.SigningIn) else text(lang, K.SignIn),
                    enabled = !busy && phone.length >= 11 && password.isNotEmpty()
                ) {
                    busy = true; error = null; note = null
                    Thread {
                        try {
                            Api.signIn(phone, password)
                            onSignedIn()
                        } catch (e: Exception) {
                            error = authErrorText(e, lang)
                        } finally {
                            busy = false
                        }
                    }.start()
                }
            } else {
                ErrorLine(error)
                Note(note)
                Spacer(Modifier.height(12.dp))
                if (!codeSent) {
                    SecondaryTonalButton(
                        if (busy) text(lang, K.Sending) else text(lang, K.SendCode),
                        enabled = !busy && phone.length >= 11
                    ) {
                        busy = true; error = null; note = null
                        Thread {
                            try {
                                val r = Api.requestOtp(phone, "login")
                                val dev = r.optString("dev_otp").takeIf { it.isNotBlank() && it != "null" }
                                note = if (dev != null) {
                                    text(lang, K.DevCode, dev)
                                } else {
                                    text(lang, K.CodeSent)
                                }
                                codeSent = true
                            } catch (e: Exception) {
                                error = authErrorText(e, lang)
                            } finally {
                                busy = false
                            }
                        }.start()
                    }
                } else {
                    Text(
                        text(lang, K.TypeSixDigits, phone),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                    )
                    Spacer(Modifier.height(8.dp))
                    PinPad(value = code, onValueChange = { code = it }, length = 6)
                    Spacer(Modifier.height(12.dp))
                    PrimaryCrimsonButton(
                        if (busy) text(lang, K.Checking) else text(lang, K.SignInWithCode),
                        enabled = !busy && code.length == 6
                    ) {
                        busy = true; error = null; note = null
                        Thread {
                            try {
                                val r = Api.verifyOtp(phone, code, "login")
                                if (r.optBoolean("signed_in", false)) {
                                    onSignedIn()
                                } else {
                                    error = authErrorText(
                                        Api.Failure(400, "invalid_otp", text(lang, K.CodeDidNotSignIn)),
                                        lang
                                    )
                                }
                            } catch (e: Exception) {
                                error = authErrorText(e, lang)
                                code = ""
                            } finally {
                                busy = false
                            }
                        }.start()
                    }
                    TextButton(
                        onClick = { codeSent = false; code = ""; error = null },
                        contentPadding = PaddingValues(horizontal = 4.dp)
                    ) {
                        Text(
                            text(lang, K.SendNewCode),
                            color = Obsidian, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }

            Spacer(Modifier.height(14.dp))
            if (role == "rider") {
                Text(
                    text(lang, K.RiderAccountsFromOps),
                    color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                    lineHeight = 19.sp
                )
            } else {
                TextButton(
                    onClick = { signingUp = true; error = null; note = null },
                    contentPadding = PaddingValues(horizontal = 4.dp)
                ) {
                    Text(
                        text(lang, K.NewAccount),
                        color = CrimsonPressed, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        }

        Spacer(Modifier.height(18.dp))
        Text(
            if (role == "rider") text(lang, K.DemoRider, "01900000001", "sprint2-login")
            else text(lang, K.DemoDonor, "01800000001", "bloodride123"),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
            lineHeight = 17.sp, textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth()
        )
    }
}

/**
 * The four facts the register_donor routine needs, plus the optional circle code. Nothing here is
 * invented: the server refuses a duplicate number, an unknown group, or a used-up invite code, and
 * the sentence it returns is the sentence under the button.
 */
@Composable
private fun SignupForm(
    fullName: String,
    onFullName: (String) -> Unit,
    phone: String,
    onPhone: (String) -> Unit,
    password: String,
    onPassword: (String) -> Unit,
    group: String,
    onGroup: (String) -> Unit,
    invite: String,
    onInvite: (String) -> Unit,
    busy: Boolean,
    error: String?,
    note: String?,
    onCreate: () -> Unit
) {
    val lang = LocalAppLang.current
    Text(
        text(lang, K.SignupTitle),
        color = Obsidian, fontFamily = LocalHeadingFamily.current, fontSize = 19.sp,
        fontWeight = FontWeight.Bold
    )
    Spacer(Modifier.height(8.dp))
    Text(
        text(lang, K.SignupNote),
        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
    )
    Spacer(Modifier.height(12.dp))
    TonalTextField(value = fullName, onValueChange = onFullName, label = text(lang, K.FullName))
    Spacer(Modifier.height(10.dp))
    TonalTextField(
        value = phone, onValueChange = onPhone, label = text(lang, K.MobileNumber),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
        textStyle = mono(16, FontWeight.Medium)
    )
    Spacer(Modifier.height(10.dp))
    TonalTextField(
        value = password, onValueChange = onPassword, label = text(lang, K.Password),
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
    )
    // The backend refuses fewer than eight characters (BR051). Say the rule here, so the form and
    // the server cannot disagree about a password the person just chose.
    Text(
        text(lang, K.PasswordAtLeast8),
        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp, lineHeight = 17.sp
    )
    Spacer(Modifier.height(12.dp))
    Text(
        text(lang, K.BloodGroup),
        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
        fontWeight = FontWeight.Medium
    )
    Spacer(Modifier.height(6.dp))
    BloodGroupSelector(groups = BloodGroups, selected = group, onSelect = onGroup)
    Spacer(Modifier.height(12.dp))
    TonalTextField(
        value = invite, onValueChange = onInvite, label = text(lang, K.InviteOptional),
        textStyle = mono(15, FontWeight.Bold)
    )
    Spacer(Modifier.height(12.dp))
    ErrorLine(error)
    Note(note)
    Spacer(Modifier.height(12.dp))
    PrimaryCrimsonButton(
        if (busy) text(lang, K.Creating) else text(lang, K.CreateAccount),
        enabled = !busy && fullName.trim().length >= 2 && phone.length >= 11 && password.length >= 8
    ) { onCreate() }
}
