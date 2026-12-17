package bd.bloodride.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import bd.bloodride.app.data.Api

// =====================================================================================
// One language state, one dictionary, two honest languages.
//
// The web app and the PWA already speak Dhaka's clinical-civic Bangla. The APKs use the same
// words for the same things here, so a donor who reads "আলার্ট" on the website reads "আলার্ট"
// on the phone. The dictionary is a pure map: no device, no Android, no Context. That is what
// makes it testable, and the test walks every key in both languages.
//
// Two rules this file exists to enforce:
//   1. No em dash anywhere, in either language. A plain hyphen or a middle dot instead.
//   2. Digits, PINs, fares, distances and blood groups stay ASCII and are never translated.
// =====================================================================================

enum class AppLang(val code: String) {
    EN("en"),
    BN("bn");

    /** The language the pill would switch to next. */
    fun next(): AppLang = if (this == EN) BN else EN

    /** What the pill shows: the language you are not reading yet, in its own script. */
    val toggleLabel: String get() = if (this == EN) "বাংলা" else "EN"

    companion object {
        fun fromCode(code: String?): AppLang = if (code == BN.code) BN else EN
    }
}

/** The language every screen reads. Defaults to English before the stored choice is loaded. */
val LocalAppLang = staticCompositionLocalOf { AppLang.EN }

/** The one writer of that choice: the pill calls it, the activity persists it. */
val LocalSetAppLang = staticCompositionLocalOf<(AppLang) -> Unit> { { } }

/** Every label the apps show, as a key. Tests walk this enum, so a missing translation fails. */
enum class K {
    // ---- shared chrome and generic words
    Wait, Refresh, Loading, Saved, Send, SignOut, AnyTime,

    // ---- sign in
    SignInRiderLead, SignInDonorLead, Password, SmsCode, MobileNumber, SigningIn, SignIn,
    Sending, SendCode, DevCode, CodeSent, TypeSixDigits, Checking, SignInWithCode,
    CodeDidNotSignIn, SendNewCode, DemoRider, DemoDonor, NewAccount, HaveAccount,
    SignupTitle, FullName, BloodGroup, InviteOptional, CreateAccount, Creating,
    RiderAccountsFromOps, SignupNote,

    // ---- auth and account errors
    ErrInvalidOtp, ErrOtpCooldown, ErrRateLimited, ErrSmsFailed, ErrPhoneTaken, ErrInviteBad,
    ErrBadBloodGroup, ErrNetwork, ErrGeneric, ErrFeatureOff, ErrPasswordMismatch,
    ErrCurrentMismatch, PasswordChanged,

    // ---- onboarding
    ObSkip, ObNext, ObStart, ObFreeNote,
    ObD1Kicker, ObD1Title, ObD1Body, ObD1Foot,
    ObD2Kicker, ObD2Title, ObD2Body, ObD2Foot,
    ObD3Kicker, ObD3Title, ObD3Body, ObD3Foot,
    ObD4Kicker, ObD4Title, ObD4Body, ObD4Foot,
    ObR1Kicker, ObR1Title, ObR1Body, ObR1Foot,
    ObR2Kicker, ObR2Title, ObR2Body, ObR2Foot,
    ObR3Kicker, ObR3Title, ObR3Body, ObR3Foot,
    ObR4Kicker, ObR4Title, ObR4Body, ObR4Foot,

    // ---- donor chrome
    AvailableStatus, PausedStatus, DonorFallback, TabAlerts, TabMissions, TabCircle, TabProfile,

    // ---- donor alerts tab
    OneRequestWaiting, ManyRequestsWaiting, BannerExplain, SeeTheRequest, StartWithNewest,
    RecentRequests, TapToSee, SeeAll, AllQuiet, AllQuietExplain, YourRequests, NothingYet,
    NothingYetExplain, ReadingDonor,

    // ---- circle
    CircleTitle, NotInCircle, CircleExplain, FriendsJoined, LivesHelped, LoadingCircles,
    CirclesAppear, SwitchCircle, AlreadyIn, JoinedCircle, NeedsInvite, CircleLockExplain,

    // ---- account block and donor promise
    YourAccount, NameAndGroup, SignedInAs, FreePromise,

    // ---- donor hero card
    CanDonateToday, DonateFrom, SpeakToDoctor, HealthPending, NoCircleJoined, Donations,
    Radius, Invited, ReceiveAlerts, UpToWeek, PausedUntilOn,

    // ---- request rows
    NeedsYou, YouSaidYes, Backup, YouSaidNo,

    // ---- eligibility card
    GiveAgainTitle, FemaleRest, MaleRest, Deferred, DeferredBody, PausedUntilDate,
    DeferralBody, DaysToGo, LastDonationBody, NoCooldown, RuleInDatabase,

    // ---- invite card
    HaveInvite, InviteExplain, InviteLabel, JoinWithCode, YouJoined, CodeAccepted,
    CodeDidNotWork,

    // ---- record card
    YourBloodGroup, BloodGroupExplain, GroupMismatch,

    // ---- limits card
    LimitsTitle, LimitsExplain, QuietHours, MaxTravel, AlertsPerWeek, Cooldown,
    QuietField, AlertsWeekField, RestRuleUses, RestRuleExplain, SaveLimits,

    // ---- one request, the whole journey
    BackToRequests, OpeningRequest, AlertHeaderLine, UrgencyEmergency, UrgencyUrgent,
    UrgencyScheduled, NotLoadedYet, LiveUpdated, DecideEnough, DecideAsk, Covered,
    HealthPendingMessage, HealthWait, Accepted, CallMeNote, GiveAt, BeforeYes, ThreeTicks, ReadyWell, ReadyFood, ReadyWeight,
    HowGetThere, EscortedRide, SelfTravel, EscortExplain, SelfExplain, SharePin,
    WaitingFix, CanDonate, BackupList, NotThisTime, BlockedNote, TickAllNote, SayYesNote,
    WhereUpTo, StepRider, StepRiderFallback, StepCollect, StepCollectText, StepArrive,
    StepArriveText, StepRest, StepRestText, StepHome, StepHomeText,
    PickupCode, PickupHint, ArrivalCode, ArrivalHint, DropoffCode, DropoffHint,
    CodesOnlyHere, DonorOnly, FourDigits, MandatoryRest, RestFinished, RestBody,
    RestDoneBody, TheMap, MapExplainRider, MapExplainNoRider, DirectionsToHospital,
    DirectionsExplain, ReturnFarePill, ReturnFareExplain, DeclinedTitle, DeclinedBody,
    BackupNote, HelpTitle, HelpBody, CallMe, ReportPressure, ReportSpam, ReportRude,
    ReportPrefix, ReportRecorded, MessagesTitle, MessagesExplain, MessagesLocked,
    MessagesEmpty, YouLabel, FamilyLabel, MessageHint, MessageNotSent,
    CheckInTitle, CheckInBody, CheckInFine, CheckInUnwell, CheckInThanks,

    // ---- rider chrome and duty
    RiderFallback, OnDuty, OffDuty, BikePlate, OnDutyTitle, OffDutyTitle, OnDutyBody,
    OffDutyBody, TabNearby, TabActive, TabAccount, ReadingRider,

    // ---- rider nearby and active trips
    YourTrip, FinishFirst, AboutMin, PerLegFare, OpenCollect, OpenTakeCounter, OpenWaiting,
    OpenWayHome, OpenDropHome, OpenTrip, TripsNearYou, TripsBusyNote, TripsOffDuty,
    TripsAuto, OneTripAtATime, NothingWaiting, OneTripBody, WaitingBody, FromYouToHospital,
    ToHospital, LegPill, TotalPill, AreaNotHouse, TakeTrip, TookTrip, CockpitHint,
    OpenCockpit, NoActiveTrip, NoActiveTripBody, GoToNearby,

    // ---- rider earnings
    YourEarnings, EarningsExplain, ThisWeek, TotalEarned, LegOnePaid, LegTwoPaid, LegsDone,
    RecentPayouts, LegHospital, BloodMission, NoPayouts, RiderPromise, RiderPromiseBody,
    RiderFooter,

    // ---- rider status and map HUD
    StatusReserved, StatusGoToDonor, StatusDonorOnBike, StatusAtBank, StatusResting,
    StatusReturning, StatusCompleted, HudEnRoute, HudPickup, HudToHospital, HudBloodBank,
    HudAtCounter, HudWaiting, HudResting, HudRestingText, HudToDropoff, HudRideHome,
    Trips, Collecting, ToHospitalPill, WayHome, DonorBloodType, PerLeg, OpeningTrip,

    // ---- rider cockpit
    ChecklistTitle, ChecklistBody, Helmet, Charged, ChecklistDone, ChecklistSaved,
    PickupTitle, PickupBody, PickupPrompt, ConfirmPickup, AttemptsUsed, LockedHelp,
    LockedDropoff, CounterTitle, CounterBody, CounterNote, RestTitleLocked, RestTitleDone,
    RestRuleBody, RestUnlockBody, LockedWith, UnlockReturn, ReturnBooked, DropTitle,
    DropBody, DropPrompt, ConfirmDropoff, TripClosed, TripClosedBody, FareTitle, FareExplain,
    NearNoFix, GeofenceText, Navigate, CallDonor, RefreshGps, GpsBusy, CallOnlyPrePickup,
    GreenPin, PickupDone, DropDone, LocationNeeded, PositionRefreshed, NoFixRetry,

    // ---- named rider errors
    ErrCodeLocked, ErrTooFar, ErrChecklist, ErrCodeMismatch, ErrAttempts, ErrRestNotOver,
    ErrNotFound, ErrWrongStage, ErrCannotReach,

    // ---- account security panel
    AccountPhone, YourNumber, Verified, NotVerified, NoNumber, PhoneExplain, MustChange,
    VerifyPhone, CodeSentFew, TypeSmsSix, ConfirmCode, NumberVerified, NewCodeOnWay,
    PasswordExplain, CurrentPassword, NewPassword, NewPasswordAgain, ChangePassword,
    PasswordAtLeast8,

    // ---- a request that closed, and the two donor actions that used to be missing
    Closed, RequestClosedTitle, RequestClosedBody, ClosedExplain,
    CancelMission, CancelAsk, CancelYes, CancelKeep, CancelledNote, CancelPromotedNote,
    CancelOnlyBeforePickup, SharePinTitle, SharePickupPin, SharePinBody, SharePinNoFix,
    SharePinShared, SharePinOnlyBeforePickup, CallMeSent,

    // ---- donations and certificates
    YourDonations, YourDonationsBody, OpenCertificate, NoDonationsYet,

    // ---- rider resilience
    CallOps, CallOpsExplain, CallOpsUnavailable, OpenGpsSettings, GpsOffExplain,
    ChecklistRestored, TripReleased,

    // ---- the full named-error table (BR001 to BR053 and the API's own names)
    ErrNotEligible, ErrSlipNotApproved, ErrNoAlert, ErrAlreadyMoved, ErrClosed,
    ErrAlreadyAnswered, ErrNotAllowed, ErrAlreadyReviewed, ErrBadLogin, ErrPhoneBlocked,
    ErrNoDonor, ErrCircleUnverified, ErrHealthNotCleared, ErrNoMission, ErrMissionTaken,
    ErrNotOnDuty, ErrRiderBusy, ErrNotOnRequest, ErrNotYours, ErrRelayClosed, ErrNotOnTrip,
    ErrReadOnly, ErrNoFunds, ErrAlreadySponsored, ErrBadAmount, ErrAlreadyPaid,
    ErrPhoneInMessage, ErrNoStock, ErrOtpLocked, ErrPhoneNotVerified, ErrChanged,
    ErrInvalidPaymentStatus, ErrFareHelpNotRequested, ErrTokenOwned,
    ErrWrongPassword, ErrWeakPassword,
    ErrSmsNotConfigured, ErrCannotCancel, ErrBadLocation, ErrSignedOut, ErrGone, ErrBadInput
}

private typealias CopyLine = Pair<String, String>

/**
 * The dictionary. English first, Bangla second, on the same line, so a reviewer reads both at
 * once. Bangla is written the way a Dhaka blood bank counter says it, not translated word by word.
 */
