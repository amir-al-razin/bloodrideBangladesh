package bd.bloodride.app.ui

import bd.bloodride.app.data.DeepLinks
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Cold-start extras, warm onNewIntent extras, SMS https links, and bloodride:// scheme links all
 * pass through DeepLinks. Every role-routing and edge-case rule is pinned here.
 */
class DeepLinksTest {

    @Test
    fun extrasRouteAlertAndTripAndIgnoreInvalidIds() {
        assertEquals("alert:301", DeepLinks.fromExtras("301", null))
        assertEquals("trip:42", DeepLinks.fromExtras(null, "42"))
        // Request id wins when both extras are present.
        assertEquals("alert:301", DeepLinks.fromExtras("301", "42"))
        // Zero, negative, blank, or non-numeric values are ignored.
        assertNull(DeepLinks.fromExtras("0", null))
        assertNull(DeepLinks.fromExtras("-5", null))
        assertNull(DeepLinks.fromExtras("abc", null))
        assertNull(DeepLinks.fromExtras("", "  "))
        assertNull(DeepLinks.fromExtras(null, null))
    }

    @Test
    fun urlsParseHttpsHttpCustomSchemeAndRelativePaths() {
        assertEquals("alert:301", DeepLinks.fromUrl("https://bloodride.bd/alert/301"))
        assertEquals("alert:301", DeepLinks.fromUrl("http://bloodride.bd/alert/301/"))
        assertEquals("trip:42", DeepLinks.fromUrl("https://bloodride.bd/trip/42?src=sms#top"))
        assertEquals("alert:301", DeepLinks.fromUrl("bloodride://alert/301"))
        assertEquals("trip:42", DeepLinks.fromUrl("bloodride://trip/42"))
        assertEquals("alert:301", DeepLinks.fromUrl("/alert/301"))
        assertEquals("alert:301", DeepLinks.fromUrl("/alerts/301"))
        assertEquals("trip:42", DeepLinks.fromUrl("/trip/42"))
        assertEquals("trip:42", DeepLinks.fromUrl("/trips/42"))

        assertNull(DeepLinks.fromUrl("https://bloodride.bd/certificate/12"))
        assertNull(DeepLinks.fromUrl("https://bloodride.bd/alert/0"))
        assertNull(DeepLinks.fromUrl("https://bloodride.bd/alert/abc"))
        assertNull(DeepLinks.fromUrl(""))
        assertNull(DeepLinks.fromUrl("   "))
        assertNull(DeepLinks.fromUrl(null))
    }

    @Test
    fun targetForRoleNeverCrossesDonorAndRiderScreens() {
        assertEquals("alert:301", DeepLinks.targetForRole("donor", "301", null, null))
        assertNull(DeepLinks.targetForRole("donor", null, "42", null))
        assertNull(DeepLinks.targetForRole("donor", null, null, "https://bloodride.bd/trip/42"))
        assertEquals(
            "alert:301",
            DeepLinks.targetForRole("donor", null, null, "https://bloodride.bd/alert/301")
        )

        assertEquals("trip:42", DeepLinks.targetForRole("rider", null, "42", null))
        assertNull(DeepLinks.targetForRole("rider", "301", null, null))
        assertNull(DeepLinks.targetForRole("rider", null, null, "https://bloodride.bd/alert/301"))
        assertEquals(
            "trip:42",
            DeepLinks.targetForRole("rider", null, null, "https://bloodride.bd/trip/42")
        )

        // Extras take precedence over URL when both are present.
        assertEquals(
            "alert:99",
            DeepLinks.targetForRole("donor", "99", null, "https://bloodride.bd/alert/301")
        )
    }
}
