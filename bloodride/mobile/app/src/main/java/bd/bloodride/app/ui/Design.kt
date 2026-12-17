package bd.bloodride.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bd.bloodride.app.R

// =====================================================================================
// Pure Tonal Sora (S2 + B1 + P1), the same design system the web and the PWA use.
//
// Two ideas, and everything else follows from them:
//   1. A surface is either white canvas, a tonal stone card, or a solid obsidian card.
//      There is no fourth surface, and nothing on a card is ever outlined in 1dp.
//   2. A control knows which of those three surfaces it sits on, so it picks its own
//      contrast. A gray pill in a gray card is a bug the type system prevents.
// =====================================================================================

// ---- Canvas, tonal planes, ink ------------------------------------------------------
val Paper = Color(0xFFFFFFFF)
val Stone = Color(0xFFF2F4F7)
val InputBg = Color(0xFFEEF0F5)
val SecondaryCanvas = Color(0xFFE6EBF2)
val Obsidian = Color(0xFF0A0D12)
val ObsidianElevated = Color(0xFF1E2636)
val InkSoft = Color(0xFF28303F)
val DarkMuted = Color(0xFFB4BDD0)
val Muted = Color(0xFF525B6C)
val Hairline = Color(0xFFE2E6EE)

// ---- Semantic colour ----------------------------------------------------------------
val Crimson = Color(0xFFBE123C)
val CrimsonPressed = Color(0xFF9F1239)
val CrimsonSoft = Color(0xFFFFE4E8)
val Emerald = Color(0xFF13793B)
val EmeraldSoft = Color(0xFFDCFCE7)
val EmeraldOnDark = Color(0xFF6EE7B7)
val Ochre = Color(0xFFB45309)
val OchreSoft = Color(0xFFFEF3C7)
val OchreOnDark = Color(0xFFFCD34D)
val Cobalt = Color(0xFF1D4ED8)
val CobaltSoft = Color(0xFFDBEAFE)
val CobaltOnDark = Color(0xFF93C5FD)

// ---- Names the rest of the app already used, now pointing at the approved palette ----
val Red = Crimson
val RedDeep = CrimsonPressed
val Ink = Obsidian
val Grey = Muted
val Soft = Stone
val Line = Hairline
val Green = Emerald
val GreenSoft = EmeraldSoft
val Amber = Ochre
val AmberSoft = OchreSoft

// =====================================================================================
// Typography: Sora for headings, DM Sans for everything a person reads, IBM Plex Mono
// with tabular figures for every number that must not dance while it counts.
//
// The three OFL families are bundled in res/font, so a release build and an offline
// emulator render exactly the same type. If a resource were ever missing the family falls
// back to the platform sans and mono instead of failing at runtime.
// =====================================================================================

val Sora: FontFamily = runCatching {
    FontFamily(
        Font(R.font.sora_semibold, FontWeight.SemiBold),
        Font(R.font.sora_bold, FontWeight.Bold),
        Font(R.font.sora_bold, FontWeight.Black)
    )
}.getOrElse { FontFamily.SansSerif }

val DmSans: FontFamily = runCatching {
    FontFamily(
        Font(R.font.dm_sans_regular, FontWeight.Normal),
        Font(R.font.dm_sans_medium, FontWeight.Medium),
        Font(R.font.dm_sans_semibold, FontWeight.SemiBold),
        Font(R.font.dm_sans_bold, FontWeight.Bold)
    )
}.getOrElse { FontFamily.SansSerif }

val PlexMono: FontFamily = runCatching {
    FontFamily(
        Font(R.font.ibm_plex_mono_medium, FontWeight.Medium),
        Font(R.font.ibm_plex_mono_semibold, FontWeight.SemiBold),
        Font(R.font.ibm_plex_mono_bold, FontWeight.Bold)
    )
}.getOrElse { FontFamily.Monospace }

/**
 * Hind Siliguri, the OFL Bengali face, bundled for the bn interface. On an inaccessible or odd
 * device it falls back to the platform Bengali sans, which still shapes every conjunct; what is
 * never lost is [PlexMono] for digits, PINs, distances, fares and blood groups.
 */
val HindSiliguri: FontFamily = runCatching {
    FontFamily(
        Font(R.font.hind_siliguri_regular, FontWeight.Normal),
        Font(R.font.hind_siliguri_medium, FontWeight.Medium),
        Font(R.font.hind_siliguri_semibold, FontWeight.SemiBold),
        Font(R.font.hind_siliguri_bold, FontWeight.Bold)
    )
}.getOrElse { FontFamily.SansSerif }

/**
 * What a heading and a body are in the current language. Every screen already names Sora or
 * DM Sans explicitly, so the language has to travel with those names; `BloodRideTheme` provides
 * these, and `PureTonalTypography` sets them on the Material styles.
 */
val LocalHeadingFamily = staticCompositionLocalOf { Sora }
val LocalBodyFamily = staticCompositionLocalOf { DmSans }

/** Every PIN, code, countdown, distance, fare and UHID on screen is set in this style. */
val MonoNumeric: TextStyle = TextStyle(
    fontFamily = PlexMono,
    fontFeatureSettings = "tnum",
    fontWeight = FontWeight.SemiBold
)

