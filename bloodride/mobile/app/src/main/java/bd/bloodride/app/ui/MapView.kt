package bd.bloodride.app.ui

import android.annotation.SuppressLint
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView

/**
 * A real map, inside the app. OpenStreetMap tiles and Leaflet in a WebView: no map SDK, no API key,
 * no dependency in the build. It is the same map the family sees on the website.
 *
 * Everything it draws comes from the server: the blood bank, and - only while a rider has an open
 * trip and a position less than five minutes old - the rider's dot. Nothing else, ever.
 */
private fun mapHtml(pointsJson: String, zoom: Int, roadJson: String): String = """
<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
  html,body,#m{width:100vw;height:100vh;margin:0;padding:0;background:#f4f4f5;overflow:hidden}
  .arrow{transition:transform .4s ease}
  .leaflet-control-attribution{font-size:9px}
</style></head>
<body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var pts = $pointsJson;
  var pin = '<svg viewBox="0 0 32 40" width="30" height="38"><path d="M16 39C16 39 30 23.2 30 15A14 14 0 1 0 2 15C2 23.2 16 39 16 39Z" fill="#09090B" stroke="#fff" stroke-width="2"/><path d="M16 8v14M9 15h14" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/></svg>';
  var donorPin = '<svg viewBox="0 0 32 40" width="30" height="38"><path d="M16 39C16 39 30 23.2 30 15A14 14 0 1 0 2 15C2 23.2 16 39 16 39Z" fill="#166534" stroke="#fff" stroke-width="2"/><circle cx="16" cy="15" r="5" fill="#fff"/></svg>';
  var bike = '<div class="arrow" style="transform-origin:50% 50%"><svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="16" fill="#E11D48" fill-opacity=".12"/><circle cx="20" cy="20" r="11" fill="#E11D48" stroke="#fff" stroke-width="3"/><path d="M20 12 L25 20 L20 18.5 L15 20 Z" fill="#fff"/></svg></div>';

  var road = $roadJson;
  var map = L.map('m', {zoomControl:false, attributionControl:true, zoomSnap:0.5});
  // OpenStreetMap tiles: free, no API key required
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
              {maxZoom:19, attribution:'&copy; OpenStreetMap contributors'}).addTo(map);

  if (road.length > 2) {
    L.polyline(road, {color:'#ffffff', weight:9, opacity:.9, lineCap:'round'}).addTo(map);
    L.polyline(road, {color:'#E11D48', weight:5, opacity:.95, lineCap:'round'}).addTo(map);
  }

  var marks = {};
  var allCoords = [];
  pts.forEach(function (p) {
    allCoords.push([p.lat, p.lng]);
    if (p.kind === 'rider') {
      marks.rider = L.marker([p.lat, p.lng], {icon: L.divIcon({className:'', html: bike, iconSize:[40,40], iconAnchor:[20,20]})}).addTo(map);
      marks.riderAt = [p.lat, p.lng];
    } else if (p.kind === 'donor') {
      L.marker([p.lat, p.lng], {icon: L.divIcon({className:'', html: donorPin, iconSize:[30,38], iconAnchor:[15,38]})}).addTo(map);
      marks.donorAt = [p.lat, p.lng];
    } else {
      L.marker([p.lat, p.lng], {icon: L.divIcon({className:'', html: pin, iconSize:[30,38], iconAnchor:[15,38]})}).addTo(map);
      marks.hospitalAt = [p.lat, p.lng];
    }
  });
  if (allCoords.length >= 2) {
    map.fitBounds(allCoords, {padding:[40,40], maxZoom:16});
    if (road.length > 2) map.fitBounds(road, {padding:[30,30], maxZoom:16});
  } else if (allCoords.length === 1) {
    map.setView(allCoords[0], $zoom);
  }
  setTimeout(function () { map.invalidateSize(); }, 250);
  setTimeout(function () { map.invalidateSize(); }, 800);

  function bearing(a, b) {
    var r = Math.PI / 180;
    var y = Math.sin((b[1]-a[1])*r) * Math.cos(b[0]*r);
    var x = Math.cos(a[0]*r)*Math.sin(b[0]*r) - Math.sin(a[0]*r)*Math.cos(b[0]*r)*Math.cos((b[1]-a[1])*r);
    return Math.atan2(y, x) * 180 / Math.PI;
  }

  // glide to the new position over 1.2 s; a marker that jumps reads as a bug
  window.moveRider = function (lat, lng) {
    var to = [lat, lng];
    if (!marks.rider) {
      marks.rider = L.marker(to, {icon: L.divIcon({className:'', html: bike, iconSize:[40,40], iconAnchor:[20,20]})}).addTo(map);
      marks.riderAt = to;
      map.panTo(to, {animate:true, duration:1});
      return;
    }
    var from = marks.riderAt || to;
    var moved = from[0] !== to[0] || from[1] !== to[1];
    var el = marks.rider.getElement() && marks.rider.getElement().firstElementChild;
    if (el && moved) el.style.transform = 'rotate(' + bearing(from, to) + 'deg)';
    if (!moved) return;
    var t0 = performance.now();
    function step(now) {
      var t = Math.min(1, (now - t0) / 1200), e = 1 - Math.pow(1 - t, 3);
      marks.rider.setLatLng([from[0] + (to[0]-from[0])*e, from[1] + (to[1]-from[1])*e]);
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
    map.panTo(to, {animate:true, duration:1});
    marks.riderAt = to;
  };
</script></body></html>
""".trimIndent()

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun MapView(
    hospitalLat: Double?, hospitalLng: Double?,
    riderLat: Double?, riderLng: Double?,
    donorLat: Double? = null, donorLng: Double? = null,
    riderLabel: String = "Rider",
    height: Int = 200,
    route: List<Pair<Double, Double>> = emptyList()
) {
    val road = if (route.isEmpty()) "[]" else
        route.joinToString(",", "[", "]") { (lat, lng) -> "[$lat,$lng]" }
    val points = buildList {
        if (hospitalLat != null && hospitalLng != null)
            add("""{"id":"hospital","kind":"hospital","lat":$hospitalLat,"lng":$hospitalLng,"label":"Blood bank"}""")
        if (donorLat != null && donorLng != null)
            add("""{"id":"donor","kind":"donor","lat":$donorLat,"lng":$donorLng,"label":"Donor pickup"}""")
        if (riderLat != null && riderLng != null)
            add("""{"id":"rider","kind":"rider","lat":$riderLat,"lng":$riderLng,"label":"$riderLabel"}""")
    }
    if (points.isEmpty()) return

    Box(Modifier.fillMaxWidth().height(height.dp).clip(RoundedCornerShape(18.dp))) {
        AndroidView(
            modifier = Modifier.fillMaxWidth().height(height.dp),
            factory = { context ->
                WebView(context).apply {
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                    webViewClient = WebViewClient()
                    webChromeClient = object : WebChromeClient() {
                        override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                            Log.d("BloodRideMap", "${msg.messageLevel()}: ${msg.message()} (${msg.lineNumber()})")
                            return true
                        }
                    }
                    setBackgroundColor(android.graphics.Color.parseColor("#f4f4f5"))
                    tag = "br-map"
                    loadDataWithBaseURL("https://bloodridebd.com", mapHtml(points.joinToString(",", "[", "]"), 14, road),
                        "text/html", "utf-8", null)
                }
            },
            update = { web ->
                if (riderLat != null && riderLng != null && hospitalLat != null) {
                    web.evaluateJavascript("window.moveRider && window.moveRider($riderLat, $riderLng)", null)
                }
            }
        )
    }
}