private val STRINGS: Map<K, CopyLine> = mapOf(
    // ---- shared chrome and generic words ------------------------------------------------
    K.Wait to ("One moment" to "একটু অপেক্ষা করুন"),
    K.Refresh to ("Refresh" to "রিফ্রেশ"),
    K.Loading to ("Loading..." to "লোড হচ্ছে..."),
    K.Saved to ("Saved." to "সংরক্ষণ হয়েছে"),
    K.Send to ("Send" to "পাঠান"),
    K.SignOut to ("Sign out" to "সাইন আউট"),
    K.AnyTime to ("Any" to "সবসময়"),

    // ---- sign in -----------------------------------------------------------------------
    K.SignInRiderLead to (
        "The rider console. Sign in with the account BloodRide gave you." to
            "রাইডার কনসোল। BloodRide-এর দেওয়া অ্যাকাউন্ট দিয়ে সাইন ইন করুন।"
        ),
    K.SignInDonorLead to (
        "Sign in with the same number and password you use on the website." to
            "ওয়েবসাইটে ব্যবহার করা একই নম্বর ও পাসওয়ার্ড দিয়ে সাইন ইন করুন।"
        ),
    K.Password to ("Password" to "পাসওয়ার্ড"),
    K.SmsCode to ("SMS code" to "এসএমএস কোড (OTP)"),
    K.MobileNumber to ("Mobile number" to "মোবাইল নম্বর"),
    K.SigningIn to ("Signing in..." to "সাইন ইন হচ্ছে..."),
    K.SignIn to ("Sign in" to "সাইন ইন করুন"),
    K.Sending to ("Sending..." to "পাঠানো হচ্ছে..."),
    K.SendCode to ("Send me a 6-digit code" to "6 সংখ্যার এসএমএস কোড পাঠান"),
    K.DevCode to ("Development code: {0}" to "ডেভেলপমেন্ট কোড: {0}"),
    K.CodeSent to (
        "Code sent. It expires in five minutes." to
            "কোড পাঠানো হয়েছে। পাঁচ মিনিটে মেয়াদ শেষ হবে।"
        ),
    K.TypeSixDigits to (
        "Type the six digits we sent to {0}" to "{0} নম্বরে পাঠানো 6 সংখ্যার কোডটি লিখুন"
        ),
    K.Checking to ("Checking..." to "যাচাই হচ্ছে..."),
    K.SignInWithCode to ("Sign in with this code" to "যাচাই করে সাইন ইন করুন"),
    K.CodeDidNotSignIn to (
        "That code did not sign you in. Try the password instead." to
            "কোডটি দিয়ে সাইন ইন হয়নি। পাসওয়ার্ড দিয়ে চেষ্টা করুন।"
        ),
    K.SendNewCode to ("Send a new code" to "আবার পাঠান"),
    K.DemoRider to ("Demo rider: {0} - password {1}" to "ডেমো রাইডার: {0} - পাসওয়ার্ড {1}"),
    K.DemoDonor to ("Demo donor: {0} - password {1}" to "ডেমো ডোনার: {0} - পাসওয়ার্ড {1}"),
    K.NewAccount to ("New account" to "নতুন অ্যাকাউন্ট খুলুন"),
    K.HaveAccount to ("I already have an account" to "আগে থেকেই অ্যাকাউন্ট আছে"),
    K.SignupTitle to ("Open a donor account" to "রক্তদাতার অ্যাকাউন্ট খুলুন"),
    K.FullName to ("Full name" to "পুরো নাম"),
    K.BloodGroup to ("Blood group" to "রক্তের গ্রুপ"),
    K.InviteOptional to ("Circle invite code (optional)" to "সার্কেল ইনভাইট কোড (ঐচ্ছিক)"),
    K.CreateAccount to ("Create my account" to "অ্যাকাউন্ট খুলুন"),
    K.Creating to ("Creating..." to "অ্যাকাউন্ট তৈরি হচ্ছে..."),
    K.RiderAccountsFromOps to (
        "Rider accounts are created by the BloodRide ops team." to
            "রাইডার অ্যাকাউন্ট BloodRide অপারেশন্স টিম তৈরি করে।"
        ),
    K.SignupNote to (
        "Your number, your blood group, and a password are enough. The health questions come next." to
            "আপনার নম্বর, রক্তের গ্রুপ আর একটি পাসওয়ার্ডই যথেষ্ট। এরপর স্বাস্থ্য প্রশ্ন আসবে।"
        ),

    // ---- auth and account errors -------------------------------------------------------
    K.ErrInvalidOtp to (
        "That code is wrong or expired. Ask for a new one." to
            "কোডটি ভুল বা মেয়াদোত্তীর্ণ। নতুন কোড নিন।"
        ),
    K.ErrOtpCooldown to (
        "Wait a minute before asking for another code." to
            "আরেকটি কোড চাওয়ার আগে এক মিনিট অপেক্ষা করুন।"
        ),
    K.ErrRateLimited to (
        "Too many attempts. Wait a minute." to "অনেকবার চেষ্টা হয়েছে। এক মিনিট অপেক্ষা করুন।"
        ),
    K.ErrSmsFailed to (
        "The SMS could not be sent. Try again in a moment." to
            "এসএমএস পাঠানো যায়নি। একটু পরে আবার চেষ্টা করুন।"
        ),
    K.ErrPhoneTaken to (
        "That number already has an account. Sign in instead." to
            "এই নম্বরে আগেই অ্যাকাউন্ট আছে। সাইন ইন করুন।"
        ),
    K.ErrInviteBad to ("That invite code is not valid any more." to "ইনভাইট কোডটি আর বৈধ নেই।"),
    K.ErrBadBloodGroup to ("Choose your blood group." to "আপনার রক্তের গ্রুপ বাছুন।"),
    K.ErrNetwork to (
        "Cannot reach BloodRide. Check your connection." to
            "BloodRide-এ পৌঁছানো যাচ্ছে না। ইন্টারনেট সংযোগ দেখুন।"
        ),
    K.ErrGeneric to ("That did not work" to "কাজটি হয়নি"),
    K.ErrFeatureOff to (
        "This server has not switched that on yet. Nothing was changed." to
            "এই সার্ভারে এটি এখনো চালু হয়নি। কিছুই বদলায়নি।"
        ),
    K.ErrPasswordMismatch to (
        "The two new passwords do not match." to "নতুন দুই পাসওয়ার্ড মিলছে না।"
        ),
    K.ErrCurrentMismatch to (
        "The current password did not match. Nothing was changed." to
            "বর্তমান পাসওয়ার্ড মেলেনি। কিছুই বদলায়নি।"
        ),
    K.PasswordChanged to (
        "Password changed. Use the new one next time you sign in." to
            "পাসওয়ার্ড বদলানো হয়েছে। পরেরবার নতুনটি দিয়ে সাইন ইন করুন।"
        ),

    // ---- onboarding --------------------------------------------------------------------
    K.ObSkip to ("Skip" to "এড়িয়ে যান"),
    K.ObNext to ("Next" to "পরবর্তী"),
    K.ObStart to ("I understand, let me in" to "বুঝেছি, শুরু করুন"),
    K.ObFreeNote to (
        "Blood is always free. Nobody may ask you for money for it." to
            "রক্ত সবসময় বিনামূল্যে। এর জন্য কেউ আপনার কাছে টাকা চাইতে পারে না।"
        ),
    K.ObD1Kicker to ("BLOOD IS FREE" to "রক্ত বিনামূল্যে"),
    K.ObD1Title to (
        "You give blood.\nWe do the rest." to "আপনি রক্ত দিন।\nবাকিটা আমাদের কাজ।"
        ),
    K.ObD1Body to (
        "When a hospital-approved request matches your blood group near you, we send it to you. " +
            "If you say yes, a rider comes to your door, takes you to the blood bank and brings you home. " +
            "You pay nothing, ever." to
            "আপনার কাছে কোনো হাসপাতাল-অনুমোদিত অনুরোধ আপনার রক্তের গ্রুপের সঙ্গে মিললে আমরা তা পাঠাই। " +
            "হ্যাঁ বললে একজন রাইডার আপনার দরজায় আসে, ব্লাড ব্যাংকে নিয়ে যায়, আবার বাসায় পৌঁছে দেয়। " +
            "আপনাকে কখনো কিছু দিতে হয় না।"
        ),
    K.ObD1Foot to (
        "Nobody can buy blood here, and nobody is paid for it." to
            "এখানে কেউ রক্ত কিনতে পারে না, আর রক্তের জন্য কাউকে টাকাও দেওয়া হয় না।"
        ),
    K.ObD2Kicker to ("HOW IT ARRIVES" to "অ্যালার্ট কীভাবে আসে"),
    K.ObD2Title to (
        "A few alerts\na week. Never more." to "সপ্তাহে কয়েকটি অ্যালার্ট।\nএর বেশি নয়।"
        ),
    K.ObD2Body to (
        "You decide how often we may ask, how far you will travel, and when to stay quiet. " +
            "Your phone number is never shown to a family: you talk through short messages in here, " +
            "and the thread closes when the donation is done." to
            "কতবার জানানো হবে, কত দূর যাবেন, কখন নীরব থাকবেন - সব আপনার হাতে। " +
            "আপনার ফোন নম্বর পরিবার কখনো দেখে না: এখানে ছোট বার্তায় কথা হয়, " +
            "আর রক্তদান শেষ হলে থ্রেড বন্ধ হয়ে যায়।"
        ),
    K.ObD2Foot to (
        "Everything on this screen is your choice, and you can change it any time." to
            "এই স্ক্রিনের সবকিছুই আপনার সিদ্ধান্ত, যখন চান বদলাতে পারেন।"
        ),
    K.ObD3Kicker to ("ON THE DAY" to "রক্তদানের দিন"),
    K.ObD3Title to (
        "Three codes.\nOne quiet ride." to "তিনটি কোড।\nএকটি শান্ত যাত্রা।"
        ),
    K.ObD3Body to (
        "A rider shows you a pickup code, you show the blood bank counter an arrival code, and a " +
            "drop-off code closes the trip. Then you rest for twenty minutes, and the ride home is already booked." to
            "রাইডার আপনাকে পিকআপ কোড দেখাবেন, আপনি ব্লাড ব্যাংক কাউন্টারে কাউন্টার কোড দেখাবেন, " +
            "আর ড্রপ-অফ কোডে ট্রিপ শেষ হবে। এরপর বিশ মিনিট বিশ্রাম, ফেরার রাইড আগেই নির্ধারিত।"
        ),
    K.ObD3Foot to (
        "If anything feels wrong, one press asks our team to call you." to
            "কিছু খারাপ লাগলে এক চাপে আমাদের টিম আপনাকে ফোন করবে।"
        ),
    K.ObD4Kicker to ("ON THIS PHONE" to "এই ফোনে"),
    K.ObD4Title to (
        "Location and alerts,\nonly when needed." to "লোকেশন ও অ্যালার্ট,\nশুধু যখন দরকার।"
        ),
    K.ObD4Body to (
        "Location is used only while a mission is open, and only if you choose to share your pickup pin. " +
            "Notifications are for a matched request and nothing else. Both can be switched off in your " +
            "phone settings without losing your account." to
            "লোকেশন কেবল মিশন চলাকালীন ব্যবহার হয়, আর আপনি পিকআপ পিন শেয়ার করতে চাইলে। " +
            "নোটিফিকেশন কেবল মিলে যাওয়া অনুরোধের জন্য। ফোনের সেটিংস থেকে দুটোই বন্ধ করা যায়, " +
            "অ্যাকাউন্ট ঠিক থাকে।"
        ),
    K.ObD4Foot to (
        "If you say yes, just go. A family is counting on that answer." to
            "হ্যাঁ বললে অবশ্যই যাবেন। একটি পরিবার সেই উত্তরের উপর ভরসা রাখছে।"
        ),
    K.ObR1Kicker to ("WHY THIS EXISTS" to "কেন এটি আছে"),
    K.ObR1Title to (
        "Move the donor.\nThat is the whole job." to "ডোনারকে পৌঁছে দেওয়া।\nএটাই পুরো কাজ।"
        ),
    K.ObR1Body to (
        "Willing donors drop out in Dhaka because getting to the hospital is a nightmare. You are the " +
            "reason they do not. Pick up, ride, wait, bring them home. Two hours of your day, one life." to
            "ঢাকায় ইচ্ছুক রক্তদাতারা হাসপাতালে যাওয়ার ভোগান্তিতে হারিয়ে যান। আপনি আছেন বলেই তাঁরা যান। " +
            "নিয়ে যান, রাইড করুন, অপেক্ষা করুন, বাসায় পৌঁছে দিন। আপনার দিনের দুই ঘণ্টা, একটি জীবন।"
        ),
    K.ObR1Foot to (
        "You are introduced to the donor by first name and a code. Never a phone number." to
            "ডোনারের সঙ্গে পরিচয় হয় শুধু নামের প্রথম অংশ আর একটি কোডে। ফোন নম্বরে নয়।"
        ),
    K.ObR2Kicker to ("BEFORE YOU RIDE" to "রাইডের আগে"),
    K.ObR2Title to (
        "Spare helmet.\nCharged phone." to "স্পেয়ার হেলমেট।\nচার্জড ফোন।"
        ),
    K.ObR2Body to (
        "Every trip starts with a two-item checklist. The donor reads you four digits before they get " +
            "on the bike, and the blood bank confirms the arrival. The app keeps the fare and the record; " +
            "you keep your hands on the handlebars." to
            "প্রতিটি ট্রিপ শুরু হয় দুই ধাপের চেকলিস্টে। বাইকে ওঠার আগে ডোনার আপনাকে চার সংখ্যা বলেন, " +
            "আর ব্লাড ব্যাংক পৌঁছানো নিশ্চিত করে। ভাড়া ও রেকর্ড অ্যাপ রাখে; " +
            "আপনি হ্যান্ডেলবারে হাত রাখুন।"
        ),
    K.ObR2Foot to (
        "One active trip at a time. The app will not offer you a second." to
            "একসঙ্গে একটি ট্রিপ। অ্যাপ আপনাকে দ্বিতীয়টি দেবে না।"
        ),
    K.ObR3Kicker to ("THE MONEY" to "টাকার হিসাব"),
    K.ObR3Title to (
        "Paid per leg,\nby the family." to "প্রতি ধাপে ভাড়া,\nদেন পরিবার।"
        ),
    K.ObR3Body to (
        "The fare is quoted before you accept and recorded when the trip closes, both legs. " +
            "You never take money from a donor, and a donor never pays. If the rest runs over twenty " +
            "minutes, the app shows you exactly how long is left." to
            "ট্রিপ নেওয়ার আগেই ভাড়া দেখা যায়, আর ট্রিপ শেষে দুই ধাপের হিসাব রেকর্ড হয়। " +
            "ডোনারের কাছে টাকা চাইবেন না, দাতা কিছু দেনও না। বিশ মিনিটের বেশি বিশ্রাম লাগলে " +
            "অ্যাপ দেখায় আর কত সময় বাকি।"
        ),
    K.ObR3Foot to (
        "Blood is free. Your time is not, and that is not a contradiction." to
            "রক্ত বিনামূল্যে। আপনার সময় নয়, আর এতে কোনো দ্বিমত নেই।"
        ),
    K.ObR4Kicker to ("ON THIS PHONE" to "এই ফোনে"),
    K.ObR4Title to (
        "Location while riding.\nAlerts between trips." to "রাইডের সময় লোকেশন।\nট্রিপের মাঝে অ্যালার্ট।"
        ),
    K.ObR4Body to (
        "Location reports while a trip is open, because the geofence and the donor's map depend on it. " +
            "Notifications are for a new trip near you. Nothing is tracked between trips, and both can be " +
            "switched off in your phone settings." to
            "ট্রিপ চলাকালে লোকেশন পাঠানো হয়, কারণ জিওফেন্স আর ডোনারের ম্যাপ এর উপর নির্ভর করে। " +
            "নোটিফিকেশন আসে কাছে নতুন ট্রিপ এলে। ট্রিপের বাইরে কিছু ট্র্যাক হয় না, " +
            "আর ফোনের সেটিংস থেকে দুটোই বন্ধ করা যায়।"
        ),
    K.ObR4Foot to (
        "Keep the app allowed to use location, or the four-digit pickup will refuse." to
            "অ্যাপকে লোকেশন ব্যবহারের অনুমতি রাখুন, নইলে চার সংখ্যার পিকআপ গ্রহণ হবে না।"
        ),

    // ---- donor chrome ------------------------------------------------------------------
    K.AvailableStatus to ("Available" to "প্রস্তুত"),
    K.PausedStatus to ("Paused" to "বিরতি"),
    K.DonorFallback to ("Donor" to "রক্তদাতা"),
    K.TabAlerts to ("Alerts" to "আলার্ট"),
    K.TabMissions to ("Missions" to "মিশন"),
    K.TabCircle to ("Circle" to "সার্কেল"),
    K.TabProfile to ("Profile" to "প্রোফাইল"),

    // ---- donor alerts tab --------------------------------------------------------------
    K.OneRequestWaiting to (
        "One request is waiting for you" to "একটি অনুরোধ আপনার জন্য অপেক্ষা করছে"
        ),
    K.ManyRequestsWaiting to (
        "{0} requests are waiting for you" to "{0}টি অনুরোধ আপনার জন্য অপেক্ষা করছে"
        ),
    K.BannerExplain to (
        "Approved by a hospital blood bank near you. Open to view the distance and answer." to
            "আপনার কাছের একটি হাসপাতাল ব্লাড ব্যাংক এটি অনুমোদন করেছে। দূরত্ব দেখে উত্তর দিন।"
        ),
    K.SeeTheRequest to ("See the request" to "অনুরোধটি দেখুন"),
    K.StartWithNewest to ("Start with the newest" to "নতুনটি আগে দেখুন"),
    K.RecentRequests to ("Recent requests" to "সাম্প্রতিক অনুরোধ"),
    K.TapToSee to ("Tap one to see where it got to." to "কোথায় গেল দেখতে একটিতে চাপ দিন।"),
    K.SeeAll to ("See all" to "সব দেখুন"),
    K.AllQuiet to ("All quiet nearby" to "আশেপাশে সব শান্ত"),
    K.AllQuietExplain to (
        "When a hospital approves a request matching your blood group within your limits, it appears here." to
            "আপনার সীমার মধ্যে ও আপনার রক্তের গ্রুপ মিলে এমন অনুরোধ কোনো হাসপাতাল অনুমোদন করলে এখানে দেখা যাবে।"
        ),
    K.YourRequests to ("Your requests" to "আপনার অনুরোধ"),
    K.NothingYet to ("Nothing yet" to "এখনো কিছু নেই"),
    K.NothingYetExplain to (
        "You have not been alerted for anything. When you are, it appears here and on your phone." to
            "এখনো কোনো অ্যালার্ট আসেনি। এলে এখানে ও ফোনে দেখা যাবে।"
        ),
    K.ReadingDonor to ("Reading your record from BloodRide" to "BloodRide থেকে আপনার রেকর্ড পড়া হচ্ছে"),

    // ---- circle ------------------------------------------------------------------------
    K.CircleTitle to ("Your trusted circle" to "আপনার বিশ্বস্ত সার্কেল"),
    K.NotInCircle to ("Not in a circle yet" to "এখনো কোনো সার্কেলে নেই"),
    K.CircleExplain to (
        "Requests from your circle reach you first (Round 0) before the general distance search starts." to
            "সার্কেলের অনুরোধ সবার আগে আপনার কাছে আসে (রাউন্ড 0), তারপর দূরত্ব অনুযায়ী খোঁজ শুরু হয়।"
        ),
    K.FriendsJoined to ("Friends joined" to "বন্ধুরা যোগ দিয়েছেন"),
    K.LivesHelped to ("Lives helped" to "জীবন বাঁচাতে সাহায্য"),
    K.LoadingCircles to ("Loading circles..." to "সার্কেল লোড হচ্ছে..."),
    K.CirclesAppear to (
        "Available campus and blood club circles will appear here." to
            "ক্যাম্পাস ও ব্লাড ক্লাবের সার্কেল এখানে দেখা যাবে।"
        ),
    K.SwitchCircle to ("Switch circle" to "সার্কেল বদলান"),
    K.AlreadyIn to ("You are already in {0}." to "আপনি ইতিমধ্যে {0}-এ আছেন।"),
    K.JoinedCircle to ("Joined {0}." to "{0}-এ যোগ দিয়েছেন।"),
    K.NeedsInvite to (
        "{0} needs an invite code from its leader. Paste it below." to
            "{0}-এ ঢুকতে লিডারের ইনভাইট কোড লাগবে। নিচে দিন।"
        ),
    K.CircleLockExplain to (
        "A circle with a lock icon needs the JOIN-... code its leader generated. " +
            "An open campus circle joins with one tap." to
            "তালা চিহ্নিত সার্কেলে লিডারের তৈরি JOIN-... কোড লাগে। " +
            "খোলা ক্যাম্পাস সার্কেলে এক চাপেই যোগ দেওয়া যায়।"
        ),

    // ---- account block and donor promise -----------------------------------------------
    K.YourAccount to ("Your account" to "আপনার অ্যাকাউন্ট"),
    K.NameAndGroup to ("{0}, blood group {1}" to "{0}, রক্তের গ্রুপ {1}"),
    K.SignedInAs to ("Signed in as {0}" to "{0} হিসেবে সাইন ইন করা আছে"),
    K.FreePromise to (
        "Blood is always free. A donor never pays, and nobody is paid for blood." to
            "রক্ত সবসময় বিনামূল্যে। দাতা কোনো টাকা দেন না, রক্তের জন্য কাউকে টাকাও দেওয়া হয় না।"
        ),

    // ---- donor hero card ---------------------------------------------------------------
    K.CanDonateToday to ("You can donate today" to "আপনি আজ রক্ত দিতে পারবেন"),
    K.DonateFrom to ("Donate from {0}" to "{0} থেকে রক্ত দেওয়া যাবে"),
    K.SpeakToDoctor to (
        "Speak to the blood bank doctor" to "ব্লাড ব্যাংকের ডাক্তারের সঙ্গে কথা বলুন"
        ),
    K.HealthPending to ("Health check pending" to "স্বাস্থ্য যাচাই বাকি"),
    K.NoCircleJoined to ("No trusted circle joined yet" to "এখনো কোনো বিশ্বস্ত সার্কেলে যোগ দেননি"),
    K.Donations to ("Donations" to "রক্তদান"),
    K.Radius to ("Radius" to "সীমা"),
    K.Invited to ("Invited" to "আমন্ত্রিত"),
    K.ReceiveAlerts to ("Receive nearby alerts" to "রক্তদানের অ্যালার্ট চালু"),
    K.UpToWeek to ("Up to {0} a week" to "সপ্তাহে সর্বোচ্চ {0}টি"),
    K.PausedUntilOn to (
        "Paused until you turn this back on" to "চালু না করলে অ্যালার্ট বন্ধ থাকবে"
        ),

    // ---- request rows ------------------------------------------------------------------
    K.NeedsYou to ("Needs you" to "আপনার উত্তর দরকার"),
    K.YouSaidYes to ("You said yes" to "আপনি হ্যাঁ বলেছেন"),
    K.Backup to ("Backup" to "ব্যাকআপ"),
    K.YouSaidNo to ("You said no" to "আপনি না বলেছেন"),

    // ---- eligibility card --------------------------------------------------------------
    K.GiveAgainTitle to ("When you can give again" to "আবার কখন রক্ত দিতে পারবেন"),
    K.FemaleRest to ("Female - 120d" to "মহিলা - 120 দিন"),
    K.MaleRest to ("Male - 90d" to "পুরুষ - 90 দিন"),
    K.Deferred to (
        "Deferred: talk to the blood bank doctor" to "স্থগিত: ব্লাড ব্যাংকের ডাক্তারের সঙ্গে কথা বলুন"
        ),
    K.DeferredBody to (
        "This one is permanent, and answering the questionnaire again does not lift it. " +
            "Only a doctor can change it. Blood is free; your safety is not negotiable." to
            "এটি স্থায়ী, প্রশ্নপত্র আবার পূরণ করলেও উঠবে না। কেবল ডাক্তারই তা বদলাতে পারেন। " +
            "রক্ত বিনামূল্যে; আপনার নিরাপত্তা নিয়ে আপস নেই।"
        ),
    K.PausedUntilDate to ("Paused until {0}" to "{0} পর্যন্ত বিরতি"),
    K.DeferralBody to (
        "A temporary deferral is a pause, not a rejection. The date above is when you can " +
            "answer the health questions again." to
            "সাময়িক স্থগিতাদেশ মানে বিরতি, প্রত্যাখ্যান নয়। উপরের তারিখ থেকে আবার " +
            "স্বাস্থ্য প্রশ্নের উত্তর দিতে পারবেন।"
        ),
    K.DaysToGo to ("{0} days to go" to "আর {0} দিন বাকি"),
    K.LastDonationBody to (
        "Your last donation was recorded, so the next one is from {0}. The body " +
            "replaces what it gave: {1} days for you." to
            "আপনার শেষ রক্তদান রেকর্ড হয়েছে, তাই পরেরবার {0} থেকে। শরীর যা দিয়েছে " +
            "তা পূরণ করে: আপনার জন্য {1} দিন।"
        ),
    K.NoCooldown to (
        "No cooldown is running. When a donation is recorded, the {0}-day clock starts again." to
            "এখন কোনো কুলডাউন চলছে না। রক্তদান রেকর্ড হলে {0} দিনের হিসাব আবার শুরু হবে।"
        ),
    K.RuleInDatabase to (
        "The rule is enforced in the database, not on this screen: {0} days rest after a donation, " +
            "one active mission at a time, and no money to a donor, ever." to
            "নিয়মটি ডেটাবেসেই কার্যকর, এই স্ক্রিনে নয়: রক্তদানের পর {0} দিন বিশ্রাম, " +
            "একসঙ্গে একটি মিশন, আর দাতাকে কখনো টাকা নয়।"
        ),

    // ---- invite card -------------------------------------------------------------------
    K.HaveInvite to ("Have an invite code?" to "ইনভাইট কোড আছে?"),
    K.InviteExplain to (
        "A circle leader gives you a code that looks like JOIN-8F3K2Q1A. It proves who vouched for you, " +
            "and it is what puts you in the first round of a request from that circle." to
            "সার্কেলের লিডার JOIN-8F3K2Q1A-এর মতো একটি কোড দেন। এটিই প্রমাণ কে আপনার জন্য জামিন, " +
            "আর এই কোডই ওই সার্কেলের অনুরোধে আপনাকে প্রথম রাউন্ডে রাখে।"
        ),
    K.InviteLabel to ("JOIN-..." to "JOIN-... কোড"),
    K.JoinWithCode to ("Join with this code" to "এই কোড দিয়ে যোগ দিন"),
    K.YouJoined to ("You joined {0}." to "{0}-এ যোগ দিলেন।"),
    K.CodeAccepted to ("Code accepted." to "কোড গৃহীত হয়েছে।"),
    K.CodeDidNotWork to ("That code did not work" to "কোডটি কাজ করেনি"),

    // ---- record card -------------------------------------------------------------------
    K.YourBloodGroup to ("Your blood group" to "আপনার রক্তের গ্রুপ"),
    K.BloodGroupExplain to (
        "Set once, when you joined. A blood bank corrects it, not this app." to
            "যোগ দেওয়ার সময় একবারই ঠিক করা হয়। ভুল হলে ব্লাড ব্যাংক সংশোধন করে, এই অ্যাপ নয়।"
        ),
    K.GroupMismatch to (
        "Your record says {0}. Ask ops to change it to {1}; this app cannot write a blood group." to
            "আপনার রেকর্ডে আছে {0}। অপারেশন্স টিমকে বলে {1} করান; এই অ্যাপ রক্তের গ্রুপ বদলাতে পারে না।"
        ),

    // ---- limits card -------------------------------------------------------------------
    K.LimitsTitle to ("How often we may ask" to "কতবার জানানো হবে"),
    K.LimitsExplain to (
        "These are your limits, not ours. We cannot alert you more often, further away, or during " +
            "your quiet hours. A true emergency is the only exception, and it is marked as one." to
            "এগুলো আপনার সীমা, আমাদের নয়। এর বেশি, এর দূরে বা আপনার নিরব সময়ে আমরা অ্যালার্ট " +
            "পাঠাতে পারি না। সত্যিকারের জরুরি অবস্থাই একমাত্র ব্যতিক্রম, আর তা আলাদা করে দেখানো হয়।"
        ),
    K.QuietHours to ("Quiet hours" to "নিরব সময়"),
    K.MaxTravel to ("Max travel" to "সর্বোচ্চ দূরত্ব"),
    K.AlertsPerWeek to ("Alerts / wk" to "সপ্তাহে অ্যালার্ট"),
    K.Cooldown to ("Cooldown" to "কুলডাউন"),
    K.QuietField to ("Quiet hours, for example 22:00-07:00" to "নিরব সময়, যেমন 22:00-07:00"),
    K.AlertsWeekField to ("Alerts a week" to "সপ্তাহে অ্যালার্ট সংখ্যা"),
    K.RestRuleUses to ("Rest rule your record uses" to "আপনার রেকর্ডে ব্যবহৃত বিশ্রামের নিয়ম"),
    K.RestRuleExplain to (
        "The date itself is computed by the database from your last donation. A doctor's deferral always wins." to
            "তারিখটি ডেটাবেস আপনার শেষ রক্তদান থেকে হিসাব করে। ডাক্তারের স্থগিতাদেশ সবসময় প্রযোজ্য।"
        ),
    K.SaveLimits to ("Save my limits" to "সীমা সংরক্ষণ করুন"),

    // ---- one request, the whole journey ------------------------------------------------
    K.BackToRequests to ("Back to my requests" to "আমার অনুরোধে ফিরুন"),
    K.OpeningRequest to ("Opening the request" to "অনুরোধ খোলা হচ্ছে"),
    K.AlertHeaderLine to (
        "{0} - {1} km from you - {2}, needed by {3}" to
            "{0} - আপনার থেকে {1} km - {2}, {3} নাগাদ দরকার"
        ),
    K.UrgencyEmergency to ("Emergency" to "জরুরি"),
    K.UrgencyUrgent to ("Urgent, today" to "আজই দরকার"),
    K.UrgencyScheduled to ("Scheduled" to "নির্ধারিত"),
    K.NotLoadedYet to ("Not loaded yet" to "এখনো লোড হয়নি"),
    K.LiveUpdated to (
        "Live - updated {0} - every {1}s" to "লাইভ - {0}-এ হালনাগাদ - প্রতি {1} সেকেন্ডে"
        ),
    K.DecideEnough to ("Enough donors said yes" to "যথেষ্ট রক্তদাতা হ্যাঁ বলেছেন"),
    K.DecideAsk to ("Can you donate this one?" to "এই রক্তদানটি করতে পারবেন?"),
    K.Covered to (
        "This request is covered. If you still say yes you join the backup list, and we call you " +
            "only if the first donor cannot come." to
            "এই অনুরোধের ব্যবস্থা হয়ে গেছে। তবু হ্যাঁ বললে আপনি ব্যাকআপ তালিকায় থাকবেন, " +
            "প্রথম দাতা না এলে আমরা ফোন করব।"
        ),
    K.HealthPendingMessage to ("Checking your health status" to "আপনার স্বাস্থ্য অবস্থা দেখা হচ্ছে"),
    K.HealthWait to (
        "The blood bank has paused you for now. The reason is in your record." to
            "ব্লাড ব্যাংক আপাতত আপনাকে বিরতি দিয়েছে। কারণ আপনার রেকর্ডে আছে।"
        ),
    K.Accepted to (
        "You are in. We will tell you as soon as a rider is assigned." to
            "আপনি আছেন। রাইডার নির্ধারিত হলেই জানানো হবে।"
        ),
    K.CallMeNote to (
        "Our team has your request and will ring you." to
            "আমাদের টিম আপনার অনুরোধ পেয়েছে, ফোন করবে।"
        ),
    K.GiveAt to (
        "You would be giving {0} at {1}. Allow about two hours in total, rest included." to
            "আপনি {1}-এ {0} দেবেন। বিশ্রামসহ মোট প্রায় দুই ঘণ্টা রাখুন।"
        ),
    K.BeforeYes to ("Before you say yes" to "হ্যাঁ বলার আগে"),
    K.ThreeTicks to (
        "Three honest ticks. A donor who faints on the way helps nobody." to
            "তিনটি সত্যি টিক। পথে অজ্ঞান হয়ে পড়া দাতা কারো উপকার করে না।"
        ),
    K.ReadyWell to (
        "No fever or illness in the last 24 hours" to "গত 24 ঘণ্টায় জ্বর বা অসুস্থতা নেই"
        ),
    K.ReadyFood to (
        "I have eaten and drunk water in the last 4 hours" to "গত 4 ঘণ্টায় খাবার ও পানি খেয়েছি"
        ),
    K.ReadyWeight to ("I weigh at least 50 kg" to "ওজন কমপক্ষে 50 কেজি"),
    K.HowGetThere to ("How will you get there?" to "সেখানে কীভাবে যাবেন?"),
    K.EscortedRide to ("Escorted bike ride" to "বাইক রাইড চাই"),
    K.SelfTravel to ("Self travel" to "নিজে হাসপাতালে যাব"),
    K.EscortExplain to (
        "A vetted rider collects you, waits, and takes you home. The family pays the fare." to
            "যাচাই করা রাইডার আপনাকে নিতে আসবেন, অপেক্ষা করবেন, আবার বাসায় পৌঁছে দেবেন। ভাড়া দেন পরিবার।"
        ),
    K.SelfExplain to (
        "You keep your own transport. The ride home can still be booked separately." to
            "নিজের যানবাহনেই যাবেন। ফেরার রাইড আলাদাভাবে নেওয়া যাবে।"
        ),
    K.SharePin to (
        "Share my pickup pin with my rider (hidden again after pickup)" to
            "রাইডারের সঙ্গে পিকআপ লোকেশন শেয়ার করব (পিকআপের পর আবার লুকানো হবে)"
        ),
    K.WaitingFix to (
        "Waiting for a location fix. If you say yes before it arrives, your pin is not shared and your " +
            "rider only sees your area, never your door." to
            "লোকেশন পাওয়ার অপেক্ষা। তার আগে হ্যাঁ বললে পিন শেয়ার হবে না, রাইডার শুধু এলাকা দেখবেন, " +
            "আপনার দরজা নয়।"
        ),
    K.CanDonate to ("I can donate" to "আমি রক্ত দিতে পারব"),
    K.BackupList to ("Put me on the backup list" to "ব্যাকআপ তালিকায় রাখুন"),
    K.NotThisTime to ("Not this time" to "এখন সম্ভব নয়"),
    K.BlockedNote to (
        "The blood bank decides on the day; this check exists so you do not travel for nothing." to
            "চূড়ান্ত সিদ্ধান্ত ব্লাড ব্যাংকই দিনে নেয়; এই যাচাই আছে যাতে অকারণে পথ না কাটে।"
        ),
    K.TickAllNote to (
        "Tick all three readiness checks to enable the button." to
            "বোতাম চালু করতে তিনটি যাচাই টিক দিন।"
        ),
    K.SayYesNote to (
        "If you say yes, please go. A family is counting on it." to
            "হ্যাঁ বললে অবশ্যই যাবেন। একটি পরিবার আপনার উপর ভরসা রাখছে।"
        ),
    K.WhereUpTo to ("Where this is up to" to "কোথায় চলছে"),
    K.StepRider to ("A rider is assigned" to "রাইডার নির্ধারিত হচ্ছে"),
    K.StepRiderFallback to ("We are finding one for you" to "আপনার জন্য রাইডার খোঁজা হচ্ছে"),
    K.StepCollect to ("They collect you" to "রাইডার আপনাকে নিতে আসবেন"),
    K.StepCollectText to (
        "You give them four digits before you get on" to "বাইকে ওঠার আগে চার সংখ্যা বলবেন"
        ),
    K.StepArrive to ("You arrive and donate" to "পৌঁছে রক্ত দেবেন"),
    K.StepArriveText to ("Show the counter the code below" to "কাউন্টারে নিচের কোড দেখান"),
    K.StepRest to ("Twenty minutes of rest" to "রক্তদানের পর 20 মিনিট বিশ্রাম"),
    K.StepRestText to ("Juice, biscuits, and a chair" to "জুস, বিস্কুট আর চেয়ার"),
    K.StepHome to ("Home again, trip closed" to "বাসায় ফিরলেন, ট্রিপ শেষ"),
    K.StepHomeText to ("The ride home is booked for you" to "ফেরার রাইড আপনার জন্য নির্ধারিত"),
    K.PickupCode to ("Pickup Code" to "পিকআপ কোড"),
    K.PickupHint to (
        "Read these four digits out loud when your rider arrives with a spare helmet. Never before." to
            "রাইডার স্পেয়ার হেলমেট নিয়ে এলে এই চার সংখ্যা জোরে বলুন। তার আগে নয়।"
        ),
    K.ArrivalCode to ("Counter Arrival Code" to "কাউন্টার কোড"),
    K.ArrivalHint to (
        "Show these four digits at the blood bank counter, not to your rider. The counter types them in." to
            "এই চার সংখ্যা ব্লাড ব্যাংক কাউন্টারে দেখান, রাইডারকে নয়। কাউন্টারেই তা লেখা হয়।"
        ),
    K.DropoffCode to ("Drop-off Code" to "ড্রপ-অফ কোড"),
    K.DropoffHint to (
        "Read these four digits to your rider once you are home and safely off the bike." to
            "বাসায় পৌঁছে নিরাপদে বাইক থেকে নামার পর রাইডারকে এই চার সংখ্যা বলুন।"
        ),
    K.CodesOnlyHere to (
        "These digits exist only on this screen. The rider's app never receives them; your rider only " +
            "hears the four you choose to read." to
            "এই সংখ্যাগুলো কেবল এই স্ক্রিনে। রাইডারের অ্যাপে এগুলো কখনো যায় না; আপনি যে চারটি পড়বেন, " +
            "রাইডার কেবল সেটিই শোনেন।"
        ),
    K.DonorOnly to ("DONOR ONLY" to "শুধু দাতার জন্য"),
    K.FourDigits to ("4 digits" to "4টি সংখ্যা"),
    K.MandatoryRest to ("Mandatory rest" to "বাধ্যতামূলক বিশ্রাম"),
    K.RestFinished to ("Rest finished" to "বিশ্রাম শেষ"),
    K.RestBody to (
        "Stay seated, drink something. The ride home unlocks by itself when the timer reaches zero." to
            "বসে থাকুন, কিছু পান করুন। টাইমার শূন্য হলে ফেরার রাইড নিজেই খুলে যাবে।"
        ),
    K.RestDoneBody to ("Your rider can take you home now." to "রাইডার এখন আপনাকে বাসায় নিয়ে যেতে পারেন।"),
    K.TheMap to ("The map" to "ম্যাপ"),
    K.MapExplainRider to (
        "The red dot is the blood bank. The black dot is your rider, as of their phone's last position." to
            "লাল বিন্দু ব্লাড ব্যাংক। কালো বিন্দু আপনার রাইডার, তাদের ফোনের সর্বশেষ অবস্থান অনুযায়ী।"
        ),
    K.MapExplainNoRider to (
        "The blood bank. Your rider's dot appears once their phone reports a position during the trip." to
            "ব্লাড ব্যাংক। ট্রিপে রাইডারের ফোন লোকেশন পাঠালে তাঁর বিন্দু দেখা যাবে।"
        ),
    K.DirectionsToHospital to ("Directions to hospital" to "হাসপাতালের ম্যাপ রুট"),
    K.DirectionsExplain to (
        "Opens Google Maps with {0} as the destination. BloodRide pays nothing for it and it needs no account." to
            "{0} গন্তব্য ধরে Google Maps খোলে। এর জন্য BloodRide কোনো টাকা দেয় না, অ্যাকাউন্টও লাগে না।"
        ),
    K.ReturnFarePill to ("Return fare Tk {0}" to "ফেরার ভাড়া Tk {0}"),
    K.ReturnFareExplain to (
        "The ride home is booked and paid by the family. You pay nothing." to
            "ফেরার রাইড নির্ধারিত, ভাড়া দেন পরিবার। আপনাকে কিছু দিতে হবে না।"
        ),
    K.DeclinedTitle to ("You said not this time" to "আপনি বলেছেন এখন সম্ভব নয়"),
    K.DeclinedBody to (
        "Nothing else happens. Thank you for answering; we will not ask twice about this request." to
            "আর কিছু হবে না। উত্তর দেওয়ার জন্য ধন্যবাদ; এই অনুরোধ নিয়ে আমরা দ্বিতীয়বার জিজ্ঞেস করব না।"
        ),
    K.BackupNote to (
        "You are on the backup list. If the first donor cannot come, we call you." to
            "আপনি ব্যাকআপ তালিকায় আছেন। প্রথম দাতা না এলে আমরা ফোন করব।"
        ),
    K.HelpTitle to ("Something wrong, or a question?" to "কিছু সমস্যা, নাকি প্রশ্ন?"),
    K.HelpBody to (
        "One press asks our team to ring you. Nobody gets your number from this; we make the call." to
            "এক চাপে আমাদের টিম আপনাকে ফোন করবে। এতে কেউ আপনার নম্বর পায় না; আমরাই কল করি।"
        ),
    K.CallMe to ("Ask BloodRide to call me" to "BloodRide-কে ফোন করতে বলুন"),
    K.ReportPressure to ("Pressure" to "চাপ"),
    K.ReportSpam to ("Spam" to "স্প্যাম"),
    K.ReportRude to ("Rude" to "অশোভন"),
    K.ReportPrefix to ("Report {0}" to "রিপোর্ট {0}"),
    K.ReportRecorded to (
        "Recorded. Nobody is told who reported." to "রেকর্ড হয়েছে। কে রিপোর্ট করেছে তা কাউকে বলা হয় না।"
        ),
    K.MessagesTitle to ("Messages with the family" to "পরিবারের সঙ্গে বার্তা"),
    K.MessagesExplain to (
        "No phone numbers, either way: a number in a message is refused (BR045). " +
            "The thread closes when the donation is done." to
            "দুই দিকেই ফোন নম্বর লেখা নিষেধ (BR045)। রক্তদান শেষ হলে থ্রেড বন্ধ হয়ে যায়।"
        ),
    K.MessagesLocked to (
        "Opens when you say yes to this request." to "এই অনুরোধে হ্যাঁ বললে খুলে যাবে।"
        ),
    K.MessagesEmpty to (
        "Nothing yet. You could say you are on your way." to "এখনো কিছু নেই। আপনি লিখতে পারেন যে পথে আছেন।"
        ),
    K.YouLabel to ("You" to "আপনি"),
    K.FamilyLabel to ("The family" to "পরিবার"),
    K.MessageHint to ("On my way, five minutes" to "পথে আছি, পাঁচ মিনিট"),
    K.MessageNotSent to ("The message was not sent" to "বার্তাটি পাঠানো হয়নি"),

    // ---- the next-day check-in ---------------------------------------------------------
    K.CheckInTitle to ("How did you feel the day after?" to "পরদিন কেমন লাগল?"),
    K.CheckInBody to (
        "One tap, no reason needed. Only \"not well\" reaches a person." to
            "এক চাপ, কারণ লেখার দরকার নেই। কেবল \"অসুস্থ\" কেউ দেখেন।"
        ),
    K.CheckInFine to ("Fine" to "ভালো ছিলাম"),
    K.CheckInUnwell to ("Not well" to "অসুস্থ লাগছে"),
    K.CheckInThanks to ("Recorded. Thank you for telling us." to "রেকর্ড হয়েছে। জানানোর জন্য ধন্যবাদ।"),

    // ---- rider chrome and duty ---------------------------------------------------------
    K.RiderFallback to ("Rider" to "রাইডার"),
    K.OnDuty to ("On duty" to "ডিউটিতে আছি"),
    K.OffDuty to ("Off duty" to "ডিউটির বাইরে"),
    K.BikePlate to ("Bike {0}" to "বাইক {0}"),
    K.OnDutyTitle to ("You are on duty" to "আপনি ডিউটিতে আছেন"),
    K.OffDutyTitle to ("You are off duty" to "আপনি ডিউটির বাইরে আছেন"),
    K.OnDutyBody to ("Nearest donor trips appear below." to "আপনার কাছের ডোনার ট্রিপ নিচে দেখা যাবে।"),
    K.OffDutyBody to ("Turn on duty to receive pickup requests." to "পিকআপ অনুরোধ পেতে ডিউটি চালু করুন।"),
    K.TabNearby to ("Nearby" to "আশেপাশে"),
    K.TabActive to ("Active" to "চলমান"),
    K.TabAccount to ("Account" to "অ্যাকাউন্ট"),
    K.ReadingRider to ("Reading your rider record" to "আপনার রাইডার রেকর্ড পড়া হচ্ছে"),

    // ---- rider nearby and active trips -------------------------------------------------
    K.YourTrip to ("Your trip" to "আপনার ট্রিপ"),
    K.FinishFirst to ("Finish this one before taking another." to "আরেকটি নেওয়ার আগে এটিই শেষ করুন।"),
    K.AboutMin to ("about {0} min" to "প্রায় {0} মিনিট"),
    K.PerLegFare to ("Tk {0} per leg" to "প্রতি ধাপে Tk {0}"),
    K.OpenCollect to ("Open: collect the donor" to "খুলুন: ডোনারকে নিতে যান"),
    K.OpenTakeCounter to ("Open: take them to the counter" to "খুলুন: কাউন্টারে নিয়ে যান"),
    K.OpenWaiting to ("Open: waiting at the blood bank" to "খুলুন: ব্লাড ব্যাংকে অপেক্ষা"),
    K.OpenWayHome to ("Open: the way home" to "খুলুন: ফেরার পথ"),
    K.OpenDropHome to ("Open: drop the donor home" to "খুলুন: ডোনারকে বাসায় পৌঁছে দিন"),
    K.OpenTrip to ("Open the trip" to "ট্রিপ খুলুন"),
    K.TripsNearYou to ("Trips near you" to "আপনার কাছের ট্রিপ"),
    K.TripsBusyNote to (
        "You already have a trip. Finish it and you can take another." to
            "আপনার একটি ট্রিপ চলছে। শেষ করলে আরেকটি নিতে পারবেন।"
        ),
    K.TripsOffDuty to ("Go on duty and trips appear here." to "ডিউটিতে গেলে ট্রিপ এখানে দেখা যাবে।"),
    K.TripsAuto to ("New trips appear here by themselves." to "নতুন ট্রিপ নিজে থেকেই এখানে আসবে।"),
    K.OneTripAtATime to ("One trip at a time" to "একসঙ্গে একটি ট্রিপ"),
    K.NothingWaiting to ("Nothing waiting right now" to "এখন কোনো ট্রিপ অপেক্ষা করছে না"),
    K.OneTripBody to (
        "The app will not offer you a second trip while yours is open. That is on purpose." to
            "আপনার ট্রিপ চলাকালীন অ্যাপ দ্বিতীয় ট্রিপ দেবে না। এটি ইচ্ছাকৃত।"
        ),
    K.WaitingBody to (
        "Keep this screen open, or leave the app running. An alert arrives when a hospital approves " +
            "a request near you." to
            "এই স্ক্রিন খোলা রাখুন বা অ্যাপ চালু রাখুন। আপনার কাছে কোনো হাসপাতাল অনুরোধ " +
            "অনুমোদন করলে অ্যালার্ট আসবে।"
        ),
    K.FromYouToHospital to (
        "{0} km from you - {1} km to hospital" to "আপনার থেকে {0} km - হাসপাতালে {1} km"
        ),
    K.ToHospital to ("{0} km to hospital" to "হাসপাতালে {0} km"),
    K.LegPill to ("Leg {0}: Tk {1}" to "ধাপ {0}: Tk {1}"),
    K.TotalPill to ("Total: Tk {0}" to "মোট: Tk {0}"),
    K.AreaNotHouse to (
        "You see the area, not the house. The exact pickup appears once you take it. " +
            "The donor reads you four digits at pickup." to
            "আপনি এলাকা দেখেন, বাড়ি দেখেন না। ট্রিপ নিলে সঠিক পিকআপ দেখা যাবে। " +
            "পিকআপে ডোনার চার সংখ্যা বলবেন।"
        ),
    K.TakeTrip to ("Take this trip" to "ট্রিপটি নিন"),
    K.TookTrip to (
        "Yours. Outbound fare Tk {0}. Open the trip for the checklist, then ask the donor to read " +
            "their four digits." to
            "ট্রিপটি আপনার। যাওয়ার ভাড়া Tk {0}। চেকলিস্টের জন্য ট্রিপ খুলুন, তারপর ডোনারকে " +
            "চার সংখ্যা বলতে বলুন।"
        ),
    K.CockpitHint to (
        "The map, the two quick actions, the checklist and the four digits all live in the cockpit." to
            "ম্যাপ, দুটি দ্রুত কাজ, চেকলিস্ট আর চার সংখ্যা সবই ককপিটে।"
        ),
    K.OpenCockpit to ("Open the cockpit" to "ককপিট খুলুন"),
    K.NoActiveTrip to ("No active trip" to "কোনো চলমান ট্রিপ নেই"),
    K.NoActiveTripBody to (
        "Accept a trip from Nearby to see the live map, the safety checklist, and the four-digit " +
            "pickup step here." to
            "আশেপাশে থেকে ট্রিপ নিলে এখানে লাইভ ম্যাপ, নিরাপত্তা চেকলিস্ট আর " +
            "চার সংখ্যার পিকআপ ধাপ দেখা যাবে।"
        ),
    K.GoToNearby to ("Go to Nearby" to "আশেপাশে যান"),

    // ---- rider earnings ----------------------------------------------------------------
    K.YourEarnings to ("Your earnings" to "আপনার আয়"),
    K.EarningsExplain to (
        "Every leg is written once and cannot be edited afterwards. Leg 1 at arrival, " +
            "Leg 2 when the donor is home." to
            "প্রতিটি ধাপ একবারই লেখা হয়, পরে বদলানো যায় না। ডোনার পৌঁছালে ১ম ধাপ, " +
            "বাসায় ফিরলে ২য় ধাপ।"
        ),
    K.ThisWeek to ("This week" to "এই সপ্তাহে"),
    K.TotalEarned to ("Total earned" to "মোট আয়"),
    K.LegOnePaid to ("Leg 1 paid" to "১ম ধাপ পরিশোধিত"),
    K.LegTwoPaid to ("Leg 2 paid" to "২য় ধাপ পরিশোধিত"),
    K.LegsDone to ("Legs done" to "সম্পন্ন ধাপ"),
    K.RecentPayouts to ("Recent payouts" to "সাম্প্রতিক পেমেন্ট"),
    K.LegHospital to ("Leg {0} - {1}" to "ধাপ {0} - {1}"),
    K.BloodMission to ("{0} - mission #{1}" to "{0} - মিশন #{1}"),
    K.NoPayouts to (
        "No payouts yet. The first one is written when you deliver a donor to the counter." to
            "এখনো কোনো পেমেন্ট নেই। ডোনারকে কাউন্টারে পৌঁছে দিলে প্রথম পেমেন্ট লেখা হবে।"
        ),
    K.RiderPromise to ("Rider promise" to "রাইডারের প্রতিশ্রুতি"),
    K.RiderPromiseBody to (
        "Always carry a spare helmet, keep your phone charged for the map, never ask the donor " +
            "for their phone number, and never ask the donor for money." to
            "সবসময় স্পেয়ার হেলমেট রাখুন, ম্যাপের জন্য ফোন চার্জ রাখুন, ডোনারের ফোন নম্বর " +
            "কখনো চাইবেন না, আর ডোনারের কাছে টাকা কখনো চাইবেন না।"
        ),
    K.RiderFooter to (
        "Blood is free. Your fare is paid by the family, per leg, and recorded when the trip closes." to
            "রক্ত বিনামূল্যে। আপনার ভাড়া প্রতি ধাপে পরিবার দেয়, ট্রিপ শেষে তা রেকর্ড হয়।"
        ),

    // ---- rider status and map HUD ------------------------------------------------------
    K.StatusReserved to ("Waiting for a rider" to "রাইডারের অপেক্ষায়"),
    K.StatusGoToDonor to ("Go to the donor" to "ডোনারকে আনতে যাচ্ছেন"),
    K.StatusDonorOnBike to ("Donor on the bike" to "ডোনার বাইকে আছেন"),
    K.StatusAtBank to ("At the blood bank" to "ব্লাড ব্যাংকে আছেন"),
    K.StatusResting to ("Donor resting" to "ডোনার বিশ্রামে আছেন"),
    K.StatusReturning to ("Taking the donor home" to "ডোনারকে বাসায় পৌঁছে দিচ্ছেন"),
    K.StatusCompleted to ("Completed" to "সম্পন্ন"),
    K.HudEnRoute to ("EN ROUTE" to "পথে আছেন"),
    K.HudPickup to ("Pickup donor" to "ডোনারকে নিতে যাচ্ছেন"),
    K.HudToHospital to ("TO HOSPITAL" to "হাসপাতালে যাচ্ছেন"),
    K.HudBloodBank to ("Blood bank" to "ব্লাড ব্যাংক"),
    K.HudAtCounter to ("AT COUNTER" to "কাউন্টারে"),
    K.HudWaiting to ("Waiting at {0}" to "{0}-এ অপেক্ষা করছেন"),
    K.HudResting to ("RESTING" to "বিশ্রাম"),
    K.HudRestingText to ("Twenty minutes, then home" to "20 মিনিট, তারপর বাসায়"),
    K.HudToDropoff to ("TO DROP-OFF" to "ড্রপ-অফে যাচ্ছেন"),
    K.HudRideHome to ("Ride home" to "বাসায় ফেরা"),
    K.Trips to ("Trips" to "ট্রিপ"),
    K.Collecting to ("Collecting" to "ডোনার নিচ্ছেন"),
    K.ToHospitalPill to ("To hospital" to "হাসপাতালে"),
    K.WayHome to ("Way home" to "বাসার পথে"),
    K.DonorBloodType to ("Blood donor" to "রক্তদাতা"),
    K.PerLeg to ("per leg" to "প্রতি ধাপ"),
    K.OpeningTrip to ("Opening the trip" to "ট্রিপ খোলা হচ্ছে"),

    // ---- rider cockpit -----------------------------------------------------------------
    K.ChecklistTitle to ("Before anyone gets on" to "কেউ বাইকে ওঠার আগে"),
    K.ChecklistBody to (
        "Both, every time. It takes five seconds and it is the difference between a rider " +
            "people trust and one they complain about." to
            "প্রতিবারই দুটো। পাঁচ সেকেন্ডের কাজ, আর এটাই মানুষকে ভরসা দেওয়া রাইডার আর " +
            "অভিযোগ পাওয়া রাইডারের পার্থক্য।"
        ),
    K.Helmet to (
        "Donor has a spare helmet" to "ডোনারের জন্য অতিরিক্ত হেলমেট আছে"
        ),
    K.Charged to (
        "Phone charged enough for the map" to "ম্যাপের জন্য ফোনে যথেষ্ট চার্জ আছে"
        ),
    K.ChecklistDone to ("Checklist done" to "চেকলিস্ট সম্পন্ন"),
    K.ChecklistSaved to (
        "Saved. Now the donor reads you four digits." to "সংরক্ষিত। এখন ডোনার আপনাকে চার সংখ্যা বলবেন।"
        ),
    K.PickupTitle to ("The donor reads you four digits" to "ডোনার আপনাকে চার সংখ্যা বলবেন"),
    K.PickupBody to (
        "Ask them to read it out loud. Never ask for their number, and never take money." to
            "জোরে বলতে বলুন। ফোন নম্বর কখনো চাইবেন না, টাকাও নেবেন না।"
        ),
    K.PickupPrompt to ("Donor pickup code" to "ডোনার পিকআপ কোড"),
    K.ConfirmPickup to ("Confirm pickup" to "পিকআপ নিশ্চিত করুন"),
    K.AttemptsUsed to (
        "{0} of 5 attempts used. Ask the donor to read carefully." to
            "৫টির মধ্যে {0}টি চেষ্টা শেষ। ডোনারকে মন দিয়ে বলতে বলুন।"
        ),
    K.LockedHelp to (
        "Code entry is locked after five wrong attempts. Contact ops; the donor is waiting." to
            "পাঁচবার ভুল কোডে এন্ট্রি বন্ধ। অপারেশন্সে যোগাযোগ করুন; ডোনার অপেক্ষা করছেন।"
        ),
    K.LockedDropoff to (
        "Code entry is locked after five wrong attempts. Contact ops before you leave the donor." to
            "পাঁচবার ভুল কোডে এন্ট্রি বন্ধ। ডোনারকে রেখে যাওয়ার আগে অপারেশন্সে যোগাযোগ করুন।"
        ),
    K.CounterTitle to ("Hand the donor to the counter" to "ডোনারকে কাউন্টারে পৌঁছে দিন"),
    K.CounterBody to (
        "The blood bank types the code from the donor's own phone. You do not need it, and you " +
            "will not see it. Wait for the result: donated, not today, or cannot accept." to
            "ব্লাড ব্যাংক ডোনারের নিজের ফোন থেকে কোড লেখে। আপনার তা লাগবে না, দেখতেও পাবেন না। " +
            "ফলাফলের জন্য অপেক্ষা করুন: রক্তদান হয়েছে, আজ নয়, বা গ্রহণ করা যাচ্ছে না।"
        ),
    K.CounterNote to (
        "Nothing to type here. The counter confirms the donation, then the rest timer starts." to
            "এখানে লেখার কিছু নেই। কাউন্টার রক্তদান নিশ্চিত করলে বিশ্রামের টাইমার শুরু হবে।"
        ),
    K.RestTitleLocked to ("Donor resting (BR030)" to "ডোনার বিশ্রামে (BR030)"),
    K.RestTitleDone to ("Rest period complete" to "বিশ্রাম শেষ"),
    K.RestRuleBody to (
        "Twenty minutes, counted by the database. The way home unlocks when this reaches zero." to
            "ডেটাবেসে গোনা বিশ মিনিট। শূন্য হলে ফেরার পথ খুলবে।"
        ),
    K.RestUnlockBody to ("You can unlock the return ride now." to "এখন ফেরার রাইড খোলা যাবে।"),
    K.LockedWith to ("Locked ({0})" to "বন্ধ ({0})"),
    K.UnlockReturn to ("Unlock return ride" to "ফেরার রাইড খুলুন"),
    K.ReturnBooked to (
        "Way home booked. Leg 2 fare Tk {0}." to "ফেরার রাইড নির্ধারিত। ২য় ধাপের ভাড়া Tk {0}।"
        ),
    K.DropTitle to ("Drop them at their door" to "ডোনারকে বাসার দরজায় পৌঁছে দিন"),
    K.DropBody to (
        "The donor reads you the four-digit drop-off code, and the trip closes. Both legs are paid." to
            "ডোনার চার সংখ্যার ড্রপ-অফ কোড বলবেন, ট্রিপ শেষ হবে। দুই ধাপেরই ভাড়া পরিশোধ হবে।"
        ),
    K.DropPrompt to ("Donor drop-off code" to "ডোনার ড্রপ-অফ কোড"),
    K.ConfirmDropoff to ("Confirm drop-off" to "ড্রপ-অফ নিশ্চিত করুন"),
    K.TripClosed to ("This trip is closed" to "এই ট্রিপ সমাপ্ত হয়েছে"),
    K.TripClosedBody to ("Nothing more to do here." to "এখানে আর কিছু করার নেই।"),
    K.FareTitle to ("This trip's fare" to "এই ট্রিপের ভাড়া"),
    K.FareExplain to (
        "Leg 1 is written when the donor reaches the counter, Leg 2 when they are home. " +
            "The family pays; a donor never pays and is never paid." to
            "ডোনার কাউন্টারে পৌঁছালে ১ম ধাপ, বাসায় ফিরলে ২য় ধাপ লেখা হয়। " +
            "ভাড়া দেন পরিবার; দাতা দেন না, পানও না।"
        ),
    K.NearNoFix to (
        "No GPS fix yet, so the geofence cannot be confirmed. Allow location for BloodRide Rider " +
            "and keep the phone out of battery saver." to
            "এখনো জিপিএস ফিক্স নেই, তাই জিওফেন্স নিশ্চিত করা যাচ্ছে না। BloodRide Rider-কে " +
            "লোকেশন দিন, ফোন ব্যাটারি সেভারে রাখবেন না।"
        ),
    K.GeofenceText to (
        "The app checks you are at the donor (300 m) and at the drop-off (350 m) before a code counts." to
            "কোড গ্রহণ করার আগে অ্যাপ দেখে আপনি ডোনারের কাছে (300 m) এবং ড্রপ-অফে (350 m) আছেন কি না।"
        ),
    K.Navigate to ("Navigate" to "ম্যাপ নেভিগেশন"),
    K.CallDonor to ("Call donor" to "ডোনারকে কল"),
    K.RefreshGps to ("Refresh GPS" to "জিপিএস রিফ্রেশ"),
    K.GpsBusy to ("GPS..." to "জিপিএস..."),
    K.CallOnlyPrePickup to (
        "Call donor is shown only while you are collecting them, hidden automatically once they " +
            "are on the bike. A rider cannot text while riding." to
            "ডোনারকে নেওয়ার সময়েই 'ডোনারকে কল' দেখা যায়, বাইকে উঠলে তা নিজেই লুকিয়ে যায়। " +
            "চালানোর সময় রাইডার মেসেজ করেন না।"
        ),
    K.GreenPin to (
        "Green pin: donor's consented pickup location (disappears automatically once picked up)." to
            "সবুজ পিন: ডোনারের সম্মত পিকআপ লোকেশন (পিকআপের পর নিজেই লুকায়)।"
        ),
    K.PickupDone to (
        "Picked up. The blood bank is expecting you at {0}." to
            "পিকআপ সম্পন্ন। {0}-এ ব্লাড ব্যাংক আপনার অপেক্ষায়।"
        ),
    K.DropDone to ("Trip completed ({0}). Thank you." to "ট্রিপ সম্পন্ন ({0})। ধন্যবাদ।"),
    K.LocationNeeded to (
        "Allow location for BloodRide Rider, then tap Refresh GPS again." to
            "BloodRide Rider-কে লোকেশন দিন, তারপর আবার জিপিএস রিফ্রেশ চাপুন।"
        ),
    K.PositionRefreshed to (
        "Position refreshed. Try the four digits again." to "লোকেশন হালনাগাদ। আবার চার সংখ্যা চেষ্টা করুন।"
        ),
    K.NoFixRetry to (
        "No GPS fix yet. Allow location for BloodRide Rider, wait a moment, and tap again." to
            "এখনো জিপিএস ফিক্স নেই। BloodRide Rider-কে লোকেশন দিন, একটু অপেক্ষা করে আবার চাপুন।"
        ),

    // ---- named rider errors ------------------------------------------------------------
    K.ErrCodeLocked to (
        "Code entry is locked after five wrong attempts (BR039). Contact ops now; do not keep trying." to
            "পাঁচবার ভুলে কোড এন্ট্রি বন্ধ (BR039)। এখনই অপারেশন্সে যোগাযোগ করুন; চেষ্টা চালিয়ে যাবেন না।"
        ),
    K.ErrTooFar to (
        "You are too far away for the geofence (BR046). Move closer, tap Refresh GPS, then try the four " +
            "digits again." to
            "আপনি জিওফেন্সের বাইরে আছেন (BR046)। কাছে যান, জিপিএস রিফ্রেশ চাপুন, তারপর আবার চার সংখ্যা দিন।"
        ),
    K.ErrChecklist to (
        "Tick the spare helmet and the charged phone first (BR033). The donor cannot get on before that." to
            "আগে স্পেয়ার হেলমেট ও চার্জড ফোন টিক দিন (BR033)। তার আগে ডোনার বাইকে উঠতে পারেন না।"
        ),
    K.ErrCodeMismatch to (
        "That code does not match. Ask the donor to read it again." to
            "কোডটি মেলেনি। ডোনারকে আবার বলতে বলুন।"
        ),
    K.ErrAttempts to ("{0} of 5 attempts used." to "৫টির মধ্যে {0}টি চেষ্টা শেষ।"),
    K.ErrRestNotOver to (
        "The donor is still resting. The ride home unlocks when the twenty minutes are up." to
            "ডোনার এখনো বিশ্রামে। বিশ মিনিট পূর্ণ হলে ফেরার রাইড খুলবে।"
        ),
    K.ErrNotFound to (
        "That trip is not yours, or it is no longer active. Refresh." to
            "এই ট্রিপটি আপনার নয় বা আর সক্রিয় নেই। রিফ্রেশ করুন।"
        ),
    K.ErrWrongStage to (
        "This trip is not ready for that step yet. Refresh." to
            "এই ট্রিপ এখনো ওই ধাপের জন্য প্রস্তুত নয়। রিফ্রেশ করুন।"
        ),
    K.ErrCannotReach to ("Cannot reach BloodRide" to "BloodRide-এ পৌঁছানো যাচ্ছে না"),

    // ---- account security panel --------------------------------------------------------
    K.AccountPhone to ("Phone" to "ফোন"),
    K.YourNumber to ("Your number" to "আপনার নম্বর"),
    K.Verified to ("Verified" to "ফোন যাচাইকৃত"),
    K.NotVerified to ("Not verified" to "যাচাই হয়নি"),
    K.NoNumber to ("No number on this account" to "এই অ্যাকাউন্টে কোনো নম্বর নেই"),
    K.PhoneExplain to (
        "A code by SMS proves this phone is yours. Families never see it either way: they reach you " +
            "through the masked thread, and ops calls you when you ask." to
            "এসএমএস কোডেই প্রমাণ হয় এই ফোনটি আপনার। পরিবার কোনোভাবেই তা দেখে না: তারা " +
            "মাস্কড থ্রেডে আপনার সঙ্গে কথা বলে, আর আপনি চাইলে অপারেশন্স কল করে।"
        ),
    K.MustChange to (
        "An operator asked you to change your password. You can do it below." to
            "অপারেটর আপনার পাসওয়ার্ড বদলাতে বলেছেন। নিচে বদলাতে পারেন।"
        ),
    K.VerifyPhone to ("Verify phone (send code)" to "ফোন যাচাই করুন (কোড পাঠান)"),
    K.CodeSentFew to (
        "Code sent. It expires in a few minutes." to "কোড পাঠানো হয়েছে। কয়েক মিনিটে মেয়াদ শেষ হবে।"
        ),
    K.TypeSmsSix to ("Type the six digits from the SMS" to "এসএমএস-এর 6 সংখ্যার কোড লিখুন"),
    K.ConfirmCode to ("Confirm code" to "কোড নিশ্চিত করুন"),
    K.NumberVerified to ("This number is verified." to "এই নম্বর যাচাই করা হয়েছে।"),
    K.NewCodeOnWay to ("A new code is on its way." to "নতুন কোড পাঠানো হচ্ছে।"),
    K.PasswordExplain to (
        "Your number and password work on the website and both apps. Change it here and the new " +
            "one applies to your next sign-in." to
            "আপনার নম্বর ও পাসওয়ার্ড ওয়েবসাইট আর দুই অ্যাপেই চলে। এখানে বদলালে পরের " +
            "সাইন ইন থেকেই নতুনটি প্রযোজ্য হবে।"
        ),
    K.CurrentPassword to ("Current password" to "বর্তমান পাসওয়ার্ড"),
    K.NewPassword to (
        "New password, at least 8 characters" to "নতুন পাসওয়ার্ড, কমপক্ষে 8 অক্ষর"
        ),
    K.NewPasswordAgain to ("New password again" to "নতুন পাসওয়ার্ড আবার লিখুন"),
    K.ChangePassword to ("Change password" to "পাসওয়ার্ড আপডেট করুন"),
    K.PasswordAtLeast8 to (
        "At least 8 characters, the same rule as the website." to
            "কমপক্ষে ৮টি অক্ষর, ওয়েবসাইটের মতোই নিয়ম।"
        ),

    // ---- a request that closed, and the two donor actions that used to be missing --------
    K.Closed to ("Closed" to "বন্ধ"),
    K.RequestClosedTitle to ("This request is closed" to "এই অনুরোধটি বন্ধ হয়ে গেছে"),
    K.RequestClosedBody to (
        "The blood bank has what it needs, or the request ended. There is nothing to answer here, and " +
            "no rider is coming." to
            "ব্লাড ব্যাংকের প্রয়োজন পূরণ হয়েছে, অথবা অনুরোধটি শেষ। এখানে উত্তর দেওয়ার কিছু নেই, " +
            "কোনো রাইডারও আসছেন না।"
        ),
    K.ClosedExplain to (
        "This one closed before you answered. It stays in the list so you can see what happened." to
            "আপনি উত্তর দেওয়ার আগেই এটি বন্ধ হয়েছে। কী হয়েছে দেখতে এটি তালিকায় থাকল।"
        ),
    K.CancelMission to ("I cannot come anymore" to "আর যেতে পারব না"),
    K.CancelAsk to (
        "Cancel this trip? A backup donor is called straight away, and the request stays open until " +
            "someone can go." to
            "ট্রিপটি বাতিল করবেন? সঙ্গে সঙ্গে ব্যাকআপ দাতাকে ডাকা হবে, আর কেউ যেতে রাজি হওয়া " +
            "পর্যন্ত অনুরোধটি খোলা থাকবে।"
        ),
    K.CancelYes to ("Yes, cancel" to "হ্যাঁ, বাতিল করুন"),
    K.CancelKeep to ("Keep my place" to "আমি যাব"),
    K.CancelledNote to (
        "Cancelled. We have reopened the search for another donor." to
            "বাতিল হয়েছে। অন্য দাতার খোঁজ আবার শুরু হয়েছে।"
        ),
    K.CancelPromotedNote to (
        "Cancelled. A backup donor has been moved up, so this family is still covered." to
            "বাতিল হয়েছে। ব্যাকআপ দাতাকে এগিয়ে আনা হয়েছে, তাই এই পরিবারের ব্যবস্থা হয়ে গেছে।"
        ),
    K.CancelOnlyBeforePickup to (
        "You can cancel until your rider confirms pickup. After that the trip is closed to changes." to
            "রাইডার পিকআপ নিশ্চিত করার আগ পর্যন্ত বাতিল করা যাবে। এরপর ট্রিপে আর বদল করা যায় না।"
        ),
    K.SharePinTitle to ("Share your pickup pin" to "পিকআপ লোকেশন শেয়ার"),
    K.SharePickupPin to ("Share pickup pin" to "পিকআপ পিন শেয়ার করুন"),
    K.SharePinBody to (
        "Only the rider assigned to you sees it, and only until pickup is confirmed. Afterwards it is " +
            "gone, so your door is never kept." to
            "কেবল আপনার নির্ধারিত রাইডার এটি দেখবেন, আর কেবল পিকআপ নিশ্চিত হওয়ার আগ পর্যন্ত। " +
            "এরপর এটি মুছে যায়, তাই আপনার দরজা কোথাও জমা থাকে না।"
        ),
    K.SharePinNoFix to (
        "No location fix yet, so the pin was not shared. Turn GPS on, wait a moment, then press " +
            "Share pickup pin again." to
            "এখনো লোকেশন পাওয়া যায়নি, তাই পিন শেয়ার হয়নি। জিপিএস চালু করে একটু অপেক্ষা করুন, " +
            "তারপর আবার পিকআপ পিন শেয়ার চাপুন।"
        ),
    K.SharePinShared to ("Pin shared with your rider." to "পিন আপনার রাইডারের সঙ্গে শেয়ার হয়েছে।"),
    K.SharePinOnlyBeforePickup to (
        "A pickup pin is only useful before pickup, so sharing closes once your rider confirms it." to
            "পিকআপ পিন কেবল পিকআপের আগে কাজে লাগে, তাই রাইডার নিশ্চিত করলে শেয়ার বন্ধ হয়ে যায়।"
        ),
    K.CallMeSent to ("Call requested" to "ফোনের অনুরোধ পাঠানো হয়েছে"),

    // ---- donations and certificates -----------------------------------------------------
    K.YourDonations to ("Your donations" to "আপনার রক্তদান"),
    K.YourDonationsBody to (
        "Every donation through BloodRide, newest first. A certificate opens in your browser, where " +
            "you can save it or show it to anyone." to
            "BloodRide-এর মাধ্যমে করা প্রতিটি রক্তদান, নতুনটি আগে। সার্টিফিকেট আপনার ব্রাউজারে খুলবে, " +
            "সেখান থেকে সংরক্ষণ করতে বা কাউকে দেখাতে পারবেন।"
        ),
    K.OpenCertificate to ("Open certificate" to "সার্টিফিকেট দেখুন"),
    K.NoDonationsYet to (
        "No donation recorded yet. The first certificate appears the day a blood bank confirms one." to
            "এখনো কোনো রক্তদান রেকর্ড হয়নি। ব্লাড ব্যাংক নিশ্চিত করলে প্রথম সার্টিফিকেট দেখা যাবে।"
        ),

    // ---- rider resilience ----------------------------------------------------------------
    K.CallOps to ("Call Ops" to "অপস-এ কল করুন"),
    K.CallOpsExplain to (
        "A locked code, a broken bike, a donor who cannot come: one call to the duty phone fixes " +
            "more than the app can." to
            "কোড লক, বাইক নষ্ট, দাতা আসতে না পারা: ডিউটি ফোনে একটি কলই অ্যাপের চেয়ে বেশি কাজ করে।"
        ),
    K.CallOpsUnavailable to (
        "This deployment has not published a duty number yet. Your ops lead can add one." to
            "এই সার্ভারে এখনো ডিউটি নম্বর প্রকাশ করা হয়নি। আপনার অপস লিড যোগ করতে পারেন।"
        ),
    K.OpenGpsSettings to ("Open GPS settings" to "জিপিএস সেটিংস খুলুন"),
    K.GpsOffExplain to (
        "Location is off for this app, so the pickup geofence cannot be checked. Turn it on in " +
            "settings, then tap Refresh GPS." to
            "এই অ্যাপের জন্য লোকেশন বন্ধ, তাই পিকআপ জিওফেন্স যাচাই করা যাচ্ছে না। সেটিংসে চালু করুন, " +
            "তারপর জিপিএস রিফ্রেশ চাপুন।"
        ),
    K.ChecklistRestored to ("Your two ticks were kept." to "আপনার দুটি টিক রাখা হয়েছে।"),
    K.TripReleased to (
        "This trip is no longer yours. It was released or cancelled, so you are back on the list." to
            "এই ট্রিপটি আর আপনার নয়। এটি ছেড়ে দেওয়া বা বাতিল হয়েছে, তাই আপনি আবার তালিকায় ফিরেছেন।"
        ),

    // ---- the full named-error table (BR001 to BR053 and the API's own names) --------------
    K.ErrNotEligible to (
        "The blood bank's rule says not yet: your rest period is still running, or you paused " +
            "alerts. Your profile shows the date." to
            "নিয়ম অনুযায়ী এখনো নয়: আপনার বিশ্রামের সময় চলছে, অথবা আপনি অ্যালার্ট বন্ধ রেখেছেন। " +
            "প্রোফাইলে তারিখ দেখুন।"
        ),
    K.ErrSlipNotApproved to (
        "No alert goes out before a person at the blood bank approves the slip." to
            "ব্লাড ব্যাংকের একজন অনুমোদন না দেওয়া পর্যন্ত কোনো অ্যালার্ট যায় না।"
        ),
    K.ErrNoAlert to (
        "This alert is not yours, or it has been withdrawn. Nothing was changed." to
            "এই অ্যালার্টটি আপনার নয়, অথবা প্রত্যাহার করা হয়েছে। কিছুই বদলায়নি।"
        ),
    K.ErrAlreadyMoved to (
        "This trip has already moved to the next step. Refresh to see where it is." to
            "ট্রিপটি ইতিমধ্যে পরের ধাপে গেছে। কোথায় আছে দেখতে রিফ্রেশ করুন।"
        ),
    K.ErrClosed to (
        "This request is closed. There is nothing more to do here." to
            "এই অনুরোধটি বন্ধ হয়ে গেছে। এখানে আর কিছু করার নেই।"
        ),
    K.ErrAlreadyAnswered to (
        "You already answered this request. It cannot be answered twice." to
            "আপনি এই অনুরোধে আগেই উত্তর দিয়েছেন। দুইবার উত্তর দেওয়া যায় না।"
        ),
    K.ErrNotAllowed to (
        "This account cannot do that here. Sign in with the right account." to
            "এই অ্যাকাউন্ট এটি করতে পারে না। সঠিক অ্যাকাউন্ট দিয়ে সাইন ইন করুন।"
        ),
    K.ErrAlreadyReviewed to (
        "Someone already decided on this one. Refresh to see the result." to
            "এটির সিদ্ধান্ত আগেই নেওয়া হয়েছে। ফল দেখতে রিফ্রেশ করুন।"
        ),
    K.ErrBadLogin to (
        "That number and password do not match. Check both and try again." to
            "নম্বর ও পাসওয়ার্ড মিলছে না। দুটোই দেখে আবার চেষ্টা করুন।"
        ),
    K.ErrPhoneBlocked to (
        "This number is blocked. Talk to the BloodRide team; they can lift it." to
            "এই নম্বরটি বন্ধ করা আছে। BloodRide টিমের সঙ্গে কথা বলুন; তাঁরা খুলে দিতে পারেন।"
        ),
    K.ErrNoDonor to (
        "That donor record does not exist. Refresh and try again." to
            "এই দাতার রেকর্ড নেই। রিফ্রেশ করে আবার চেষ্টা করুন।"
        ),
    K.ErrCircleUnverified to (
        "That circle is not verified yet, so no alert can go out for it." to
            "সার্কেলটি এখনো যাচাই হয়নি, তাই এর জন্য অ্যালার্ট পাঠানো যাবে না।"
        ),
    K.ErrHealthNotCleared to (
        "You cannot donate today. Answer the health questions, or wait for the date in your record." to
            "আজ আপনি রক্ত দিতে পারবেন না। স্বাস্থ্য প্রশ্নের উত্তর দিন, অথবা রেকর্ডে থাকা তারিখ পর্যন্ত অপেক্ষা করুন।"
        ),
    K.ErrNoMission to (
        "This request has no active trip yet. Refresh in a moment." to
            "এই অনুরোধে এখনো কোনো চলমান ট্রিপ নেই। একটু পরে রিফ্রেশ করুন।"
        ),
    K.ErrMissionTaken to (
        "Another rider took this trip first. It has left your list." to
            "অন্য একজন রাইডার আগে ট্রিপটি নিয়েছেন। এটি আপনার তালিকা থেকে চলে গেছে।"
        ),
    K.ErrNotOnDuty to (
        "You are off duty. Go on duty to take trips." to
            "আপনি ডিউটির বাইরে। ট্রিপ নিতে ডিউটিতে যান।"
        ),
    K.ErrRiderBusy to (
        "You already have a trip open. Finish it before taking another." to
            "আপনার একটি ট্রিপ চলছে। আরেকটি নেওয়ার আগে সেটি শেষ করুন।"
        ),
    K.ErrNotOnRequest to (
        "You are not part of this request, so it is refused." to
            "আপনি এই অনুরোধের অংশ নন, তাই এটি নাকচ হয়েছে।"
        ),
    K.ErrNotYours to (
        "This is not yours to act on. Nothing was changed." to
            "এটি আপনার নয়। কিছুই বদলায়নি।"
        ),
    K.ErrRelayClosed to (
        "That call request is already done, so it cannot be closed twice." to
            "ফোনের অনুরোধটি আগেই সম্পন্ন হয়েছে, তাই দুইবার বন্ধ করা যায় না।"
        ),
    K.ErrNotOnTrip to (
        "You have no open trip, so no position is being sent. That is on purpose." to
            "আপনার কোনো চলমান ট্রিপ নেই, তাই লোকেশন পাঠানো হচ্ছে না। এটি ইচ্ছাকৃত।"
        ),
    K.ErrReadOnly to (
        "This record cannot be changed after it is written. That is on purpose." to
            "রেকর্ডটি লেখার পর বদলানো যায় না। এটি ইচ্ছাকৃত।"
        ),
    K.ErrNoFunds to (
        "The charity fund does not have enough for this fare. Ops has to top it up." to
            "চ্যারিটি ফান্ডে এই ভাড়ার টাকা নেই। অপারেশন্সকে টাকা যোগ করতে হবে।"
        ),
    K.ErrAlreadySponsored to (
        "This fare is already covered by a fund, so it cannot be paid twice." to
            "এই ভাড়া আগেই ফান্ড থেকে দেওয়া হয়েছে, তাই দুইবার দেওয়া যায় না।"
        ),
    K.ErrBadAmount to (
        "That number is not allowed. Check it and try again." to
            "এই সংখ্যাটি গ্রহণযোগ্য নয়। দেখে আবার চেষ্টা করুন।"
        ),
    K.ErrAlreadyPaid to (
        "This fare is already paid. Nothing was charged." to
            "এই ভাড়া আগেই পরিশোধ হয়েছে। কিছু কাটা হয়নি।"
        ),
    K.ErrPhoneInMessage to (
        "A phone number cannot be sent in masked chat. That is how both sides stay hidden." to
            "মাস্কড চ্যাটে ফোন নম্বর পাঠানো যায় না। এভাবেই দুই পক্ষের পরিচয় লুকানো থাকে।"
        ),
    K.ErrNoStock to (
        "The hospital's own stock cannot cover this request right now." to
            "হাসপাতালের নিজের স্টকে এই অনুরোধের জন্য এখন যথেষ্ট ইউনিট নেই।"
        ),
    K.ErrOtpLocked to (
        "Too many wrong codes. Wait a few minutes before asking for another SMS." to
            "অনেকবার ভুল কোড হয়েছে। আরেকটি এসএমএস চাওয়ার আগে কয়েক মিনিট অপেক্ষা করুন।"
        ),
    K.ErrPhoneNotVerified to (
        "Verify this phone number with a one-time code before signing in." to
            "সাইন ইন করার আগে একটি ওটিপি কোড দিয়ে এই ফোন নম্বরটি যাচাই করুন।"
        ),
    K.ErrChanged to (
        "Something changed on the server. Refresh and try again." to
            "সার্ভারে কিছু বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।"
        ),
    K.ErrInvalidPaymentStatus to (
        "That payment status change is not allowed." to
            "পেমেন্টের অবস্থার এই পরিবর্তনটি অনুমোদিত নয়।"
        ),
    K.ErrFareHelpNotRequested to (
        "The family did not ask a charity fund to cover this ride." to
            "এই রাইডের ভাড়া সহায়তার জন্য পরিবার চ্যারিটি ফান্ডের অনুরোধ করেনি।"
        ),
    K.ErrTokenOwned to (
        "This device's notification token is already registered to another account. Sign out there first." to
            "এই ডিভাইসের নোটিফিকেশন টোকেনটি ইতিমধ্যেই অন্য একটি অ্যাকাউন্টে নিবন্ধিত আছে। আগে সেখান থেকে সাইন আউট করুন।"
        ),
    K.ErrWrongPassword to (
        "The current password did not match. Nothing was changed." to
            "বর্তমান পাসওয়ার্ড মেলেনি। কিছুই বদলায়নি।"
        ),
    K.ErrWeakPassword to (
        "Use at least 8 characters for the password. Nothing was changed." to
            "পাসওয়ার্ডে কমপক্ষে ৮টি অক্ষর দিন। কিছুই বদলায়নি।"
        ),
    K.ErrSmsNotConfigured to (
        "This server has not switched SMS on yet. Nothing was sent." to
            "এই সার্ভারে এখনো এসএমএস চালু হয়নি। কিছু পাঠানো হয়নি।"
        ),
    K.ErrCannotCancel to (
        "This trip can no longer be cancelled from here. Call ops; the family is waiting." to
            "এই ট্রিপটি এখান থেকে আর বাতিল করা যাবে না। অপারেশন্সে কল করুন; পরিবার অপেক্ষা করছে।"
        ),
    K.ErrBadLocation to (
        "That position is not inside Bangladesh, so it was refused. Nothing was shared." to
            "লোকেশনটি বাংলাদেশের ভিতরে নয়, তাই গ্রহণ করা হয়নি। কিছু শেয়ার হয়নি।"
        ),
    K.ErrSignedOut to (
        "Please sign in again to continue." to "চালিয়ে যেতে আবার সাইন ইন করুন।"
        ),
    K.ErrGone to (
        "That item is not on the server any more, or it is not yours. Refresh and try again." to
            "এটি সার্ভারে আর নেই, অথবা এটি আপনার নয়। রিফ্রেশ করে আবার চেষ্টা করুন।"
        ),
    K.ErrBadInput to (
        "Some detail is not right. Check the boxes and try again." to
            "কিছু তথ্য ঠিক নেই। ঘরগুলো দেখে আবার চেষ্টা করুন।"
        )
)