fun mono(size: Int = 14, weight: FontWeight = FontWeight.SemiBold, color: Color = Obsidian): TextStyle =
    MonoNumeric.copy(fontSize = size.sp, fontWeight = weight, color = color)

/**
 * One calm scale, built from two families. English uses Sora + DM Sans at the approved sizes.
 * Bangla uses Hind Siliguri at the same sizes with a lineHeight of at least 1.3x, so the vowel
 * signs (ি ী ু ূ ঁ) get the vertical room they need inside a B1 pill, a KPI tile or the bottom bar.
 */
private fun tonalTypography(heading: FontFamily, body: FontFamily, bengali: Boolean): Typography {
    // Bangla needs taller lines than Latin: 1.3x is the floor, 1.35x is comfortable.
    fun height(size: Int): Int = if (bengali) (size * 1.36f).toInt() else 0
    val tracking = if (bengali) 0.sp else (-0.6).sp
    return Typography(
        headlineLarge = TextStyle(
            fontFamily = heading, fontWeight = FontWeight.Bold,
            fontSize = 28.sp,
            lineHeight = if (bengali) height(28).sp else 34.sp,
            letterSpacing = tracking, color = Obsidian
        ),
        headlineMedium = TextStyle(
            fontFamily = heading, fontWeight = FontWeight.Bold,
            fontSize = 22.sp,
            lineHeight = if (bengali) height(22).sp else 28.sp,
            letterSpacing = if (bengali) 0.sp else (-0.4).sp, color = Obsidian
        ),
        titleLarge = TextStyle(
            fontFamily = heading, fontWeight = FontWeight.Bold,
            fontSize = 19.sp,
            lineHeight = if (bengali) height(19).sp else 25.sp,
            letterSpacing = if (bengali) 0.sp else (-0.2).sp, color = Obsidian
        ),
        titleMedium = TextStyle(
            fontFamily = heading, fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp,
            lineHeight = if (bengali) height(17).sp else 23.sp, color = Obsidian
        ),
        titleSmall = TextStyle(
            fontFamily = heading, fontWeight = FontWeight.SemiBold,
            fontSize = 14.sp,
            lineHeight = if (bengali) height(14).sp else 19.sp, color = Obsidian
        ),
        bodyLarge = TextStyle(
            fontFamily = body, fontWeight = FontWeight.Normal,
            fontSize = 16.sp,
            lineHeight = if (bengali) height(16).sp else 24.sp, color = Obsidian
        ),
        bodyMedium = TextStyle(
            fontFamily = body, fontWeight = FontWeight.Normal,
            fontSize = 14.sp,
            lineHeight = if (bengali) height(14).sp else 20.sp, color = Obsidian
        ),
        bodySmall = TextStyle(
            fontFamily = body, fontWeight = FontWeight.Normal,
            fontSize = 12.sp,
            lineHeight = if (bengali) height(12).sp else 17.sp, color = Muted
        ),
        labelLarge = TextStyle(
            fontFamily = body, fontWeight = FontWeight.SemiBold,
            fontSize = 15.sp,
            lineHeight = if (bengali) height(15).sp else 20.sp
        ),
        labelMedium = TextStyle(
            fontFamily = body, fontWeight = FontWeight.Medium,
            fontSize = 13.sp,
            lineHeight = if (bengali) height(13).sp else 18.sp
        ),
        labelSmall = TextStyle(
            fontFamily = body, fontWeight = FontWeight.Medium,
            fontSize = 12.sp,
            lineHeight = if (bengali) height(12).sp else 16.sp
        )
    )
}

val BloodRideTypography: Typography = tonalTypography(Sora, DmSans, bengali = false)

/**
 * The type system for one language. Bangla swaps Sora and DM Sans for Hind Siliguri and relaxes
 * every line; the mono family never changes, because a pin, a fare and a blood group are not prose.
 */
fun PureTonalTypography(lang: AppLang): Typography =
    if (lang == AppLang.BN) tonalTypography(HindSiliguri, HindSiliguri, bengali = true)
    else BloodRideTypography

/** The one colour scheme. Every screen sits inside this, so Material defaults match the web. */
val BloodRideColors = lightColorScheme(
    primary = Crimson,
    onPrimary = Paper,
    primaryContainer = CrimsonSoft,
    onPrimaryContainer = CrimsonPressed,
    secondary = Obsidian,
    onSecondary = Paper,
    secondaryContainer = Stone,
    onSecondaryContainer = Obsidian,
    tertiary = Cobalt,
    onTertiary = Paper,
    tertiaryContainer = CobaltSoft,
    onTertiaryContainer = Cobalt,
    background = Paper,
    onBackground = Obsidian,
    surface = Paper,
    onSurface = Obsidian,
    surfaceVariant = Stone,
    onSurfaceVariant = Muted,
    outline = Hairline,
    outlineVariant = Hairline,
    error = Crimson,
    onError = Paper,
    errorContainer = CrimsonSoft,
    onErrorContainer = CrimsonPressed,
    scrim = Obsidian
)

