package bd.bloodride.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Three screens, once, before anything else. The complaint that produced this file was fair:
 * a donor opened the app and could not tell what it does or what to do next. Nothing here is
 * a feature; it is the explanation the product owed the person using it.
 */
private data class Slide(val kicker: String, val title: String, val body: String, val foot: String)

private val DONOR_SLIDES = listOf(
    Slide(
        "BLOOD IS FREE",
        "You give blood.\nWe do the rest.",
        "When a hospital-approved request matches your blood group near you, we send it to you. " +
            "If you say yes, a rider comes to your door, takes you to the blood bank and brings you home. " +
            "You pay nothing, ever.",
        "Nobody can buy blood here, and nobody is paid for it."
    ),
    Slide(
        "HOW IT ARRIVES",
        "A few alerts\na week. Never more.",
        "You decide how often we may ask, how far you will travel, and when to stay quiet. " +
            "Your phone number is never shown to a family: you talk through short messages in here, " +
            "and the thread closes when the donation is done.",
        "Everything on this screen is your choice, and you can change it any time."
    ),
    Slide(
        "ON THE DAY",
        "Three codes.\nOne quiet ride.",
        "A rider shows you a pickup code, you show the blood bank counter an arrival code, and a " +
            "drop-off code closes the trip. Then you rest for twenty minutes, and the ride home is already booked.",
        "If anything feels wrong, one press asks our team to call you."
    ),
)

private val RIDER_SLIDES = listOf(
    Slide(
        "WHY THIS EXISTS",
        "Move the donor.\nThat is the whole job.",
        "Willing donors drop out in Dhaka because getting to the hospital is a nightmare. You are the " +
            "reason they do not. Pick up, ride, wait, bring them home. Two hours of your day, one life.",
        "You are introduced to the donor by first name and a code. Never a phone number."
    ),
    Slide(
        "BEFORE YOU RIDE",
        "Spare helmet.\nCharged phone.",
        "Every trip starts with a two-item checklist. The donor reads you four digits before they get " +
            "on the bike, and the blood bank confirms the arrival. The app keeps the fare and the record; " +
            "you keep your hands on the handlebars.",
        "One active trip at a time. The app will not offer you a second."
    ),
    Slide(
        "THE MONEY",
        "Paid per leg,\nby the family.",
        "The fare is quoted before you accept and recorded when the trip closes, both legs. " +
            "You never take money from a donor, and a donor never pays. If the rest runs over twenty " +
            "minutes, the app shows you exactly how long is left.",
        "Blood is free. Your time is not, and that is not a contradiction."
    ),
)

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
fun Onboarding(role: String, onDone: () -> Unit) {
    val slides = if (role == "rider") RIDER_SLIDES else DONOR_SLIDES
    val pager = rememberPagerState(pageCount = { slides.size })
    val scope = rememberCoroutineScope()

    Column(
        Modifier.fillMaxSize().background(Color.White)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .padding(horizontal = 24.dp, vertical = 16.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("BloodRide", color = Red, fontSize = 18.sp, fontWeight = FontWeight.Black)
            Spacer(Modifier.weight(1f))
            TextButton(onClick = onDone) { Text("Skip", color = Grey, fontSize = 13.sp) }
        }

        HorizontalPager(state = pager, modifier = Modifier.weight(1f)) { index ->
            val s = slides[index]
            Column(
                Modifier.fillMaxSize().padding(top = 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                Text(s.kicker, color = Red, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                Text(s.title, fontSize = 30.sp, fontWeight = FontWeight.Black, lineHeight = 36.sp, color = Ink)
                Text(s.body, fontSize = 15.sp, lineHeight = 23.sp, color = Color(0xFF3F3F46))
                Surface(color = Soft, shape = RoundedCornerShape(14.dp)) {
                    Text(s.foot, color = Grey, fontSize = 12.sp, lineHeight = 17.sp,
                        modifier = Modifier.padding(14.dp))
                }
            }
        }

        Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), horizontalArrangement = Arrangement.Center) {
            slides.indices.forEach { i ->
                Box(
                    Modifier.padding(horizontal = 4.dp).size(if (i == pager.currentPage) 20.dp else 8.dp, 8.dp)
                        .background(if (i == pager.currentPage) Red else Line, RoundedCornerShape(50))
                )
            }
        }

        val last = pager.currentPage == slides.size - 1
        Button(
            onClick = {
                if (last) onDone() else scope.launch { pager.animateScrollToPage(pager.currentPage + 1) }
            },
            colors = ButtonDefaults.buttonColors(containerColor = Red),
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth().height(54.dp)
        ) { Text(if (last) "I understand, let me in" else "Next", fontSize = 16.sp, fontWeight = FontWeight.Bold) }

        Text(
            "Blood is always free. Nobody may ask you for money for it.",
            color = Grey, fontSize = 11.sp, textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(top = 10.dp)
        )
    }
}
