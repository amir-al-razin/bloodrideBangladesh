package bd.bloodride.app.ui

import bd.bloodride.app.data.Api
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The dictionary and the pure helpers, walked in both languages without a device.
 *
 * These are the values the API sends (blood_request.component and request_mode are checked in
 * migration 0014). If either mapping drifts, the donor sees a raw database token on a card, which
 * is exactly the kind of thing nobody notices until a demo.
 *
 * The Bangla side is pinned the same way: every key resolves, every Bangla line really is Bangla,
 * no line carries an em dash, and the rider's app still never sees a verification code.
 */
class LabelsTest {

    private fun everyEnglish(key: K) = text(AppLang.EN, key)

    private fun everyBangla(key: K) = text(AppLang.BN, key)

    private fun hasBengali(value: String) = value.any { it in '\u0980'..'\u09FF' }

    @Test
    fun everyLabelReadsInBothLanguages() {
        K.entries.forEach { key ->
            val en = everyEnglish(key)
            val bn = everyBangla(key)
            assertTrue("empty EN for $key", en.isNotBlank())
            assertTrue("empty BN for $key", bn.isNotBlank())
            // A missing translation falls back to the key name; the Bangla test below also
            // proves every line is genuinely translated rather than copied from English.
        }
    }

    @Test
    fun banglaIsReallyBanglaAndNeverASecondEnglish() {
        K.entries.forEach { key ->
            val en = everyEnglish(key)
            val bn = everyBangla(key)
            assertTrue("BN for $key does not differ from EN: $bn", bn != en)
            assertTrue("BN for $key has no Bengali letter: $bn", hasBengali(bn))
        }
    }

    @Test
    fun noLabelCarriesAnEmDash() {
        K.entries.forEach { key ->
            assertTrue("EN em dash in $key", !everyEnglish(key).contains('\u2014'))
            assertTrue("BN em dash in $key", !everyBangla(key).contains('\u2014'))
        }
    }

    @Test
    fun placeholdersAreFilledAndKeepTheirDigits() {
        assertEquals("Development code: 123456", text(AppLang.EN, K.DevCode, "123456"))
        assertEquals("ডেভেলপমেন্ট কোড: 123456", text(AppLang.BN, K.DevCode, "123456"))
        assertEquals("1.4 km from you - 2.5 km to hospital", text(AppLang.EN, K.FromYouToHospital, "1.4", "2.5"))
        assertEquals("আপনার থেকে 1.4 km - হাসপাতালে 2.5 km", text(AppLang.BN, K.FromYouToHospital, "1.4", "2.5"))
        // Taka and digits stay ASCII in both languages: a fare is a number, not prose.
        assertEquals("Leg 1: Tk 120", text(AppLang.EN, K.LegPill, 1, 120))
        assertEquals("ধাপ 1: Tk 120", text(AppLang.BN, K.LegPill, 1, 120))
        assertTrue(text(AppLang.BN, K.TotalPill, 240).contains("240"))
    }

    @Test
    fun componentsUseBloodBankWords() {
        assertEquals("Whole Blood", componentLabel("whole_blood"))
        assertEquals("RCC", componentLabel("rcc"))
        assertEquals("FFP", componentLabel("ffp"))
        assertEquals("Cryo", componentLabel("cryo"))
        assertEquals("Plt.Conc", componentLabel("plt_conc"))
        assertEquals("Platelet Apheresis", componentLabel("plt_apheresis"))
        assertEquals("PRP", componentLabel("prp"))
        assertEquals("Whole Blood", componentLabel(null))
        assertEquals("Whole Blood", componentLabel(""))

        // Bangla names the component the way the counter says it. FFP and PRP are product codes
        // and stay in Latin letters in both languages.
        assertEquals("হোল ব্লাড", componentLabel("whole_blood", AppLang.BN))
        assertEquals("PRBC", componentLabel("rcc", AppLang.BN))
        assertEquals("প্লেটলেট অ্যাফেরেসিস", componentLabel("plt_apheresis", AppLang.BN))
        assertEquals("FFP", componentLabel("ffp", AppLang.BN))
        assertEquals("PRP", componentLabel("prp", AppLang.BN))
        assertTrue(hasBengali(componentLabel("plt_conc", AppLang.BN)))
    }

    @Test
    fun requestModesReadAsEnglishAndBangla() {
        assertEquals("Voluntary", requestModeLabel("voluntary"))
        assertEquals("Hospital Stock Swap", requestModeLabel("stock_swap"))
        assertEquals("Replacement", requestModeLabel("replacement"))
        assertEquals("Exchange", requestModeLabel("exchange"))
        assertEquals("Voluntary", requestModeLabel(null))

        assertEquals("স্বেচ্ছাসেবী", requestModeLabel("voluntary", AppLang.BN))
        assertEquals("রিপ্লেসমেন্ট", requestModeLabel("replacement", AppLang.BN))
        assertEquals("থ্যালাসেমিয়া", requestModeLabel("thalassemia", AppLang.BN))
        assertTrue(hasBengali(requestModeLabel("stock_swap", AppLang.BN)))
        assertTrue(hasBengali(requestModeLabel("exchange", AppLang.BN)))
    }