// =====================================================================================
// A health question in the donor's language. The questions live in the database and arrive in
// English, so the same key always reads the same way here: 0018 deduplicated the questionnaire to
// `too_young_or_light` (age under 18 or over 60) and `recent_fever` (fever, cold,
// dengue, typhoid or antibiotics in the last 14 days). A key a later migration adds falls back to
// the server's own sentence rather than to a gap.
// =====================================================================================
private val HEALTH_QUESTIONS: Map<String, CopyLine> = mapOf(
    "too_young_or_light" to (
        "Are you under 18 or over 60?" to
            "আপনার বয়স কি ১৮ বছরের কম বা ৬০ বছরের বেশি?"
        ),
    "recent_fever" to (
        "Fever, cold, dengue, typhoid, or antibiotics in the last 14 days?" to
            "গত ১৪ দিনে জ্বর, ঠান্ডা, ডেঙ্গু, টাইফয়েড অথবা অ্যান্টিবায়োটিক?"
        ),
    // the old split keys, still answered by a server that has not run 0018 yet
    "fever_2w" to (
        "Fever, cold, dengue, typhoid, or antibiotics in the last 14 days?" to
            "গত ১৪ দিনে জ্বর, ঠান্ডা, ডেঙ্গু, টাইফয়েড অথবা অ্যান্টিবায়োটিক?"
        ),
    "recent_antibiotics_14d" to (
        "Antibiotics in the last 14 days, or dengue or typhoid?" to
            "গত ১৪ দিনে অ্যান্টিবায়োটিক নিয়েছেন, অথবা ডেঙ্গু বা টাইফয়েড হয়েছে?"
        ),
    "underweight_50kg" to ("Do you weigh under 50 kg now?" to "আপনার ওজন কি এখন ৫০ কেজির কম?"),
    "tattoo_6m" to (
        "Tattoo, piercing, surgery or a transfusion in the last 6 months?" to
            "গত ৬ মাসে ট্যাটু, পিয়ার্সিং, অপারেশন অথবা রক্ত নেওয়া?"
        ),
    "low_hb_anemia_history" to (
        "Were you recently deferred for low haemoglobin or anaemia?" to
            "কম হিমোগ্লোবিন বা রক্তশূন্যতার কারণে সম্প্রতি রক্তদান থেকে বিরত রাখা হয়েছিল?"
        ),
    "ever_hiv" to (
        "Were you ever told you have HIV, hepatitis B or C, a blood disorder, heart disease or cancer?" to
            "কখনো বলা হয়েছে যে আপনার এইচআইভি, হেপাটাইটিস বি বা সি, রক্তের রোগ, হৃদরোগ বা ক্যান্সার আছে?"
        ),
    "injected_drugs" to ("Have you ever injected drugs?" to "কখনো ইনজেকশনে মাদক নিয়েছেন?")
)

