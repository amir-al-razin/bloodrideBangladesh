package bd.bloodride.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.data.Api
import kotlin.concurrent.thread

/**
 * Account safety, the two things a donor or a rider needs and nobody else can do for them.
 *
 * Both actions are optional and both say out loud what the server answered. A deployment that has
 * not switched OTP on yet answers 404, and the card shows that sentence instead of a spinner that
 * never ends, because a half-built feature should look half-built, not broken.
 *
 * The two panels sit behind one segmented pill track, so this section is one calm block instead of
 * two stacked cards competing for the same attention.
 */
@Composable
fun AccountSecurityPanel(phone: String, verified: Boolean?, mustChangePassword: Boolean = false) {
    val lang = LocalAppLang.current
    var section by remember { mutableStateOf("phone") }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        SegmentedPillTrack(
            options = listOf(
                PillOption("phone", text(lang, K.AccountPhone)),
                PillOption("password", text(lang, K.Password))
            ),
            selected = section,
            onSelect = { section = it }
        )
        if (section == "phone") {
            PhoneVerificationCard(phone, verified, mustChangePassword)
        } else {
            ChangePasswordCard()
        }
    }
}

@Composable
fun PhoneVerificationCard(phone: String, verified: Boolean?, mustChangePassword: Boolean = false) {
    val lang = LocalAppLang.current
    var code by remember { mutableStateOf("") }
    var requested by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }

    StoneCard {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Text(
                text(lang, K.YourNumber),
                fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
                fontSize = 17.sp, color = Obsidian
            )
            Spacer(Modifier.weight(1f))
            if (verified == true) Pill(text(lang, K.Verified), EmeraldSoft, Emerald)
            else if (verified == false) Pill(text(lang, K.NotVerified), OchreSoft, Ochre)
        }
        Text(
            phone.ifBlank { text(lang, K.NoNumber) },
            color = Obsidian, fontFamily = PlexMono, fontSize = 16.sp, fontWeight = FontWeight.SemiBold
        )
        Text(
            text(lang, K.PhoneExplain),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )
        if (mustChangePassword) {
            Note(text(lang, K.MustChange), "warn")
        }
        ErrorLine(error)
        Note(note)

        if (!requested) {
            SecondaryTonalButton(
                text(lang, K.VerifyPhone),
                enabled = !busy && phone.isNotBlank()
            ) {
                busy = true; error = null; note = null
                thread {
                    try {
                        val r = Api.requestOtp(phone, "verify_phone")
                        val devCode = r.optString("dev_otp").takeIf { it.isNotBlank() && it != "null" }
                        note = if (devCode != null) {
                            // Sandbox only: the API returns the code so a demo works without an SMS account.
                            text(lang, K.DevCode, devCode)
                        } else {
                            text(lang, K.CodeSentFew)
                        }
                        requested = true
                    } catch (e: Exception) {
                        error = accountErrorText(e, lang)
                    } finally {
                        busy = false
                    }
                }.start()
            }
        } else {
            Text(
                text(lang, K.TypeSmsSix),
                color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
            )
            PinPad(value = code, onValueChange = { code = it }, length = 6)
            PrimaryCrimsonButton(
                text(lang, K.ConfirmCode),
                enabled = !busy && code.length >= 4
            ) {
                busy = true; error = null; note = null
                thread {
                    try {
                        Api.verifyOtp(phone, code, "verify_phone")
                        note = text(lang, K.NumberVerified)
                        code = ""
                        requested = false
                    } catch (e: Exception) {
                        error = accountErrorText(e, lang)
                    } finally {
                        busy = false
                    }
                }.start()
            }
            SecondaryTonalButton(text(lang, K.SendNewCode)) {
                busy = true; error = null; note = null
                thread {
                    try {
                        Api.requestOtp(phone, "verify_phone")
                        note = text(lang, K.NewCodeOnWay)
                    } catch (e: Exception) {
                        error = accountErrorText(e, lang)
                    } finally {
                        busy = false
                    }
                }.start()
            }
        }
    }
}

@Composable
fun ChangePasswordCard() {
    val lang = LocalAppLang.current
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }

    StoneCard {
        Text(
            text(lang, K.Password),
            fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp, color = Obsidian
        )
        Text(
            text(lang, K.PasswordExplain),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp
        )
        ErrorLine(error)
        Note(note)
        TonalTextField(
            value = current,
            onValueChange = { current = it },
            label = text(lang, K.CurrentPassword),
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
        )
        TonalTextField(
            value = next,
            onValueChange = { next = it },
            label = text(lang, K.NewPassword),
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
        )
        TonalTextField(
            value = again,
            onValueChange = { again = it },
            label = text(lang, K.NewPasswordAgain),
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
        )
        PrimaryCrimsonButton(
            text(lang, K.ChangePassword),
            enabled = !busy && current.isNotEmpty() && next.length >= 8 && next == again
        ) {
            busy = true; error = null; note = null
            thread {
                try {
                    val r = Api.changePassword(current, next)
                    if (r.has("changed") && !r.optBoolean("changed")) {
                        error = text(lang, K.ErrCurrentMismatch)
                    } else {
                        note = text(lang, K.PasswordChanged)
                        current = ""; next = ""; again = ""
                    }
                } catch (e: Exception) {
                    error = accountErrorText(e, lang)
                } finally {
                    busy = false
                }
            }.start()
        }
        if (next.isNotEmpty() && again.isNotEmpty() && next != again) {
            Text(
                text(lang, K.ErrPasswordMismatch),
                color = CrimsonPressed, fontFamily = LocalBodyFamily.current, fontSize = 13.sp
            )
        }
        Spacer(Modifier.height(2.dp))
    }
}