@Composable
fun BloodRideTheme(lang: AppLang = AppLang.EN, content: @Composable () -> Unit) {
    val typography = PureTonalTypography(lang)
    val heading = if (lang == AppLang.BN) HindSiliguri else Sora
    val body = if (lang == AppLang.BN) HindSiliguri else DmSans
    MaterialTheme(colorScheme = BloodRideColors, typography = typography) {
        // Every Text that does not name a style still reads in the body family, never in Roboto,
        // and every screen that names Sora or DM Sans gets the language's family instead.
        CompositionLocalProvider(
            LocalTextStyle provides typography.bodyMedium,
            LocalHeadingFamily provides heading,
            LocalBodyFamily provides body
        ) {
            content()
        }
    }
}

/**
 * The one-tap bilingual pill (B1: it picks its contrast from the surface it sits on).
 *
 * On the white canvas it is the one step darker than paper; inside a stone card it is paper.
 * It always shows the language you would switch to, so a Bangla reader taps "EN" and never has
 * to guess what "বাংলা" would do. It is 36dp tall so it is comfortable next to the brand mark.
 */
@Composable
fun LangPill(
    lang: AppLang = LocalAppLang.current,
    onToggle: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val setLang = LocalSetAppLang.current
    val (container, content) = secondaryTonalColors(LocalSurfaceTone.current)
    Surface(
        color = container,
        shape = PillShape,
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
        modifier = modifier.height(36.dp)
    ) {
        Box(
            Modifier
                .fillMaxHeight()
                .clickable {
                    if (onToggle != null) onToggle() else setLang(lang.next())
                }
                .padding(horizontal = 14.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                lang.toggleLabel,
                color = content,
                // Bengali needs a Bengali-capable family to draw, English needs the Latin one.
                fontFamily = if (lang == AppLang.EN) HindSiliguri else DmSans,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                lineHeight = 18.sp,
                maxLines = 1
            )
        }
    }
}

// =====================================================================================
// B1: surface-aware controls.
// =====================================================================================

/** Which of the three approved surfaces a control is drawn on. */
enum class SurfaceTone { Canvas, Stone, Dark }

val LocalSurfaceTone = staticCompositionLocalOf { SurfaceTone.Canvas }

/**
 * A secondary pill is never gray on gray. On paper it is the one step darker, on a stone card
 * it is white, and on the obsidian card it is translucent white with white type.
 */
fun secondaryTonalColors(tone: SurfaceTone): Pair<Color, Color> = when (tone) {
    SurfaceTone.Canvas -> SecondaryCanvas to Obsidian
    SurfaceTone.Stone -> Paper to Obsidian
    SurfaceTone.Dark -> Paper.copy(alpha = 0.15f) to Paper
}

/**
 * An obsidian pill placed inside an obsidian card would vanish, so it flips to a white pill
 * with ink type. Everywhere else it is ink with white type.
 */
fun obsidianButtonColors(tone: SurfaceTone): Pair<Color, Color> = when (tone) {
    SurfaceTone.Dark -> Paper to Obsidian
    else -> Obsidian to Paper
}

private val PillShape = RoundedCornerShape(999.dp)
private val TonedShape = RoundedCornerShape(14.dp)
private val FieldShape = RoundedCornerShape(12.dp)

data class NavTab(val label: String, val badge: Int = 0)

/** The eight groups, in the order the blood bank lists them. Blood groups are never translated. */
val BloodGroups = listOf("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-")

/**
 * Digits only, capped at [length]. One helper for every code a person types, so the pickup pad,
 * the drop-off pad and the two six-digit pads can never disagree about what a code is.
 */
fun sanitizePin(raw: String, length: Int = 4): String = raw.filter { it.isDigit() }.take(length)

/** P1: a slim segmented track, used for primary navigation and for two-state choices. */
data class PillOption(val key: String, val label: String)

// ---- App chrome ---------------------------------------------------------------------

/**
 * Standard app chrome: a white bar with the brand mark, the screen name, a status pill and a
 * refresh action. Primary navigation is either the segmented pill track in the header or, when
 * [bottomNav] is true, one thumb-reachable bar at the bottom of the screen. No divider boxes
 * anywhere: the chrome and the canvas are the same white surface.
 */
