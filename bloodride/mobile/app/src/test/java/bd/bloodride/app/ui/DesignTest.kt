package bd.bloodride.app.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The approved Pure Tonal Sora tokens, pinned in a test.
 *
 * These are the values the owner signed off for web, PWA and Android. If somebody nudges a hex
 * value, a type size, or the surface-aware button maths, this test fails before the app ships a
 * second visual language. No device is needed: tokens and pure helpers only.
 */
class DesignTest {

    @Test
    fun approvedPaletteIsExact() {
        assertEquals(Color(0xFFFFFFFF), Paper)
        assertEquals(Color(0xFFF2F4F7), Stone)
        assertEquals(Color(0xFFEEF0F5), InputBg)
        assertEquals(Color(0xFFE6EBF2), SecondaryCanvas)
        assertEquals(Color(0xFF0A0D12), Obsidian)
        assertEquals(Color(0xFF1E2636), ObsidianElevated)
        assertEquals(Color(0xFF28303F), InkSoft)
        assertEquals(Color(0xFFB4BDD0), DarkMuted)
        assertEquals(Color(0xFF525B6C), Muted)
        assertEquals(Color(0xFFE2E6EE), Hairline)
    }

    @Test
    fun semanticColoursAreExact() {
        assertEquals(Color(0xFFBE123C), Crimson)
        assertEquals(Color(0xFF9F1239), CrimsonPressed)
        assertEquals(Color(0xFFFFE4E8), CrimsonSoft)
        assertEquals(Color(0xFF13793B), Emerald)
        assertEquals(Color(0xFFDCFCE7), EmeraldSoft)
        assertEquals(Color(0xFF6EE7B7), EmeraldOnDark)
        assertEquals(Color(0xFFB45309), Ochre)
        assertEquals(Color(0xFFFEF3C7), OchreSoft)
        assertEquals(Color(0xFFFCD34D), OchreOnDark)
        assertEquals(Color(0xFF1D4ED8), Cobalt)
        assertEquals(Color(0xFFDBEAFE), CobaltSoft)
        assertEquals(Color(0xFF93C5FD), CobaltOnDark)
    }

    @Test
    fun legacyTokenNamesPointAtTheApprovedPalette() {
        assertEquals(Crimson, Red)
        assertEquals(CrimsonPressed, RedDeep)
        assertEquals(Obsidian, Ink)
        assertEquals(Muted, Grey)
        assertEquals(Stone, Soft)
        assertEquals(Hairline, Line)
        assertEquals(Emerald, Green)
        assertEquals(EmeraldSoft, GreenSoft)
        assertEquals(Ochre, Amber)
        assertEquals(OchreSoft, AmberSoft)
    }

    @Test
    fun secondaryPillNeverBlendsIntoItsSurface() {
        val (canvasBg, canvasText) = secondaryTonalColors(SurfaceTone.Canvas)
        assertEquals(SecondaryCanvas, canvasBg)
        assertEquals(Obsidian, canvasText)

        val (stoneBg, stoneText) = secondaryTonalColors(SurfaceTone.Stone)
        assertEquals(Paper, stoneBg)
        assertEquals(Obsidian, stoneText)

        val (darkBg, darkText) = secondaryTonalColors(SurfaceTone.Dark)
        assertEquals(Paper.copy(alpha = 0.15f), darkBg)
        assertEquals(Paper, darkText)

        // B1 in one sentence: the control and the surface behind it are never the same colour.
        assertNotEquals(Stone, canvasBg)
        assertNotEquals(Stone, stoneBg)
        assertNotEquals(Obsidian, darkBg)
    }

    @Test
    fun obsidianPillFlipsInsideADarkCard() {
        assertEquals(Paper to Obsidian, obsidianButtonColors(SurfaceTone.Dark))
        assertEquals(Obsidian to Paper, obsidianButtonColors(SurfaceTone.Canvas))
        assertEquals(Obsidian to Paper, obsidianButtonColors(SurfaceTone.Stone))
    }