    @Test
    fun urgencyIsNeverRawDatabaseText() {
        assertEquals("Emergency", urgencyLabel("emergency"))
        assertEquals("Urgent, today", urgencyLabel("urgent"))
        assertEquals("Scheduled", urgencyLabel("scheduled"))
        assertEquals("Scheduled", urgencyLabel(null))

        assertEquals("জরুরি", urgencyLabel("emergency", AppLang.BN))
        assertEquals("আজই দরকার", urgencyLabel("urgent", AppLang.BN))
        assertEquals("নির্ধারিত", urgencyLabel("scheduled", AppLang.BN))
        assertEquals("নির্ধারিত", urgencyLabel(null, AppLang.BN))
    }

    @Test
    fun theLanguagePillAlwaysOffersTheOtherLanguage() {
        assertEquals("বাংলা", AppLang.EN.toggleLabel)
        assertEquals("EN", AppLang.BN.toggleLabel)
        assertEquals(AppLang.BN, AppLang.EN.next())
        assertEquals(AppLang.EN, AppLang.BN.next())
        assertEquals(AppLang.BN, AppLang.fromCode("bn"))
        assertEquals(AppLang.EN, AppLang.fromCode("en"))
        assertEquals(AppLang.EN, AppLang.fromCode(null))
        assertEquals(AppLang.EN, AppLang.fromCode("klingon"))
    }

    @Test
    fun authFailuresAreSentencesNotServerCodes() {
        val invalid = Api.Failure(400, "invalid_otp", "invalid_otp")
        assertEquals("That code is wrong or expired. Ask for a new one.", authErrorText(invalid, AppLang.EN))
        assertEquals("কোডটি ভুল বা মেয়াদোত্তীর্ণ। নতুন কোড নিন।", authErrorText(invalid, AppLang.BN))

        val limited = Api.Failure(429, "rate_limited", "rate_limited")
        assertTrue(authErrorText(limited, AppLang.BN).isNotBlank())

        val offline = java.net.UnknownHostException("api.bloodride.bd")
        assertEquals("Cannot reach BloodRide. Check your connection.", authErrorText(offline, AppLang.EN))
        assertEquals("BloodRide-এ পৌঁছানো যাচ্ছে না। ইন্টারনেট সংযোগ দেখুন।", authErrorText(offline, AppLang.BN))

        val off = Api.Failure(404, "not_found", "not_found")
        assertEquals("This server has not switched that on yet. Nothing was changed.", accountErrorText(off, AppLang.EN))
        assertTrue(hasBengali(accountErrorText(off, AppLang.BN)))
    }

    @Test
    fun navigationLinksAreFreeAndAskForTwoWheeler() {
        val bank = NavTarget(23.7978, 90.4254, "", "Blood bank")
        // google.navigation starts guidance directly; mode=l is Google's motorbike mode.
        assertEquals("google.navigation:q=23.79780,90.42540&mode=l", googleNavigationUri(bank))
        // The fallback is a plain https link, still free, still two-wheeler.
        assertEquals(
            "https://www.google.com/maps/dir/?api=1&destination=23.79780,90.42540&travelmode=two-wheeler",
            googleMapsDirectionsUri(bank)
        )
    }

    @Test
    fun anAreaOnlyDestinationStaysAnArea() {
        // On the way home the server sends no drop-off pin, and the app must not invent one.
        val target = NavTarget(area = "Banani, Dhaka", label = "Drop-off area")
        val uri = googleNavigationUri(target)
        assertTrue(uri != null)
        assertTrue(uri!!.contains("Banani"))
        assertTrue(uri.contains("mode=l"))
        assertTrue(uri.startsWith("google.navigation:q="))
        assertNull(googleNavigationUri(NavTarget()))
        assertNull(googleMapsDirectionsUri(NavTarget(area = "   ")))
    }

