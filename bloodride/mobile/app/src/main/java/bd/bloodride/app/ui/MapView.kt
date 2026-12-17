package bd.bloodride.app.ui

import android.annotation.SuppressLint
import android.util.Log
import android.view.MotionEvent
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
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import org.json.JSONObject

/**
 * A real map, inside the app, with no map SDK, no API key and no bill.
 *
 * Two engines in one page, chosen at load time:
 *
 *  - MapLibre GL JS drawing OpenFreeMap's Positron vector tiles, recoloured to Pure Tonal Sora.
 *    Vector labels stay crisp at any zoom and the route reads as one continuous line, which is
 *    what makes a map feel like Uber rather than like a scanned paper map.
 *  - Leaflet with the Esri Light Gray raster basemap, for a budget phone or an emulator whose
 *    WebView has no WebGL context, or when the vector style cannot be fetched. Same pins, same
 *    route colours, same window.moveRider bridge, so nothing above this file has to know.
 *
 * Dhaka is written in Bengali, and WebGL draws Bengali conjuncts badly inside an SDF glyph atlas.
 * So every symbol layer is re-pointed at name:en / name:latin first and only then falls back to
 * name, and commercial POIs are hidden: a rider needs the road and the blood bank, not a phone shop.
 *
 * Everything it draws comes from the server: the blood bank, and - only while a rider has an open
 * trip and a position less than five minutes old - the rider's dot. Nothing else, ever.
 */
