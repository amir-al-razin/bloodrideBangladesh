package bd.bloodride.app.ui

import android.annotation.SuppressLint
import android.webkit.WebView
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
private fun mapHtml(pointsJson: String, zoom: Int): String = """
<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
  html,body,#m{height:100%;margin:0;background:#f4f4f5}
  .pin{background:#E11D48;border:3px solid #fff;border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,.35)}
  .me{background:#09090B;border:3px solid #fff;border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,.35)}
  .leaflet-control-attribution{font-size:9px}
</style></head>
<body><div id="m"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var pts = $pointsJson;
  var map = L.map('m', {zoomControl:false, attributionControl:true});
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:18, attribution:'&copy; OpenStreetMap'}).addTo(map);
  var marks = {};
  pts.forEach(function (p) {
    var icon = L.divIcon({className:'', html:'<div class="' + (p.kind === 'rider' ? 'me' : 'pin') + '" style="width:16px;height:16px"></div>', iconSize:[16,16], iconAnchor:[8,8]});
    marks[p.id] = L.marker([p.lat, p.lng], {icon: icon}).addTo(map).bindTooltip(p.label);
  });
  var focus = pts.filter(function(p){return p.kind==='rider'})[0] || pts[0];
  if (focus) map.setView([focus.lat, focus.lng], $zoom);
  window.moveRider = function (lat, lng) {
    if (marks.rider) { marks.rider.setLatLng([lat, lng]); } 
    else {
      marks.rider = L.marker([lat, lng], {icon: L.divIcon({className:'', html:'<div class="me" style="width:16px;height:16px"></div>', iconSize:[16,16], iconAnchor:[8,8]})}).addTo(map).bindTooltip('Rider');
    }
    map.setView([lat, lng]);
  };
</script></body></html>
""".trimIndent()

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun MapView(
    hospitalLat: Double?, hospitalLng: Double?,
    riderLat: Double?, riderLng: Double?,
    riderLabel: String = "Rider",
    height: Int = 200
) {
    val points = buildList {
        if (hospitalLat != null && hospitalLng != null)
            add("""{"id":"hospital","kind":"hospital","lat":$hospitalLat,"lng":$hospitalLng,"label":"Blood bank"}""")
        if (riderLat != null && riderLng != null)
            add("""{"id":"rider","kind":"rider","lat":$riderLat,"lng":$riderLng,"label":"$riderLabel"}""")
    }
    if (points.isEmpty()) return

    Box(Modifier.fillMaxWidth().height(height.dp).clip(RoundedCornerShape(18.dp))) {
        AndroidView(
            modifier = Modifier.fillMaxWidth().height(height.dp),
            factory = { context ->
                WebView(context).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.loadWithOverviewMode = true
                    settings.useWideViewPort = true
                    setBackgroundColor(android.graphics.Color.parseColor("#f4f4f5"))
                    tag = "br-map"
                    loadDataWithBaseURL("https://bloodridebd.com", mapHtml(points.joinToString(",", "[", "]"), 14),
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