    @Test
    fun pinEntryAcceptsDigitsOnlyAndStopsAtTheLength() {
        // The pads are the only place a rider or a donor types a code, so this is the whole rule.
        assertEquals("5938", sanitizePin("5938"))
        assertEquals("593", sanitizePin("5a9b3"))
        assertEquals("5938", sanitizePin(" 59-38 "))
        assertEquals("1234", sanitizePin("12345678"))
        assertEquals("", sanitizePin(""))
        assertEquals("", sanitizePin("abcd"))
        // A six-digit SMS code uses the same helper with a different length.
        assertEquals("123456", sanitizePin("123456", 6))
        assertEquals("1234", sanitizePin("123456", 4))
        assertEquals("1234567890", sanitizePin("1234567890", 10))
    }

    @Test
    fun numericFiguresAreTabularMonospace() {
        assertEquals("tnum", MonoNumeric.fontFeatureSettings)
        assertEquals(PlexMono, MonoNumeric.fontFamily)
        assertEquals(16.sp, mono(16).fontSize)
        assertEquals(FontWeight.Bold, mono(16, FontWeight.Bold).fontWeight)
    }

    @Test
    fun typeScaleIsCalmAndNeverTiny() {
        assertEquals(28.sp, BloodRideTypography.headlineLarge.fontSize)
        assertEquals(22.sp, BloodRideTypography.headlineMedium.fontSize)
        assertEquals(17.sp, BloodRideTypography.titleMedium.fontSize)
        assertEquals(Sora, BloodRideTypography.headlineLarge.fontFamily)
        assertEquals(Sora, BloodRideTypography.titleMedium.fontFamily)
        assertEquals(DmSans, BloodRideTypography.bodyLarge.fontFamily)
        assertEquals(DmSans, BloodRideTypography.labelLarge.fontFamily)
        assertTrue(BloodRideTypography.bodySmall.fontSize.value >= 12f)
        assertTrue(BloodRideTypography.labelSmall.fontSize.value >= 12f)
        assertTrue(BloodRideTypography.headlineLarge.fontSize.value <= 28f)
    }

    @Test
    fun banglaTypographyUsesHindSiliguriWithRoomForVowelSigns() {
        val bn = PureTonalTypography(AppLang.BN)
        val styles = listOf(
            bn.headlineLarge, bn.headlineMedium, bn.titleLarge, bn.titleMedium, bn.titleSmall,
            bn.bodyLarge, bn.bodyMedium, bn.bodySmall, bn.labelLarge, bn.labelMedium, bn.labelSmall
        )
        styles.forEach { style ->
            assertEquals(HindSiliguri, style.fontFamily)
            // ি ী ু ূ ঁ hang above and below the baseline. 1.3x is the floor that keeps them
            // inside a B1 pill, a KPI tile and the 64dp bottom bar.
            assertTrue(
                "lineHeight ${style.lineHeight} too tight for ${style.fontSize}",
                style.lineHeight.value >= style.fontSize.value * 1.3f
            )
        }
        assertEquals(BloodRideTypography, PureTonalTypography(AppLang.EN))
        assertEquals(Sora, PureTonalTypography(AppLang.EN).headlineLarge.fontFamily)
        assertEquals(DmSans, PureTonalTypography(AppLang.EN).bodyLarge.fontFamily)
    }

    @Test
    fun everyNumberStaysInPlexMonoInBothLanguages() {
        // A pin, a fare, a distance and a blood group are not prose: the language changes the
        // words around them, never the digits or the family that draws them.
        assertEquals(PlexMono, MonoNumeric.fontFamily)
        assertEquals(PlexMono, mono(32, FontWeight.Bold, Paper).fontFamily)
        assertEquals("tnum", MonoNumeric.fontFeatureSettings)
        assertEquals(BloodGroups, listOf("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"))
        assertEquals("5938", sanitizePin("59-38", 4))
    }

    @Test
    fun colourSchemeIsTheSamePalette() {
        assertEquals(Paper, BloodRideColors.background)
        assertEquals(Obsidian, BloodRideColors.onBackground)
        assertEquals(Crimson, BloodRideColors.primary)
        assertEquals(Paper, BloodRideColors.onPrimary)
        assertEquals(Stone, BloodRideColors.surfaceVariant)
        assertEquals(Muted, BloodRideColors.onSurfaceVariant)
        assertEquals(Hairline, BloodRideColors.outline)
        assertEquals(CrimsonSoft, BloodRideColors.errorContainer)
    }
}