    @Test
    fun theBikePointsAtTheNextThingOnly() {
        // Before pickup: the donor's consented pin, which the server stops sending afterwards.
        val toDonor = riderNavTarget(
            status = "en_route", pickedUp = false,
            hospitalLat = 23.80, hospitalLng = 90.40,
            donorLat = 23.79, donorLng = 90.42,
            donorArea = "Banani", hospitalName = "UMCH"
        )
        assertEquals(23.79, toDonor!!.lat)
        assertEquals(90.42, toDonor.lng)

        // Before pickup with no shared pin: the area, never a doorstep.
        val toArea = riderNavTarget(
            status = "en_route", pickedUp = false,
            hospitalLat = 23.80, hospitalLng = 90.40,
            donorLat = null, donorLng = null,
            donorArea = "Banani", hospitalName = "UMCH"
        )
        assertNull(toArea!!.lat)
        assertEquals("Banani", toArea.destinationQuery())

        // On the bike: the blood bank is the only place the donor is going.
        val toBank = riderNavTarget(
            status = "en_route", pickedUp = true,
            hospitalLat = 23.80, hospitalLng = 90.40,
            donorLat = null, donorLng = null,
            donorArea = "Banani", hospitalName = "UMCH"
        )
        assertEquals(23.80, toBank!!.lat)
        assertEquals("UMCH", toBank.label)

        // Home again: the donor's area, because there is no drop-off pin in the payload.
        val home = riderNavTarget(
            status = "returning", pickedUp = true,
            hospitalLat = 23.80, hospitalLng = 90.40,
            donorLat = null, donorLng = null,
            donorArea = "Banani", hospitalName = "UMCH"
        )
        assertEquals("Banani", home!!.destinationQuery())

        // Resting has nowhere to point, so the cockpit shows no Navigate button at all.
        assertNull(
            riderNavTarget(
                status = "resting", pickedUp = true,
                hospitalLat = 23.80, hospitalLng = 90.40,
                donorLat = null, donorLng = null
            )
        )
    }

    @Test
    fun theMapPillSaysWhereTheBikeIsGoingInBothLanguages() {
        assertEquals("EN ROUTE" to "Pickup donor", tripHud("en_route", false, "UMCH"))
        assertEquals("TO HOSPITAL" to "UMCH", tripHud("en_route", true, "UMCH"))
        assertEquals("RESTING" to "Twenty minutes, then home", tripHud("resting", true, "UMCH"))
        assertEquals("TO DROP-OFF" to "Ride home", tripHud("returning", true, "UMCH"))
        assertNull(tripHud("completed", true, "UMCH"))

        val bn = tripHud("en_route", false, "UMCH", AppLang.BN)
        assertNotNull(bn)
        assertTrue(hasBengali(bn!!.first))
        assertTrue(hasBengali(bn.second))
        // The hospital name itself is never translated, and the rest HUD keeps its digits.
        assertEquals("UMCH", tripHud("en_route", true, "UMCH", AppLang.BN)!!.second)
        assertTrue(tripHud("resting", true, "UMCH", AppLang.BN)!!.second.contains("20"))
    }

    @Test
    fun theRidersStageLineIsTranslatedAndKeepsCodes() {
        assertEquals("Go to the donor", statusLine("en_route", false))
        assertEquals("ডোনারকে আনতে যাচ্ছেন", statusLine("en_route", false, AppLang.BN))
        assertEquals("ডোনার বাইকে আছেন", statusLine("en_route", true, AppLang.BN))
        assertEquals("সম্পন্ন", statusLine("completed", true, AppLang.BN))
        // An unknown stage is shown as the server sent it rather than invented.
        assertEquals("teleported", statusLine("teleported", false, AppLang.BN))
    }

    @Test
    fun theRiderNeverHoldsAVerificationCodeField() {
        // The rule is a file rule, not a runtime one: no screen in the rider app may read,
        // store or draw a donor code. The four digits exist only in the donor's own app.
        val riderFiles = listOf(
            File("src/main/java/bd/bloodride/app/ui/RiderApp.kt"),
            File("src/main/java/bd/bloodride/app/ui/RiderTripScreen.kt")
        )
        riderFiles.forEach { source ->
            assertTrue("${source.name} not found from ${File(".").absolutePath}", source.exists())
            val body = source.readText()
            listOf("pickup_code", "arrival_code", "dropoff_code", "donor_code", "verification_code")
                .forEach { forbidden ->
                    assertTrue("${source.name} references $forbidden", !body.contains(forbidden))
                }
        }
        // And the trip screen keeps the pad: the rider types only what the donor reads out loud.
        assertTrue(riderFiles[1].readText().contains("PinPad"))
    }

    @Test
    fun noMobileSourceCarriesAnEmDash() {
        val root = File("src/main")
        val offenders = root.walkTopDown()
            .filter { it.isFile && it.extension in setOf("kt", "xml", "txt") }
            .filter { it.readText().contains('\u2014') }
            .map { it.path }
            .toList()
        assertEquals("em dash found in ${offenders.joinToString()}", emptyList<String>(), offenders)
    }

    @Test
    fun restCountdownFormatsMinutesAndSeconds() {
        assertEquals("0:00", mmss(0))
        assertEquals("0:09", mmss(9))
        assertEquals("1:00", mmss(60))
        assertEquals("20:00", mmss(1200))
        assertEquals("0:00", mmss(-5))
    }