private fun mapHtml(pointsJson: String, zoom: Int, roadJson: String, hudJson: String): String = """
<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css">
<style>
  html,body{margin:0;padding:0;height:100%;width:100%;overflow:hidden;background:#f2f4f7;
    font-family:-apple-system,'DM Sans',Roboto,sans-serif}
  #m{position:absolute;inset:0;width:100%;height:100%}
  .maplibregl-ctrl-attrib,.leaflet-control-attribution{font-size:9px;opacity:.55}
  .pin{display:flex;flex-direction:column;align-items:center;gap:5px}
  .pin .lbl{background:#0a0d12;color:#fff;padding:4px 10px;border-radius:999px;font-size:11px;
    font-weight:700;white-space:nowrap;box-shadow:0 6px 16px rgba(10,13,18,.22)}
  .pin .lbl.light{background:#fff;color:#0a0d12;box-shadow:0 4px 12px rgba(10,13,18,.16)}
  .dot{width:30px;height:30px;border-radius:999px;border:3px solid #fff;display:flex;
    align-items:center;justify-content:center;color:#fff;font-weight:900;font-size:15px;line-height:1}
  .dot.hosp{background:#be123c;box-shadow:0 4px 10px rgba(190,18,60,.35)}
  .dot.donor{background:#13793b;box-shadow:0 4px 10px rgba(19,121,59,.3)}
  .dot.donor span{width:10px;height:10px;border-radius:999px;background:#fff;display:block}
  .puck{width:40px;height:40px;border-radius:999px;background:#0a0d12;border:3px solid #fff;
    display:flex;align-items:center;justify-content:center;
    box-shadow:0 6px 16px rgba(10,13,18,.32)}
  .puck .arrow{transition:transform .6s linear;transform-origin:50% 50%;display:flex}
  #hud{position:absolute;top:12px;left:12px;right:12px;display:none;align-items:center;
    gap:8px;pointer-events:none;z-index:5}
  #hudBadge{background:#be123c;color:#fff;padding:6px 11px;border-radius:999px;font-size:11.5px;
    font-weight:800;letter-spacing:.4px;white-space:nowrap;margin-right:8px;
    box-shadow:0 6px 16px rgba(190,18,60,.28);font-family:'IBM Plex Mono',monospace}
  #hudText{background:#0a0d12;color:#fff;padding:7px 13px;border-radius:999px;font-size:12.5px;
    font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
    box-shadow:0 10px 24px rgba(10,13,18,.22)}
</style></head>
<body>
<div id="m"></div>
<div id="hud"><span id="hudBadge"></span><span id="hudText"></span></div>
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var PTS = $pointsJson;
var ROAD = $roadJson;
var ZOOM = $zoom;
var HUD = $hudJson;

var MAP_READY = false, SWITCHED = false, VECTOR = null;
var RASTER_MAP = null, RASTER_HALO = null, RASTER_MAIN = null;
var riderMarker = null, riderAt = null;

function el(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ---- floating stage HUD pill, the Uber habit a rider reads without stopping ---- */
function applyHud(hud) {
  var box = el('hud'), badge = el('hudBadge'), text = el('hudText');
  if (!box) return;
  if (!hud || (!hud.badge && !hud.text)) { box.style.display = 'none'; return; }
  box.style.display = 'flex';
  badge.style.display = hud.badge ? 'inline-block' : 'none';
  text.style.display = hud.text ? 'inline-block' : 'none';
  badge.textContent = hud.badge || '';
  text.textContent = hud.text || '';
}
window.setHud = function (badge, text) { applyHud({ badge: badge, text: text }); };
applyHud(HUD);

function hasWebGL() {
  try {
    var canvas = document.createElement('canvas');
    return !!window.WebGLRenderingContext &&
      !!(canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
  } catch (e) { return false; }
}

/* ---- shared pin markup, identical in both engines ---- */
var PUCK = '<div class="puck"><div class="arrow"><svg width="18" height="18" viewBox="0 0 24 24" ' +
  'fill="#ffffff"><path d="M21 12L4 4l4 8-4 8 17-8z"/></svg></div></div>';

function pinMarkup(p) {
  if (p.kind === 'rider') {
    return '<div class="pin"><div class="lbl light">' + esc(p.label) + '</div>' + PUCK + '</div>';
  }
  if (p.kind === 'donor') {
    return '<div class="pin"><div class="lbl">Pickup</div>' +
      '<div class="dot donor"><span></span></div></div>';
  }
  var hospRaw = p.label || 'Hospital';
  var hospShort = hospRaw.length > 16 ? 'Hospital' : hospRaw;
  return '<div class="pin" title="' + esc(hospRaw) + '"><div class="lbl">' + esc(hospShort) + '</div>' +
    '<div class="dot hosp">+</div></div>';
}

function points() { return PTS || []; }
function findPoint(kind) {
  var list = points();
  for (var i = 0; i < list.length; i++) {
    if (list[i].kind === kind) return list[i];
  }
  return null;
}
function routeFeature(coordsLatLng) {
  var coords = [];
  for (var i = 0; i < coordsLatLng.length; i++) coords.push([coordsLatLng[i][1], coordsLatLng[i][0]]);
  return { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } };
}
function syncRouteOnMap() {
  if (!ROAD || ROAD.length < 2) return;
  if (VECTOR && MAP_READY) {
    try {
      var src = VECTOR.getSource('route');
      if (src) src.setData(routeFeature(ROAD));
    } catch (e) { }
  }
  if (RASTER_MAP && RASTER_HALO && RASTER_MAIN) {
    try {
      RASTER_HALO.setLatLngs(ROAD);
      RASTER_MAIN.setLatLngs(ROAD);
    } catch (e) { }
  }
}
function initAutoRoute() {
  if (ROAD && ROAD.length >= 2) return;
  var riderPt = findPoint('rider');
  var destPt = findPoint('donor') || findPoint('hospital');
  if (!riderPt || !destPt) return;
  ROAD = [[riderPt.lat, riderPt.lng], [destPt.lat, destPt.lng]];
  if (typeof fetch !== 'function') return;
  var url = 'https://router.project-osrm.org/route/v1/driving/' +
    riderPt.lng + ',' + riderPt.lat + ';' + destPt.lng + ',' + destPt.lat +
    '?overview=full&geometries=geojson';
  fetch(url)
    .then(function (res) { return res && res.ok ? res.json() : null; })
    .then(function (data) {
      var coords = data && data.routes && data.routes[0] && data.routes[0].geometry &&
        data.routes[0].geometry.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) return;
      var next = [];
      for (var i = 0; i < coords.length; i++) next.push([coords[i][1], coords[i][0]]);
      ROAD = next;
      syncRouteOnMap();
    })
    .catch(function () { /* keep the 2-point line when offline */ });
}
function allLatLng() {
  var out = [];
  for (var i = 0; i < points().length; i++) out.push([points()[i].lat, points()[i].lng]);
  return out;
}

function bearing(a, b) {
  var r = Math.PI / 180;
  var y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r);
  var x = Math.cos(a[0] * r) * Math.sin(b[0] * r) -
    Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r);
  return Math.atan2(y, x) * 180 / Math.PI;
}

/* both engines expose one arrow, so a bearing change reads as one smooth turn */
function rotatePuck(deg) {
  var node = document.querySelector('.puck .arrow');
  if (node) node.style.transform = 'rotate(' + deg + 'deg)';
}

/* ==================================================================================
   Engine 1: MapLibre GL + OpenFreeMap vector tiles, recoloured to Pure Tonal Sora
   ================================================================================== */
function vectorEngine() {
  var first = allLatLng();
  /* A position can arrive before the style does. Hold it, then hand it to the real bridge. */
  var pending = null;
  window.moveRider = function (lat, lng) { pending = [lat, lng]; };
  var map = new maplibregl.Map({
    container: 'm',
    style: 'https://tiles.openfreemap.org/styles/positron',
    center: first.length ? [first[0][1], first[0][0]] : [90.4125, 23.8103],
    zoom: ZOOM - 1,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
  map.touchZoomRotate.disableRotation();

  map.on('style.load', function () {
    MAP_READY = true;
    var layers = (map.getStyle().layers || []);
    for (var i = 0; i < layers.length; i++) {
      var layer = layers[i];
      try {
        /* 1. a rider needs the road, not a shop: every commercial POI layer goes away */
        if (layer.id.indexOf('poi') !== -1) {
          map.setLayoutProperty(layer.id, 'visibility', 'none');
          continue;
        }
        /* 2. English Dhaka labels: WebGL SDF cannot draw Bengali conjuncts, so never ask it to */
        if (layer.type === 'symbol') {
          var field = map.getLayoutProperty(layer.id, 'text-field');
          if (field !== undefined) {
            map.setLayoutProperty(layer.id, 'text-field',
              ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]);
          }
        }
        /* 3. Pure Tonal Sora ground */
        if (layer.type === 'background') {
          map.setPaintProperty(layer.id, 'background-color', '#f2f4f7');
        }
        if (layer.id.indexOf('water') !== -1 && layer.type === 'fill') {
          map.setPaintProperty(layer.id, 'fill-color', '#d6e2f0');
        }
        if ((layer.id.indexOf('park') !== -1 || layer.id.indexOf('landcover') !== -1 ||
             layer.id.indexOf('grass') !== -1) && layer.type === 'fill') {
          map.setPaintProperty(layer.id, 'fill-color', '#e7efe9');
        }
        if (layer.id.indexOf('building') !== -1 && layer.type === 'fill') {
          map.setPaintProperty(layer.id, 'fill-color', '#e5e9f0');
          map.setPaintProperty(layer.id, 'fill-opacity', 0.85);
        }
      } catch (e) { /* one odd layer never costs us the map */ }
    }

    /* 4. the road as one line with a white halo: the Uber signature.
       The API sends [[lat, lng], ...]; MapLibre wants [[lng, lat], ...]. */
    if (ROAD && ROAD.length > 1) {
      map.addSource('route', {
        type: 'geojson',
        data: routeFeature(ROAD)
      });
      map.addLayer({
        id: 'route-halo', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 10 }
      });
      map.addLayer({
        id: 'route-main', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0a0d12', 'line-width': 5.5 }
      });
    }

    /* 5. callout pins */
    for (var p = 0; p < points().length; p++) {
      var point = points()[p];
      var node = document.createElement('div');
      node.innerHTML = pinMarkup(point);
      var marker = new maplibregl.Marker({ element: node, anchor: 'bottom' })
        .setLngLat([point.lng, point.lat]).addTo(map);
      if (point.kind === 'rider') { riderMarker = marker; riderAt = [point.lat, point.lng]; }
    }

    /* 6. frame the journey, once */
    var all = allLatLng();
    var fitPad = { top: 76, bottom: 48, left: 72, right: 72 };
    if (ROAD && ROAD.length > 1) {
      var roadBounds = new maplibregl.LngLatBounds();
      for (var q = 0; q < ROAD.length; q++) roadBounds.extend([ROAD[q][1], ROAD[q][0]]);
      map.fitBounds(roadBounds, { padding: fitPad, maxZoom: 16, duration: 0 });
    } else if (all.length >= 2) {
      var bounds = new maplibregl.LngLatBounds();
      for (var c = 0; c < all.length; c++) bounds.extend([all[c][1], all[c][0]]);
      map.fitBounds(bounds, { padding: fitPad, maxZoom: 16, duration: 0 });
    } else if (all.length === 1) {
      map.jumpTo({ center: [all[0][1], all[0][0]], zoom: ZOOM });
    }

    /* 7. the rider bridge: same signature as the raster engine */
    window.moveRider = function (lat, lng) {
      if (!riderMarker) {
        var fresh = document.createElement('div');
        fresh.innerHTML = pinMarkup({ kind: 'rider', label: 'You' });
        riderMarker = new maplibregl.Marker({ element: fresh, anchor: 'bottom' })
          .setLngLat([lng, lat]).addTo(map);
        riderAt = [lat, lng];
        map.easeTo({ center: [lng, lat], duration: 900 });
        return;
      }
      var from = riderAt || [lat, lng];
      var moved = from[0] !== lat || from[1] !== lng;
      if (!moved) return;
      rotatePuck(bearing(from, [lat, lng]));
      var t0 = performance.now();
      var startLng = from[1], startLat = from[0];
      function step(now) {
        var t = Math.min(1, (now - t0) / 1200), e = 1 - Math.pow(1 - t, 3);
        riderMarker.setLngLat([startLng + (lng - startLng) * e, startLat + (lat - startLat) * e]);
        if (t < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
      riderAt = [lat, lng];
      if (!map.getBounds().contains([lng, lat])) map.easeTo({ center: [lng, lat], duration: 1200 });
    };
    if (pending) window.moveRider(pending[0], pending[1]);
  });

  map.on('error', function (ev) {
    if (ev && ev.error) console.log('maplibre: ' + ev.error.message);
  });

  /* A vector style that never arrives would leave a grey box: fall back rather than wait. */
  setTimeout(function () {
    if (MAP_READY || SWITCHED) return;
    SWITCHED = true;
    try { map.remove(); } catch (e) { }
    VECTOR = null;
    el('m').innerHTML = '';
    rasterEngine();
  }, 9000);

  return map;
}

/* ==================================================================================
   Engine 2: Leaflet + Esri World Light Gray, the same picture without WebGL
   ================================================================================== */
function rasterEngine() {
  if (typeof L === 'undefined') return;
  var map = L.map('m', { zoomControl: false, attributionControl: true, zoomSnap: 0.5 });
  RASTER_MAP = map;
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 19, attribution: '&copy; Esri, OpenStreetMap contributors' }).addTo(map);

  if (ROAD && ROAD.length > 1) {
    RASTER_HALO = L.polyline(ROAD, { color: '#ffffff', weight: 10, opacity: 1, lineCap: 'round', lineJoin: 'round' })
      .addTo(map);
    RASTER_MAIN = L.polyline(ROAD, { color: '#0a0d12', weight: 5.5, opacity: 1, lineCap: 'round', lineJoin: 'round' })
      .addTo(map);
  }

  var marks = {};
  var all = [];
  for (var i = 0; i < points().length; i++) {
    var p = points()[i];
    all.push([p.lat, p.lng]);
    var rider = p.kind === 'rider';
    var icon = L.divIcon({
      className: '', html: pinMarkup(p),
      iconSize: rider ? [40, 72] : [34, 74],
      iconAnchor: rider ? [20, 68] : [17, 66]
    });
    var marker = L.marker([p.lat, p.lng], { icon: icon }).addTo(map);
    if (rider) { marks.rider = marker; marks.riderAt = [p.lat, p.lng]; }
  }

  if (ROAD && ROAD.length > 1) map.fitBounds(ROAD, { padding: [36, 36], maxZoom: 16 });
  else if (all.length >= 2) map.fitBounds(all, { padding: [42, 42], maxZoom: 16 });
  else if (all.length === 1) map.setView(all[0], ZOOM);

  setTimeout(function () { map.invalidateSize(); }, 250);
  setTimeout(function () { map.invalidateSize(); }, 800);

  window.moveRider = function (lat, lng) {
    var to = [lat, lng];
    if (!marks.rider) {
      marks.rider = L.marker(to, {
        icon: L.divIcon({
          className: '', html: pinMarkup({ kind: 'rider', label: 'You' }),
          iconSize: [40, 72], iconAnchor: [20, 68]
        })
      }).addTo(map);
      marks.riderAt = to;
      map.panTo(to, { animate: true, duration: 1 });
      return;
    }
    var from = marks.riderAt || to;
    var moved = from[0] !== to[0] || from[1] !== to[1];
    if (!moved) return;
    rotatePuck(bearing(from, to));
    var t0 = performance.now();
    function step(now) {
      var t = Math.min(1, (now - t0) / 1200), e = 1 - Math.pow(1 - t, 3);
      marks.rider.setLatLng([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]);
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
    marks.riderAt = to;
    if (!map.getBounds().contains(to)) map.panTo(to, { animate: true, duration: 1 });
  };

  MAP_READY = true;
}

/* ==================================================================================
   Pick an engine once. WebGL plus the vector library, or the raster map. Never an empty box.
   ================================================================================== */
(function boot() {
  initAutoRoute();
  if (hasWebGL() && typeof maplibregl !== 'undefined') {
    try {
      VECTOR = vectorEngine();
      return;
    } catch (e) {
      console.log('vector unavailable: ' + (e && e.message));
      try { if (VECTOR) VECTOR.remove(); } catch (e2) { }
      VECTOR = null;
      el('m').innerHTML = '';
    }
  }
  rasterEngine();
})();
</script></body></html>
""".trimIndent()

