package bd.bloodride.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

/**
 * Three screens, once, before anything else. The complaint that produced this file was fair:
 * a donor opened the app and could not tell what it does or what to do next. Nothing here is
 * a feature; it is the explanation the product owed the person using it.
 *
 * The fourth slide is the honest one about permissions: what location is used for, what a
 * notification means, and that both can be switched off without losing the account.
 */
private data class Slide(val kicker: K, val title: K, val body: K, val foot: K)

private val DONOR_SLIDES = listOf(
    Slide(K.ObD1Kicker, K.ObD1Title, K.ObD1Body, K.ObD1Foot),
    Slide(K.ObD2Kicker, K.ObD2Title, K.ObD2Body, K.ObD2Foot),
    Slide(K.ObD3Kicker, K.ObD3Title, K.ObD3Body, K.ObD3Foot),
    Slide(K.ObD4Kicker, K.ObD4Title, K.ObD4Body, K.ObD4Foot)
)

private val RIDER_SLIDES = listOf(
    Slide(K.ObR1Kicker, K.ObR1Title, K.ObR1Body, K.ObR1Foot),
    Slide(K.ObR2Kicker, K.ObR2Title, K.ObR2Body, K.ObR2Foot),
    Slide(K.ObR3Kicker, K.ObR3Title, K.ObR3Body, K.ObR3Foot),
    Slide(K.ObR4Kicker, K.ObR4Title, K.ObR4Body, K.ObR4Foot)
)

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
fun Onboarding(role: String, onDone: () -> Unit) {
    val lang = LocalAppLang.current
    val setLang = LocalSetAppLang.current
    val slides = if (role == "rider") RIDER_SLIDES else DONOR_SLIDES
    val pager = rememberPagerState(pageCount = { slides.size })
    val scope = rememberCoroutineScope()

    Column(
        Modifier.fillMaxSize().background(Paper)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .padding(horizontal = 22.dp, vertical = 14.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(28.dp).background(Crimson, RoundedCornerShape(9.dp)),
                contentAlignment = Alignment.Center
            ) {
                Text("B", color = Paper, fontFamily = Sora, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            }
            Spacer(Modifier.width(10.dp))
            Text(
                "BloodRide", color = Obsidian, fontFamily = LocalHeadingFamily.current,
                fontSize = 18.sp, fontWeight = FontWeight.Bold
            )
            Spacer(Modifier.weight(1f))
            LangPill(lang = lang, onToggle = { setLang(lang.next()) })
            Spacer(Modifier.width(6.dp))
            TextButton(onClick = onDone) {
                Text(
                    text(lang, K.ObSkip), color = Muted,
                    fontFamily = LocalBodyFamily.current, fontSize = 13.sp
                )
            }
        }

        HorizontalPager(state = pager, modifier = Modifier.weight(1f)) { index ->
            val s = slides[index]
            Column(
                Modifier.fillMaxSize().padding(top = 26.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                Text(
                    text(lang, s.kicker),
                    color = Crimson, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = if (lang == AppLang.BN) 0.sp else 1.2.sp,
                    lineHeight = 17.sp
                )
                Text(
                    text(lang, s.title),
                    fontFamily = LocalHeadingFamily.current, fontSize = 28.sp,
                    fontWeight = FontWeight.Bold,
                    lineHeight = if (lang == AppLang.BN) 38.sp else 34.sp,
                    letterSpacing = if (lang == AppLang.BN) 0.sp else (-0.5).sp,
                    color = Obsidian
                )
                Text(
                    text(lang, s.body),
                    fontFamily = LocalBodyFamily.current, fontSize = 15.sp, lineHeight = 23.sp,
                    color = Muted
                )
                StoneCard {
                    Text(
                        text(lang, s.foot),
                        color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                        lineHeight = 19.sp
                    )
                }
            }
        }

        Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.Center) {
            slides.indices.forEach { i ->
                val on = i == pager.currentPage
                Box(
                    Modifier
                        .padding(horizontal = 4.dp)
                        .size(if (on) 20.dp else 8.dp, 8.dp)
                        .background(if (on) Crimson else Hairline, RoundedCornerShape(999.dp))
                )
            }
        }

        val last = pager.currentPage == slides.size - 1
        PrimaryCrimsonButton(
            if (last) text(lang, K.ObStart) else text(lang, K.ObNext)
        ) {
            if (last) onDone() else scope.launch { pager.animateScrollToPage(pager.currentPage + 1) }
        }

        Text(
            text(lang, K.ObFreeNote),
            color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp,
            lineHeight = 17.sp, textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(top = 12.dp)
        )
    }
}