@Composable
fun AppShell(
    title: String,
    subtitle: String? = null,
    statusText: String? = null,
    statusPositive: Boolean = true,
    tabs: List<NavTab>,
    selectedTab: Int,
    onSelectTab: (Int) -> Unit,
    onRefresh: (() -> Unit)? = null,
    bottomNav: Boolean = false,
    headerAction: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    Scaffold(
        containerColor = Paper,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        bottomBar = {
            if (bottomNav && tabs.isNotEmpty()) {
                TonalBottomBar(tabs, selectedTab, onSelectTab)
            }
        },
        topBar = {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(Paper)
                    .windowInsetsPadding(WindowInsets.statusBars)
                    .padding(start = 18.dp, end = 10.dp, top = 10.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Box(
                        Modifier.size(30.dp).background(Crimson, RoundedCornerShape(9.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            "B", color = Paper, fontFamily = LocalHeadingFamily.current,
                            fontWeight = FontWeight.Bold, fontSize = 15.sp
                        )
                    }
                    Column(Modifier.weight(1f)) {
                        Text(
                            title, color = Obsidian, fontFamily = LocalHeadingFamily.current,
                            fontWeight = FontWeight.Bold, fontSize = 22.sp,
                            letterSpacing = (-0.4).sp,
                            maxLines = 1, overflow = TextOverflow.Ellipsis
                        )
                        if (!subtitle.isNullOrBlank()) {
                            Text(
                                subtitle, color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp,
                                maxLines = 1, overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    if (!statusText.isNullOrBlank()) {
                        Pill(
                            statusText,
                            if (statusPositive) EmeraldSoft else Stone,
                            if (statusPositive) Emerald else Muted
                        )
                    }
                    headerAction?.invoke()
                    if (onRefresh != null) {
                        IconButton(onClick = onRefresh, modifier = Modifier.size(40.dp)) {
                            Icon(
                                Icons.Rounded.Refresh,
                                contentDescription = loc(K.Refresh),
                                tint = Obsidian,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }
                if (!bottomNav && tabs.isNotEmpty()) {
                    PillTabRow(tabs, selectedTab, onSelectTab)
                }
            }
        }
    ) { innerPadding ->
        Column(
            Modifier
                .fillMaxSize()
                .background(Paper)
                .padding(innerPadding)
                // The bottom bar owns the navigation-bar inset itself when it is on screen.
                .then(if (bottomNav) Modifier else Modifier.windowInsetsPadding(WindowInsets.navigationBars))
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp)
                .padding(top = 4.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            content = content
        )
    }
}

/**
 * The bottom thumb zone: a white bar, 64dp of comfortable tap height, the active tab as a solid
 * obsidian capsule, and a crimson count badge when something is waiting for this person. A rider
 * standing beside a bike with one hand on a helmet can reach all of it without moving their grip.
 */
@Composable
fun TonalBottomBar(
    tabs: List<NavTab>,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        color = Paper,
        shadowElevation = 8.dp,
        tonalElevation = 0.dp,
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .height(64.dp)
                .padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            tabs.forEachIndexed { index, tab ->
                val on = index == selected
                Box(
                    Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .padding(horizontal = 3.dp, vertical = 9.dp)
                        .clip(PillShape)
                        .clickable { onSelect(index) },
                    contentAlignment = Alignment.Center
                ) {
                    Surface(
                        color = if (on) Obsidian else Color.Transparent,
                        shape = PillShape,
                        tonalElevation = 0.dp,
                        shadowElevation = 0.dp
                    ) {
                        Row(
                            Modifier.padding(horizontal = if (on) 14.dp else 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center
                        ) {
                            Text(
                                tab.label,
                                color = if (on) Paper else Muted,
                                fontFamily = LocalBodyFamily.current,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                lineHeight = 19.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            if (tab.badge > 0) {
                                Spacer(Modifier.width(6.dp))
                                Box(
                                    Modifier
                                        .defaultMinSize(minWidth = 20.dp, minHeight = 20.dp)
                                        .background(Crimson, PillShape)
                                        .padding(horizontal = 6.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        tab.badge.toString(),
                                        style = mono(12, FontWeight.Bold, Paper)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** The top navigation, as one pill track: the active pill is ink, everything else muted. */
@Composable
fun PillTabRow(
    tabs: List<NavTab>,
    selected: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    trackColor: Color = Stone
) {
    Surface(color = trackColor, shape = PillShape, modifier = modifier.fillMaxWidth()) {
        Row(Modifier.padding(5.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            tabs.forEachIndexed { index, tab ->
                val on = index == selected
                Row(
                    Modifier
                        .weight(1f)
                        .height(40.dp)
                        .clip(PillShape)
                        .background(if (on) Obsidian else Color.Transparent)
                        .clickable { onSelect(index) }
                        .padding(horizontal = 6.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        tab.label,
                        color = if (on) Paper else Muted,
                        fontFamily = LocalBodyFamily.current,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        lineHeight = 19.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (tab.badge > 0) {
                        Spacer(Modifier.width(6.dp))
                        Box(
                            Modifier
                                .defaultMinSize(minWidth = 20.dp, minHeight = 20.dp)
                                .background(Crimson, PillShape)
                                .padding(horizontal = 6.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(tab.badge.toString(), style = mono(12, FontWeight.Bold, Paper))
                        }
                    }
                }
            }
        }
    }
}

/** The one segmented control for form choices: travel mode, cooldown, account section. */
@Composable
fun SegmentedPillTrack(
    options: List<PillOption>,
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    trackColor: Color = InputBg
) {
    Surface(color = trackColor, shape = PillShape, modifier = modifier.fillMaxWidth()) {
        Row(Modifier.padding(5.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            options.forEach { option ->
                val on = option.key == selected
                Box(
                    Modifier
                        .weight(1f)
                        .height(40.dp)
                        .clip(PillShape)
                        .background(if (on) Obsidian else Color.Transparent)
                        .clickable { onSelect(option.key) }
                        .padding(horizontal = 10.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        option.label,
                        color = if (on) Paper else Muted,
                        fontFamily = LocalBodyFamily.current,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        lineHeight = 19.sp,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

// ---- Surfaces ------------------------------------------------------------------------

/** A tonal stone card: filled, borderless, and it tells its children where they are. */
@Composable
fun StoneCard(
    modifier: Modifier = Modifier,
    colour: Color = Stone,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    val body: @Composable ColumnScope.() -> Unit = {
        Column(
            Modifier.padding(horizontal = 18.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            content = content
        )
    }
    CompositionLocalProvider(LocalSurfaceTone provides SurfaceTone.Stone) {
        val surface = modifier
            .fillMaxWidth()
            .clip(TonedShape)
            .background(colour)
        Column(
            modifier = if (onClick != null) surface.clickable(onClick = onClick) else surface,
            content = body
        )
    }
}

/**
 * The solid obsidian focal card: the donor's eligibility, the donor-only codes, the rider's live
 * trip, and the twenty-minute rest. Primary text is white, secondary text is the dark muted tone,
 * so dark-on-dark is impossible even when a screen forgets to set a colour.
 */
@Composable
fun DarkCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit
) {
    CompositionLocalProvider(
        LocalSurfaceTone provides SurfaceTone.Dark,
        LocalContentColor provides Paper
    ) {
        Surface(
            color = Obsidian,
            contentColor = Paper,
            shape = TonedShape,
            tonalElevation = 0.dp,
            shadowElevation = 0.dp,
            border = null,
            modifier = modifier.fillMaxWidth()
        ) {
            Column(
                Modifier.padding(horizontal = 18.dp, vertical = 18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                content = content
            )
        }
    }
}

// ---- Buttons -------------------------------------------------------------------------

@Composable
private fun pillButton(
    text: String,
    container: Color,
    content: Color,
    modifier: Modifier,
    enabled: Boolean,
    height: Dp,
    onClick: () -> Unit
) {
    Button(
        onClick = onClick,
        enabled = enabled,
        shape = PillShape,
        colors = ButtonDefaults.buttonColors(
            containerColor = container,
            contentColor = content,
            disabledContainerColor = InputBg,
            disabledContentColor = Muted
        ),
        elevation = ButtonDefaults.buttonElevation(
            defaultElevation = 0.dp,
            pressedElevation = 0.dp,
            focusedElevation = 0.dp,
            hoveredElevation = 0.dp,
            disabledElevation = 0.dp
        ),
        contentPadding = PaddingValues(horizontal = 22.dp),
        modifier = modifier.height(height)
    ) {
        Text(
            text,
            fontFamily = LocalBodyFamily.current,
            fontWeight = FontWeight.SemiBold,
            fontSize = 15.sp,
            // Bangla vowel signs hang above and below the baseline; 20sp of line keeps them
            // inside a 48dp or 52dp pill instead of clipping the top of a ি or a ু.
            lineHeight = 21.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

/**
 * The surgical red: the one action on a screen that says yes. [height] is 52dp on the rider's
 * cockpit, where the button is the decision a thumb has to reach with a helmet in the other hand.
 */
@Composable
fun PrimaryCrimsonButton(
    text: String,
    modifier: Modifier = Modifier.fillMaxWidth(),
    enabled: Boolean = true,
    height: Dp = 48.dp,
    onClick: () -> Unit
) {
    pillButton(text, Crimson, Paper, modifier, enabled, height, onClick)
}

/** The ink button, which turns itself into a white pill inside an obsidian card. */
@Composable
fun PrimaryObsidianButton(
    text: String,
    modifier: Modifier = Modifier.fillMaxWidth(),
    enabled: Boolean = true,
    height: Dp = 48.dp,
    onClick: () -> Unit
) {
    val (container, content) = obsidianButtonColors(LocalSurfaceTone.current)
    pillButton(text, container, content, modifier, enabled, height, onClick)
}

/** B1: the secondary pill picks its contrast from the surface it is drawn on. */
@Composable
fun SecondaryTonalButton(
    text: String,
    modifier: Modifier = Modifier.fillMaxWidth(),
    enabled: Boolean = true,
    height: Dp = 48.dp,
    onClick: () -> Unit
) {
    val (container, content) = secondaryTonalColors(LocalSurfaceTone.current)
    pillButton(text, container, content, modifier, enabled, height, onClick)
}

/**
 * A quick action a thumb reaches without leaving the map: Navigate, Call donor, Refresh GPS.
 * One line, 44dp tall, and it never grows into a second primary button.
 */
@Composable
fun QuickAction(
    text: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    onClick: () -> Unit
) {
    val (container, content) = secondaryTonalColors(LocalSurfaceTone.current)
    Box(
        modifier
            .height(44.dp)
            .clip(PillShape)
            .background(if (enabled) container else InputBg)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text,
            color = if (enabled) content else Muted,
            fontFamily = LocalBodyFamily.current,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            lineHeight = 19.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

// ---- Form controls -------------------------------------------------------------------

/**
 * A tonal text field. The fill is the only unfocused chrome; focus arrives as a 2dp ink ring,
 * never as a permanent gray outline.
 */
@Composable
fun TonalTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    singleLine: Boolean = true,
    enabled: Boolean = true,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    textStyle: TextStyle = TextStyle(
        fontFamily = LocalBodyFamily.current, fontSize = 15.sp, fontWeight = FontWeight.Medium, color = Obsidian
    )
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    Surface(
        color = if (focused) Paper else InputBg,
        shape = FieldShape,
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
        border = if (focused) BorderStroke(2.dp, Obsidian) else null,
        modifier = modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
            Text(
                label,
                color = if (focused) Obsidian else Muted,
                fontFamily = LocalBodyFamily.current,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(2.dp))
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = singleLine,
                enabled = enabled,
                textStyle = textStyle,
                cursorBrush = SolidColor(Crimson),
                keyboardOptions = keyboardOptions,
                visualTransformation = visualTransformation,
                interactionSource = interaction,
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}

/**
 * A tactile pad of [length] digit cells over one hidden-but-real text field.
 *
 * One field, not [length] boxes, is deliberate: paste works, the SMS one-time-code autofill works,
 * the keyboard never fights the focus for the next cell, and a tap anywhere on the pad starts
 * typing in it. The cells are decoration drawn from the same string. 54dp tall so a rider with
 * gloves, or a donor holding a juice, still hits the right cell.
 */
@Composable
fun PinPad(
    value: String,
    onValueChange: (String) -> Unit,
    length: Int = 4,
    onDark: Boolean = false,
    enabled: Boolean = true,
    modifier: Modifier = Modifier
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val cellShape = RoundedCornerShape(12.dp)
    val idleFill = if (onDark) Paper.copy(alpha = 0.12f) else InputBg
    val activeFill = if (onDark) Paper.copy(alpha = 0.18f) else Paper
    val activeBorder = if (onDark) Paper else Obsidian
    val digitColor = if (onDark) Paper else Obsidian
    // The active cell is the next one to be filled, and stays on the last cell once the pad is full.
    val cursor = value.length.coerceAtMost(length - 1).coerceAtLeast(0)

    Box(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            for (index in 0 until length) {
                val active = enabled && focused && index == cursor
                Box(
                    Modifier
                        .weight(1f)
                        .height(54.dp)
                        .clip(cellShape)
                        .background(if (active) activeFill else idleFill)
                        .then(
                            if (active) Modifier.border(2.dp, activeBorder, cellShape) else Modifier
                        ),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        if (index < value.length) value[index].toString() else "",
                        style = mono(22, FontWeight.Bold, digitColor),
                        maxLines = 1
                    )
                }
            }
        }
        // The real field, invisible, covering the cells: every tap lands on it, so focus, paste and
        // autofill behave exactly as the platform expects.
        BasicTextField(
            value = value,
            onValueChange = { onValueChange(sanitizePin(it, length)) },
            enabled = enabled,
            singleLine = true,
            textStyle = TextStyle(color = Color.Transparent, fontSize = 1.sp),
            cursorBrush = SolidColor(Color.Transparent),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            interactionSource = interaction,
            modifier = Modifier.matchParentSize()
        )
    }
}

/** P1: a compact number stepper, for limits a person sets with a thumb. */
@Composable
fun InlineStepper(
    value: Int,
    onChange: (Int) -> Unit,
    modifier: Modifier = Modifier,
    min: Int = 1,
    max: Int = 99,
    suffix: String = ""
) {
    Surface(color = InputBg, shape = PillShape, modifier = modifier.height(48.dp)) {
        Row(
            Modifier.padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            StepperButton("-", enabled = value > min) {
                if (value > min) onChange(value - 1)
            }
            Text(
                "$value$suffix",
                style = mono(16, FontWeight.Bold),
                textAlign = TextAlign.Center,
                modifier = Modifier.defaultMinSize(minWidth = 44.dp)
            )
            StepperButton("+", enabled = value < max) {
                if (value < max) onChange(value + 1)
            }
        }
    }
}

@Composable
private fun StepperButton(glyph: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier
            .size(40.dp)
            .clip(PillShape)
            .background(if (enabled) Paper else Paper.copy(alpha = 0.55f))
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Text(glyph, style = mono(18, FontWeight.Bold, if (enabled) Obsidian else Muted))
    }
}

/** P1: a borderless dropdown for lists too long to show as pills. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TonalDropdownField(
    label: String,
    value: String,
    options: List<String>,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var expanded by remember { mutableStateOf(false) }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 12.sp, fontWeight = FontWeight.Medium)
        ExposedDropdownMenuBox(
            expanded = expanded,
            onExpandedChange = { expanded = it },
            modifier = Modifier.fillMaxWidth()
        ) {
            Surface(color = InputBg, shape = FieldShape, modifier = Modifier.fillMaxWidth()) {
                Row(
                    Modifier
                        .menuAnchor(MenuAnchorType.PrimaryNotEditable, true)
                        .fillMaxWidth()
                        .height(48.dp)
                        .padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        value,
                        color = Obsidian,
                        fontFamily = LocalBodyFamily.current,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    Text("v", style = mono(13, FontWeight.SemiBold, Muted))
                }
            }
            ExposedDropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false },
                containerColor = Paper,
                tonalElevation = 0.dp,
                shadowElevation = 8.dp,
                shape = FieldShape
            ) {
                options.forEach { option ->
                    DropdownMenuItem(
                        text = {
                            Text(option, color = Obsidian, fontFamily = LocalBodyFamily.current, fontSize = 15.sp)
                        },
                        onClick = {
                            onSelect(option)
                            expanded = false
                        }
                    )
                }
            }
        }
    }
}

/** P1: blood group as fitted capsules, not a wall of full-width bricks. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BloodGroupSelector(
    groups: List<String>,
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    FlowRow(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        groups.forEach { group ->
            val on = group == selected
            Box(
                Modifier
                    .height(44.dp)
                    .clip(PillShape)
                    .background(if (on) Crimson else InputBg)
                    .clickable { onSelect(group) }
                    .padding(horizontal = 18.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(group, style = mono(15, FontWeight.Bold, if (on) Paper else Obsidian))
            }
        }
    }
}

/** The borderless KPI grid: tonal tiles, ten dp apart, no divider anywhere. */
@Composable
fun RowScope.KpiTile(value: String, label: String, modifier: Modifier = Modifier) {
    Surface(
        color = Stone,
        shape = TonedShape,
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
        modifier = modifier.weight(1f)
    ) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 12.dp)) {
            Text(
                value,
                style = mono(18, FontWeight.Bold, Obsidian),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                label,
                color = Muted,
                fontFamily = LocalBodyFamily.current,
                fontSize = 12.sp,
                lineHeight = 15.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

/** Compact metric tile used in summary strips. Same tile, same gap, no borders. */
@Composable
fun RowScope.StatTile(value: String, label: String) {
    KpiTile(value, label)
}

// ---- Copy, notices, and small pieces -------------------------------------------------

/** A section title in Sora with an optional one-line explanation. Never a bare heading. */
@Composable
fun Section(title: String, explain: String? = null, trailing: (@Composable () -> Unit)? = null) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(
                title,
                fontFamily = LocalHeadingFamily.current,
                fontWeight = FontWeight.SemiBold,
                fontSize = 17.sp,
                color = Obsidian
            )
            if (explain != null) {
                Text(explain, color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 18.sp)
            }
        }
        trailing?.invoke()
    }
}

/**
 * A small capsule label. Its colours are always a tonal pair, never an outline. Set [numeric] for
 * anything countable, so a fare or a distance is set in tabular monospace digits.
 */
@Composable
fun Pill(
    text: String,
    background: Color = Stone,
    foreground: Color = Obsidian,
    numeric: Boolean = false
) {
    Surface(color = background, shape = PillShape) {
        Text(
            text,
            style = if (numeric) mono(12, FontWeight.SemiBold, foreground) else TextStyle(
                color = foreground,
                fontFamily = LocalBodyFamily.current,
                fontSize = 12.sp,
                lineHeight = 17.sp,
                fontWeight = FontWeight.SemiBold
            ),
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
        )
    }
}

/** A branch of the app failed. The sentence is the server's, in one calm tonal box. */
@Composable
fun ErrorLine(message: String?) {
    if (!message.isNullOrBlank()) {
        Surface(color = CrimsonSoft, shape = FieldShape, modifier = Modifier.fillMaxWidth()) {
            Text(
                message,
                color = CrimsonPressed,
                fontFamily = LocalBodyFamily.current,
                fontSize = 13.sp,
                lineHeight = 18.sp,
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp)
            )
        }
    }
}

@Composable
fun Note(message: String?, tone: String = "ok") {
    if (message.isNullOrBlank()) return
    val warn = tone == "warn"
    Surface(
        color = if (warn) OchreSoft else EmeraldSoft,
        shape = FieldShape,
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(
            message,
            color = if (warn) Ochre else Emerald,
            fontFamily = LocalBodyFamily.current,
            fontSize = 13.sp,
            lineHeight = 18.sp,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp)
        )
    }
}

/** "Live - updated 12:34:05 - every 15s": the answer to "is this live?". */
@Composable
fun Freshness(seenAt: String?, everySeconds: Int, onRefresh: () -> Unit) {
    val lang = LocalAppLang.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            if (seenAt == null) text(lang, K.NotLoadedYet)
            else text(lang, K.LiveUpdated, seenAt, everySeconds),
            color = Muted,
            fontFamily = LocalBodyFamily.current,
            fontSize = 12.sp,
            modifier = Modifier.weight(1f)
        )
        TextButton(onClick = onRefresh, contentPadding = PaddingValues(horizontal = 8.dp)) {
            Text(
                text(lang, K.Refresh),
                color = Obsidian,
                fontFamily = LocalBodyFamily.current,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold
            )
        }
    }
}

@Composable
fun Chevron() {
    Text(">", color = Muted, fontFamily = PlexMono, fontSize = 14.sp, fontWeight = FontWeight.Medium)
}

/** A step in a journey, drawn as a dot and a line, so "where am I" needs no reading. */
@Composable
fun JourneyStep(title: String, text: String?, state: String, last: Boolean = false) {
    val dot = when (state) {
        "done" -> Emerald
        "now" -> Crimson
        else -> Hairline
    }
    Row(Modifier.fillMaxWidth()) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(22.dp)) {
            Box(
                Modifier
                    .size(if (state == "now") 14.dp else 10.dp)
                    .background(dot, RoundedCornerShape(999.dp))
            )
            if (!last) Box(Modifier.width(2.dp).height(34.dp).background(Hairline))
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f).padding(bottom = if (last) 0.dp else 6.dp)) {
            Text(
                title,
                fontFamily = LocalBodyFamily.current,
                fontWeight = if (state == "now") FontWeight.Bold else FontWeight.Medium,
                fontSize = 15.sp,
                color = if (state == "todo") Muted else Obsidian
            )
            if (text != null) {
                Text(text, color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 18.sp)
            }
        }
    }
}

/**
 * A donor-only 4-digit code, inside the obsidian focal card, in the largest type on the screen.
 * It exists only on the donor's own mission, because the number is the proof that the person in
 * front of the rider or the counter is the donor we promised. The rider's app never receives it
 * from the server, and this card is never drawn there.
 */
@Composable
fun DonorCodeCard(title: String, code: String?, hint: String) {
    DarkCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Pill(loc(K.DonorOnly), Crimson, Paper)
            Spacer(Modifier.weight(1f))
            Text(loc(K.FourDigits), style = mono(12, FontWeight.SemiBold, DarkMuted))
        }
        Text(
            title,
            color = Paper,
            fontFamily = LocalHeadingFamily.current,
            fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp
        )
        Text(
            if (code.isNullOrBlank()) "- - - -" else code,
            style = MonoNumeric.copy(
                fontSize = 40.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 10.sp,
                color = Paper
            ),
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)
        )
        Text(
            hint,
            color = DarkMuted,
            fontFamily = LocalBodyFamily.current,
            fontSize = 13.sp,
            lineHeight = 19.sp
        )
    }
}

/** The page shell used by a detail screen: white canvas, safe insets, scrolls, room at the end. */
@Composable
fun Page(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .background(Paper)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp)
            .padding(top = 12.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        content = content
    )
}

@Composable
fun Empty(title: String, explain: String) {
    StoneCard {
        Text(
            title,
            fontFamily = LocalHeadingFamily.current,
            fontWeight = FontWeight.SemiBold,
            fontSize = 16.sp,
            color = Obsidian
        )
        Text(explain, color = Muted, fontFamily = LocalBodyFamily.current, fontSize = 13.sp, lineHeight = 19.sp)
    }
}

@Composable
fun Centered(loading: Boolean = false, text: String) {
    Column(
        Modifier.fillMaxSize().background(Paper).windowInsetsPadding(WindowInsets.safeDrawing),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(
            Modifier.size(44.dp).background(Crimson, RoundedCornerShape(13.dp)),
            contentAlignment = Alignment.Center
        ) {
            Text("B", color = Paper, fontFamily = LocalHeadingFamily.current, fontWeight = FontWeight.Bold, fontSize = 22.sp)
        }
        Spacer(Modifier.height(14.dp))
        Text("BloodRide", color = Obsidian, fontFamily = LocalHeadingFamily.current, fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        Text(
            text,
            color = Muted,
            fontFamily = LocalBodyFamily.current,
            fontSize = 13.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 24.dp)
        )
    }
}

// -------------------------------------------------------------------------------------
// Labels and time. Pure functions so they can be tested without a device.
// -------------------------------------------------------------------------------------

/** Blood component, in the words the blood bank uses (schema check: 0014). */
fun componentLabel(value: String?): String = when (value?.lowercase()) {
    null, "", "null", "whole_blood" -> "Whole Blood"
    "rcc", "packed_rbc" -> "RCC"
    "ffp" -> "FFP"
    "cryo" -> "Cryo"
    "plt_conc" -> "Plt.Conc"
    "plt_apheresis", "platelet_apheresis" -> "Platelet Apheresis"
    "prp" -> "PRP"
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

/** How the request came to exist (schema check: 0014). */
fun requestModeLabel(value: String?): String = when (value?.lowercase()) {
    null, "", "null", "voluntary" -> "Voluntary"
    "stock_swap" -> "Hospital Stock Swap"
    "replacement" -> "Replacement"
    "exchange" -> "Exchange"
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

fun urgencyLabel(value: String?): String = when (value?.lowercase()) {
    "emergency" -> "Emergency"
    "urgent" -> "Urgent, today"
    "scheduled" -> "Scheduled"
    null, "", "null" -> "Scheduled"
    else -> value.replaceFirstChar { it.uppercase() }
}

/** A server timestamp ("2026-12-05 18:34:00+06:00") as epoch millis, or null when absent. */
fun parseApiTime(raw: String?): Long? {
    val text = raw?.trim()?.takeIf { it.isNotBlank() && it != "null" } ?: return null
    val iso = text.replace(' ', 'T')
    val offset = runCatching { java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli() }.getOrNull()
    if (offset != null) return offset
    return runCatching {
        java.time.LocalDateTime.parse(iso)
            .atZone(java.time.ZoneId.of("Asia/Dhaka"))
            .toInstant()
            .toEpochMilli()
    }.getOrNull()
}

fun mmss(seconds: Int): String {
    val safe = seconds.coerceAtLeast(0)
    return "%d:%02d".format(safe / 60, safe % 60)
}

/**
 * A one-second countdown that keeps ticking between server polls. The server owns the end time
 * (donated_at + the mission's rest minutes, BR030); the fallback is its rounded minutes-left answer.
 */
@Composable
fun RememberSecondsLeft(endEpochMs: Long?, fallbackSeconds: Int): Int {
    val base = remember(endEpochMs, fallbackSeconds) {
        if (endEpochMs != null) {
            ((endEpochMs - System.currentTimeMillis()) / 1000L).coerceAtLeast(0L).toInt()
        } else {
            fallbackSeconds.coerceAtLeast(0)
        }
    }
    var left by remember(endEpochMs, fallbackSeconds) { mutableStateOf(base) }
    LaunchedEffect(endEpochMs, fallbackSeconds) {
        left = base
        while (left > 0) {
            kotlinx.coroutines.delay(1000L)
            left -= 1
        }
    }
    return left
}