/** One screening question, in the language the donor chose. */
fun healthQuestionText(qKey: String, question: String, lang: AppLang): String {
    val pair = HEALTH_QUESTIONS[qKey] ?: return question
    return if (lang == AppLang.BN) pair.second else pair.first
}

// =====================================================================================
// Reading the dictionary, and the labels that depend on a server value rather than a key.
// =====================================================================================

private fun line(key: K): CopyLine = STRINGS[key] ?: (key.name to key.name)

/** One label, in one language, with `{0}` `{1}` placeholders filled in. */
fun text(lang: AppLang, key: K, vararg args: Any?): String {
    val pair = line(key)
    val template = if (lang == AppLang.BN) pair.second else pair.first
    if (args.isEmpty()) return template
    var out = template
    args.forEachIndexed { index, arg -> out = out.replace("{" + index + "}", arg?.toString() ?: "") }
    return out
}

/** The same thing inside a composable: the language comes from the composition. */
@Composable
fun loc(key: K, vararg args: Any?): String = text(LocalAppLang.current, key, *args)

/** Blood component, in the words the blood bank uses (schema check: 0014). */
fun componentLabel(value: String?, lang: AppLang = AppLang.EN): String = when (value?.lowercase()) {
    null, "", "null", "whole_blood" -> if (lang == AppLang.BN) "হোল ব্লাড" else "Whole Blood"
    "rcc", "packed_rbc" -> if (lang == AppLang.BN) "PRBC" else "RCC"
    "ffp" -> "FFP"
    "cryo" -> if (lang == AppLang.BN) "ক্রায়ো" else "Cryo"
    "plt_conc" -> if (lang == AppLang.BN) "প্লেটলেট কনসেন্ট্রেট" else "Plt.Conc"
    "plt_apheresis", "platelet_apheresis" ->
        if (lang == AppLang.BN) "প্লেটলেট অ্যাফেরেসিস" else "Platelet Apheresis"
    "prp" -> "PRP"
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

/** How the request came to exist (schema check: 0014). */
fun requestModeLabel(value: String?, lang: AppLang = AppLang.EN): String = when (value?.lowercase()) {
    null, "", "null", "voluntary" -> if (lang == AppLang.BN) "স্বেচ্ছাসেবী" else "Voluntary"
    "stock_swap" ->
        if (lang == AppLang.BN) "হাসপাতালের স্টক বিনিময়" else "Hospital Stock Swap"
    "replacement" -> if (lang == AppLang.BN) "রিপ্লেসমেন্ট" else "Replacement"
    "exchange" -> if (lang == AppLang.BN) "বিনিময়" else "Exchange"
    "thalassemia", "thalassaemia" -> if (lang == AppLang.BN) "থ্যালাসেমিয়া" else "Thalassemia"
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

fun urgencyLabel(value: String?, lang: AppLang = AppLang.EN): String = when (value?.lowercase()) {
    "emergency" -> text(lang, K.UrgencyEmergency)
    "urgent" -> text(lang, K.UrgencyUrgent)
    "scheduled" -> text(lang, K.UrgencyScheduled)
    null, "", "null" -> text(lang, K.UrgencyScheduled)
    else -> value.replaceFirstChar { it.uppercase() }
}

/**
 * Every refusal the API can send, as a key. BR001 to BR053 are the database's named errors (read
 * out of db/routines.sql, db/triggers.sql and the migrations), the rest are the names the routes
 * put in `detail.error`. One table, so a donor and a rider read the same rule in the same words,
 * and so a code that is added later is one line rather than a hunt through three screens.
 */
fun errorKey(code: String): K? = when (code) {
    // ---- what the database says, by name -------------------------------------------------
    "BR001", "donor_not_eligible" -> K.ErrNotEligible
    "BR002", "slip_not_approved" -> K.ErrSlipNotApproved
    "BR003", "request_not_found", "not_found", "fund_not_found", "circle_not_found",
    "payment_not_found", "user_not_found", "no_such_user", "no_account" -> K.ErrGone
    "BR004", "alert_not_found" -> K.ErrNoAlert
    "BR005", "status_backwards" -> K.ErrAlreadyMoved
    "BR006", "request_closed", "closed" -> K.ErrClosed
    "BR007", "already_responded" -> K.ErrAlreadyAnswered
    "BR008", "not_allowed", "not_in_circle", "not_donor", "not_staff", "not_admin",
    "not_rider", "not_leader", "not_ops", "not_your_hospital" -> K.ErrNotAllowed
    "BR012", "already_reviewed", "already_recorded" -> K.ErrAlreadyReviewed
    "BR013", "bad_login" -> K.ErrBadLogin
    "BR014", "phone_taken" -> K.ErrPhoneTaken
    "BR015", "phone_blocked" -> K.ErrPhoneBlocked
    "BR016", "donor_not_found", "not_donor_yet" -> K.ErrNoDonor
    "BR017", "circle_unverified" -> K.ErrCircleUnverified
    "BR018", "invite_bad" -> K.ErrInviteBad
    "BR020", "health_not_cleared" -> K.ErrHealthNotCleared
    "BR021", "mission_not_found", "no_mission" -> K.ErrNoMission
    "BR022", "mission_taken" -> K.ErrMissionTaken
    "BR023", "rider_not_available" -> K.ErrNotOnDuty
    "BR024", "rider_busy" -> K.ErrRiderBusy
    "BR025", "BR037", "not_on_request" -> K.ErrNotOnRequest
    "BR030", "rest_not_over" -> K.ErrRestNotOver
    "BR031", "wrong_stage", "bad_outcome", "bad_reason", "bad_kind", "bad_invite_kind" ->
        K.ErrWrongStage
    "BR032", "code_mismatch" -> K.ErrCodeMismatch
    "BR033", "checklist_missing" -> K.ErrChecklist
    "BR034", "not_your_mission", "not_your_donation" -> K.ErrNotYours
    "BR035", "not_ops" -> K.ErrNotAllowed
    "BR036", "relay_closed" -> K.ErrRelayClosed
    "BR038", "not_on_a_trip" -> K.ErrNotOnTrip
    "BR039", "code_locked" -> K.ErrCodeLocked
    "BR040", "payout_immutable", "ledger_immutable" -> K.ErrReadOnly
    "BR041", "insufficient_funds" -> K.ErrNoFunds
    "BR042", "already_sponsored" -> K.ErrAlreadySponsored
    "BR043", "bad_amount", "bad_uses", "bad_wait_days", "bad_cap", "bad_units" -> K.ErrBadAmount
    "BR044", "already_paid" -> K.ErrAlreadyPaid
    "BR045", "phone_in_message", "bad_payment_status" -> K.ErrPhoneInMessage
    "BR046", "rider_too_far" -> K.ErrTooFar
    "BR047", "insufficient_stock" -> K.ErrNoStock
    "BR048", "phone_not_verified" -> K.ErrPhoneNotVerified
    "otp_locked" -> K.ErrOtpLocked
    "BR049" -> K.ErrChanged
    "BR052", "invalid_payment_status" -> K.ErrInvalidPaymentStatus
    "BR053", "fare_help_not_requested" -> K.ErrFareHelpNotRequested
    "token_owned" -> K.ErrTokenOwned
    "BR050", "wrong_password", "current_password_mismatch" -> K.ErrWrongPassword
    "BR051", "weak_password" -> K.ErrWeakPassword

    // ---- what the routes say, by name ----------------------------------------------------
    "invalid_otp", "otp_invalid" -> K.ErrInvalidOtp
    "otp_cooldown" -> K.ErrOtpCooldown
    "rate_limited", "too_many_requests", "too_many_donors", "too_many_streams" -> K.ErrRateLimited
    "sms_failed", "sms_provider_unreachable" -> K.ErrSmsFailed
    "sms_not_configured" -> K.ErrSmsNotConfigured
    "bad_blood_group" -> K.ErrBadBloodGroup
    "cannot_cancel" -> K.ErrCannotCancel
    "bad_location" -> K.ErrBadLocation
    "not_found_trip" -> K.ErrNotFound
    "signed_out" -> K.ErrSignedOut
    "bad_input", "invalid_input", "bad_phone", "bad_name", "bad_date", "bad_time",
    "bad_sex", "bad_hours", "bad_km", "bad_message", "bad_report", "bad_feeling",
    "bad_interval", "bad_component", "bad_urgency", "bad_request_mode", "bad_method",
    "missing_ref", "missing_token", "incomplete" -> K.ErrBadInput
    "db_unavailable", "missing_endpoint", "no_device", "missing_push_keys", "push_failed" ->
        K.ErrFeatureOff
    else -> null
}

/**
 * A named error in the person's language, with the server's own sentence only as a last resort in
 * English. In Bangla a translation is never replaced by an untranslated server string: an unknown
 * code becomes one calm sentence rather than an English leak, which is what the audit found.
 */
fun errorText(code: String, status: Int, fallback: String?, lang: AppLang): String {
    errorKey(code)?.let { return text(lang, it) }
    return when {
        status == 401 -> text(lang, K.ErrSignedOut)
        status == 403 -> text(lang, K.ErrNotAllowed)
        status == 404 -> text(lang, K.ErrGone)
        status == 429 -> text(lang, K.ErrRateLimited)
        status >= 500 -> text(lang, K.ErrChanged)
        lang == AppLang.BN -> text(lang, K.ErrChanged)
        else -> fallback ?: text(lang, K.ErrGeneric)
    }
}

/**
 * An auth failure in the person's language. The server sends a named error; the app turns it into
 * a sentence a donor can act on instead of "invalid_otp".
 */
fun authErrorText(e: Throwable, lang: AppLang): String {
    if (e is Api.Failure) return errorText(e.code, e.status, e.message, lang)
    val raw = e.message.orEmpty()
    val looksOffline = e is java.io.IOException && !raw.contains("HTTP")
    return if (looksOffline || raw.isBlank()) {
        text(lang, K.ErrNetwork)
    } else if (lang == AppLang.BN) {
        text(lang, K.ErrChanged)
    } else {
        raw
    }
}

/**
 * The rider's failures, with the one code that carries how many attempts are left. A race loss
 * (BR022) and "you are already on a trip" (BR024) are different sentences, because they ask the
 * rider to do different things: one is bad luck, the other is finish the job in hand.
 */
fun riderError(e: Throwable, lang: AppLang): String {
    if (e is Api.Failure) {
        val named = errorKey(e.code)
        if (e.code == "code_mismatch" || e.code == "BR032") {
            val used = e.attempts?.let { " " + text(lang, K.ErrAttempts, it) } ?: ""
            return text(lang, K.ErrCodeMismatch) + used
        }
        if (named != null) return text(lang, named)
        return errorText(e.code, e.status, e.message, lang)
    }
    val raw = e.message.orEmpty()
    val looksOffline = e is java.io.IOException && !raw.contains("HTTP")
    return if (looksOffline || raw.isBlank()) {
        text(lang, K.ErrCannotReach)
    } else if (lang == AppLang.BN) {
        text(lang, K.ErrChanged)
    } else {
        raw
    }
}

/** The account panel's failures, including "this deployment has not switched it on yet". */
fun accountErrorText(e: Throwable, lang: AppLang): String {
    if (e is Api.Failure) {
        if (e.status == 404 || e.status == 405 || e.status == 501) return text(lang, K.ErrFeatureOff)
        return authErrorText(e, lang)
    }
    return authErrorText(e, lang)
}