    @Test
    fun apiTimesParseWithAndWithoutAnOffset() {
        val withOffset = parseApiTime("2026-12-05 19:49:00+06:00")
        val isoOffset = parseApiTime("2026-12-05T19:49:00+06:00")
        assertEquals(withOffset, isoOffset)
        assertNull(parseApiTime(null))
        assertNull(parseApiTime(""))
        assertNull(parseApiTime("null"))
    }

    @Test
    fun allBrCodesAndNamedErrorsMapToBilingualSentences() {
        val codes = listOf(
            "BR001", "BR002", "BR003", "BR004", "BR005", "BR006", "BR007", "BR008",
            "BR012", "BR013", "BR014", "BR015", "BR016", "BR017", "BR018",
            "BR020", "BR021", "BR022", "BR023", "BR024", "BR025",
            "BR030", "BR031", "BR032", "BR033", "BR034", "BR035", "BR036", "BR037",
            "BR038", "BR039", "BR040", "BR041", "BR042", "BR043", "BR044", "BR045",
            "BR046", "BR047", "BR048", "BR049", "BR050", "BR051", "BR052", "BR053",
            "already_responded", "request_closed", "rider_busy", "mission_taken",
            "wrong_stage", "rest_not_over", "code_locked", "code_mismatch",
            "not_on_request", "too_many_requests", "phone_blocked", "sms_not_configured",
            "cannot_cancel", "bad_location", "otp_cooldown", "signed_out"
        )
        codes.forEach { code ->
            assertNotNull("missing errorKey for $code", errorKey(code))
            val en = errorText(code, 400, null, AppLang.EN)
            val bn = errorText(code, 400, null, AppLang.BN)
            assertTrue("empty EN for $code", en.isNotBlank())
            assertTrue("empty BN for $code", bn.isNotBlank())
            assertTrue("BN for $code has no Bengali: $bn", hasBengali(bn))
        }
    }

    @Test
    fun riderErrorsDistinguishRaceLossFromBusyAndShowAttempts() {
        val taken = riderError(Api.Failure(409, "BR022", "Another rider took this trip first"), AppLang.EN)
        val takenNamed = riderError(Api.Failure(409, "mission_taken", "Another rider took this trip first"), AppLang.EN)
        val busy = riderError(Api.Failure(409, "BR024", "You are already on a trip"), AppLang.EN)
        assertEquals(taken, takenNamed)
        assertTrue("BR022 and BR024 should be distinct", taken != busy)

        val takenBn = riderError(Api.Failure(409, "BR022", "Another rider took this trip first"), AppLang.BN)
        val busyBn = riderError(Api.Failure(409, "BR024", "You are already on a trip"), AppLang.BN)
        assertTrue(hasBengali(takenBn))
        assertTrue(hasBengali(busyBn))
        assertTrue(takenBn != busyBn)

        val mismatch = riderError(Api.Failure(400, "code_mismatch", "Wrong code", attempts = 2), AppLang.EN)
        assertTrue("expected attempt count in '$mismatch'", mismatch.contains("2"))
    }

    @Test
    fun unknownErrorsInBanglaNeverLeakRawEnglishServerText() {
        val bn = errorText("unmapped_future_code", 400, "Raw English server text", AppLang.BN)
        assertTrue("BN error leaked English: $bn", hasBengali(bn))
        assertTrue(!bn.contains("Raw English"))
    }

    @Test
    fun deduplicated0018HealthQuestionsReadInBothLanguages() {
        val ageEn = healthQuestionText("too_young_or_light", "fallback", AppLang.EN)
        val ageBn = healthQuestionText("too_young_or_light", "fallback", AppLang.BN)
        assertTrue(ageEn.contains("18") && ageEn.contains("60"))
        assertTrue(!ageEn.contains("45"))
        assertTrue(!ageBn.contains("45") && !ageBn.contains("৪৫"))
        assertTrue(hasBengali(ageBn))

        val feverEn = healthQuestionText("fever_2w", "fallback", AppLang.EN)
        val feverBn = healthQuestionText("fever_2w", "fallback", AppLang.BN)
        assertTrue(feverEn.contains("14") && feverEn.contains("antibiotics"))
        assertTrue(hasBengali(feverBn))
    }

    @Test
    fun wave13ErrorKeysMatchAuthoritativeDatabaseMeanings() {
        assertEquals(K.ErrPhoneNotVerified, errorKey("BR048"))
        assertEquals(K.ErrOtpLocked, errorKey("otp_locked"))
        assertEquals(K.ErrInvalidPaymentStatus, errorKey("BR052"))
        assertEquals(K.ErrFareHelpNotRequested, errorKey("BR053"))
        assertEquals(K.ErrTokenOwned, errorKey("token_owned"))
    }
}