/**
 * A map that draws but never eats a gesture. The map sits inside a scrolling page, and a WebView
 * that pans would swallow the vertical drag a rider uses to reach the button below it. Touches fall
 * through to the page, so one thumb still scrolls the cockpit.
 */
@SuppressLint("ClickableViewAccessibility")
private class PassiveMapView(context: android.content.Context) : WebView(context) {
    // Deliberately not clickable: there is no click to perform, and the page above it scrolls.
    override fun onTouchEvent(event: MotionEvent): Boolean = false
}

/** What the WebView already knows, so a recomposition does not re-send the same JavaScript. */
private class MapBridge {
    var hudBadge: String? = null
    var hudText: String? = null
    var riderLat: Double? = null
    var riderLng: Double? = null
}

/**
 * The live map. The pins are the blood bank, the donor's consented pickup point while it is still
 * allowed to be shared, and the rider's own dot. The optional [hudBadge] and [hudText] draw the
 * floating stage pill over the map, so "EN ROUTE / Pickup donor" is readable at a glance.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun MapView(
    hospitalLat: Double?, hospitalLng: Double?,
    riderLat: Double?, riderLng: Double?,
    donorLat: Double? = null, donorLng: Double? = null,
    riderLabel: String = "Rider",
    height: Int = 200,
    route: List<Pair<Double, Double>> = emptyList(),
    hudBadge: String? = null,
    hudText: String? = null
) {
    val road = if (route.isEmpty()) "[]" else
        route.joinToString(",", "[", "]") { (lat, lng) -> "[$lat,$lng]" }
    val points = buildList {
        if (hospitalLat != null && hospitalLng != null) add(
            JSONObject().put("id", "hospital").put("kind", "hospital")
                .put("lat", hospitalLat).put("lng", hospitalLng).put("label", "Blood bank")
        )
        if (donorLat != null && donorLng != null) add(
            JSONObject().put("id", "donor").put("kind", "donor")
                .put("lat", donorLat).put("lng", donorLng).put("label", "Pickup")
        )
        if (riderLat != null && riderLng != null) add(
            JSONObject().put("id", "rider").put("kind", "rider")
                .put("lat", riderLat).put("lng", riderLng).put("label", riderLabel)
        )
    }
    if (points.isEmpty()) return

    val hud = if (hudBadge.isNullOrBlank() && hudText.isNullOrBlank()) {
        "null"
    } else {
        JSONObject().put("badge", hudBadge ?: "").put("text", hudText ?: "").toString()
    }
    val bridge = remember { MapBridge() }

    Box(Modifier.fillMaxWidth().height(height.dp).clip(RoundedCornerShape(14.dp))) {
        AndroidView(
            modifier = Modifier.fillMaxWidth().height(height.dp),
            factory = { context ->
                PassiveMapView(context).apply {
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    settings.javaScriptEnabled = true
                    // localStorage is where MapLibre keeps its style and tile state; the app's
                    // hardware acceleration is declared in the manifest, not forced per view.
                    settings.domStorageEnabled = true
                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                    settings.loadsImagesAutomatically = true
                    webViewClient = WebViewClient()
                    webChromeClient = object : WebChromeClient() {
                        override fun onConsoleMessage(msg: ConsoleMessage): Boolean {
                            Log.d("BloodRideMap", "${msg.messageLevel()}: ${msg.message()} (${msg.lineNumber()})")
                            return true
                        }
                    }
                    setBackgroundColor(android.graphics.Color.parseColor("#f2f4f7"))
                    tag = "br-map"
                    loadDataWithBaseURL(
                        "https://bloodridebd.com",
                        mapHtml(points.joinToString(",", "[", "]"), 14, road, hud),
                        "text/html", "utf-8", null
                    )
                }
            },
            update = { web ->
                if (bridge.hudBadge != hudBadge || bridge.hudText != hudText) {
                    bridge.hudBadge = hudBadge
                    bridge.hudText = hudText
                    val badgeArg = if (hudBadge.isNullOrBlank()) "null" else JSONObject.quote(hudBadge)
                    val textArg = if (hudText.isNullOrBlank()) "null" else JSONObject.quote(hudText)
                    web.evaluateJavascript("window.setHud && window.setHud($badgeArg, $textArg)", null)
                }
                if (riderLat != null && riderLng != null &&
                    (bridge.riderLat != riderLat || bridge.riderLng != riderLng)
                ) {
                    bridge.riderLat = riderLat
                    bridge.riderLng = riderLng
                    web.evaluateJavascript("window.moveRider && window.moveRider($riderLat,$riderLng)", null)
                }
            }
        )
    }
}

/**
 * The same composable under the name the rider cockpit reads better in. One implementation, so a
 * screen cannot end up on an older map.
 */
@Composable
fun LiveMap(
    hospitalLat: Double?, hospitalLng: Double?,
    riderLat: Double?, riderLng: Double?,
    donorLat: Double? = null, donorLng: Double? = null,
    riderLabel: String = "Rider",
    height: Int = 240,
    route: List<Pair<Double, Double>> = emptyList(),
    hudBadge: String? = null,
    hudText: String? = null
) = MapView(
    hospitalLat = hospitalLat, hospitalLng = hospitalLng,
    riderLat = riderLat, riderLng = riderLng,
    donorLat = donorLat, donorLng = donorLng,
    riderLabel = riderLabel, height = height, route = route,
    hudBadge = hudBadge, hudText = hudText
)
