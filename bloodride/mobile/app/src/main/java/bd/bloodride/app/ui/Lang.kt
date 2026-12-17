package bd.bloodride.app.ui

import android.content.Context

/**
 * Where the one choice lives: a tiny prefs file, exactly like the onboarding flag.
 *
 * It is written by the pill and read once at launch, before the first frame, so a donor who chose
 * Bangla yesterday opens the app in Bangla today with no flash of English. The key is plain "lang"
 * with "en" / "bn", matching the browser's `br_lang`, so the same person reads the same language on
 * the website and on the phone.
 */
object LangPrefs {
    const val FILE = "bloodride_prefs"
    const val KEY = "lang"

    /** The older donor-only flag, kept readable so nobody loses their choice on upgrade. */
    private const val LEGACY_FILE = "bloodride"
    private const val LEGACY_KEY = "donor_bangla"

    fun read(context: Context): AppLang {
        val prefs = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)
        val stored = prefs.getString(KEY, null)
        if (stored != null) return AppLang.fromCode(stored)
        val legacy = runCatching {
            context.getSharedPreferences(LEGACY_FILE, Context.MODE_PRIVATE)
                .getBoolean(LEGACY_KEY, false)
        }.getOrDefault(false)
        return if (legacy) AppLang.BN else AppLang.EN
    }

    fun write(context: Context, lang: AppLang) {
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY, lang.code)
            .apply()
    }
}
