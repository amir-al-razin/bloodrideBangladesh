package bd.bloodride.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// Unified BloodRide design tokens (matching web globals.css: #be123c, #9f1239, #09090b, #15803d, #b45309).
val Red = Color(0xFFBE123C)
val RedDeep = Color(0xFF9F1239)
val Ink = Color(0xFF09090B)
val Grey = Color(0xFF71717A)
val Soft = Color(0xFFF4F4F5)
val Line = Color(0xFFE4E4E7)
val Green = Color(0xFF15803D)
val GreenSoft = Color(0xFFDCFCE7)
val AmberSoft = Color(0xFFFEF3C7)
val Amber = Color(0xFFB45309)

data class NavTab(val label: String, val icon: ImageVector, val badge: Int = 0)

/** Standard app chrome: crisp Material 3 TopAppBar + status chip + Bottom NavigationBar. */
@OptIn(ExperimentalMaterial3Api::class)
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
    content: @Composable ColumnScope.() -> Unit
) {
    Scaffold(
        containerColor = Soft,
        topBar = {
            Column(Modifier.background(Color.White)) {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = Color.White,
                        titleContentColor = Ink
                    ),
                    title = {
                        Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text(title, color = Red, fontSize = 20.sp, fontWeight = FontWeight.Black, maxLines = 1)
                            if (!subtitle.isNullOrBlank()) {
                                Text(
                                    subtitle,
                                    color = Grey,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    },
                    actions = {
                        if (!statusText.isNullOrBlank()) {
                            Pill(
                                statusText,
                                if (statusPositive) GreenSoft else Soft,
                                if (statusPositive) Green else Grey
                            )
                        }
                        if (onRefresh != null) {
                            IconButton(onClick = onRefresh) {
                                Icon(Icons.Rounded.Refresh, contentDescription = "Refresh", tint = Ink)
                            }
                        }
                    }
                )
                HorizontalDivider(color = Line, thickness = 1.dp)
            }
        },
        bottomBar = {
            Column(Modifier.background(Color.White)) {
                HorizontalDivider(color = Line, thickness = 1.dp)
                NavigationBar(containerColor = Color.White, tonalElevation = 0.dp) {
                    tabs.forEachIndexed { idx, tab ->
                        NavigationBarItem(
                            selected = selectedTab == idx,
                            onClick = { onSelectTab(idx) },
                            icon = {
                                if (tab.badge > 0) {
                                    BadgedBox(badge = {
                                        Badge(containerColor = Red, contentColor = Color.White) {
                                            Text(tab.badge.toString())
                                        }
                                    }) {
                                        Icon(tab.icon, contentDescription = tab.label)
                                    }
                                } else {
                                    Icon(tab.icon, contentDescription = tab.label)
                                }
                            },
                            label = { Text(tab.label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = Red,
                                selectedTextColor = Red,
                                indicatorColor = Color(0xFFFFE4E6),
                                unselectedIconColor = Grey,
                                unselectedTextColor = Grey
                            )
                        )
                    }
                }
            }
        }
    ) { innerPadding ->
        Column(
            Modifier
                .fillMaxSize()
                .background(Soft)
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            content = content
        )
    }
}

/** Compact metric tile used in 3-column summary strips. */
@Composable
fun RowScope.StatTile(value: String, label: String) {
    Surface(
        color = Soft,
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.weight(1f)
    ) {
        Column(
            Modifier.padding(vertical = 10.dp, horizontal = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(value, fontWeight = FontWeight.Black, fontSize = 18.sp, color = Ink, maxLines = 1)
            Text(label, color = Grey, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A page: safe from the status bar and the gesture bar, scrolling, with room at the bottom. */
@Composable
fun Page(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .background(Soft)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp)
            .padding(top = 12.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        content = content
    )
}

/** A section title with an optional one-line explanation. Never a bare heading. */
@Composable
fun Section(title: String, explain: String? = null, trailing: (@Composable () -> Unit)? = null) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = Ink)
            if (explain != null) Text(explain, color = Grey, fontSize = 12.sp, lineHeight = 16.sp)
        }
        trailing?.invoke()
    }
}

@Composable
fun Card(
    colour: Color = Color.White,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(color = colour, shape = RoundedCornerShape(20.dp), tonalElevation = 1.dp, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
    }
}

@Composable
fun Pill(text: String, background: Color = Soft, foreground: Color = Ink) {
    Surface(color = background, shape = RoundedCornerShape(50)) {
        Text(
            text,
            color = foreground,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
        )
    }
}

/** The one thing to do on this screen. There is never more than one per screen. */
@Composable
fun Primary(text: String, enabled: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = enabled,
        colors = ButtonDefaults.buttonColors(containerColor = Red, contentColor = Color.White),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth().height(54.dp)
    ) { Text(text, fontSize = 16.sp, fontWeight = FontWeight.Bold) }
}

@Composable
fun Secondary(text: String, enabled: Boolean = true, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth().height(50.dp)
    ) { Text(text, fontSize = 14.sp) }
}

@Composable
fun ErrorLine(message: String?) {
    if (!message.isNullOrBlank()) {
        Surface(color = Color(0xFFFFE4E6), shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
            Text(message, color = RedDeep, fontSize = 13.sp, modifier = Modifier.padding(12.dp))
        }
    }
}

@Composable
fun Note(message: String?, tone: String = "ok") {
    if (message.isNullOrBlank()) return
    val bg = if (tone == "warn") AmberSoft else GreenSoft
    val fg = if (tone == "warn") Amber else Green
    Surface(color = bg, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
        Text(message, color = fg, fontSize = 13.sp, modifier = Modifier.padding(12.dp))
    }
}

/** "As of 12:34:05 · every 15s" - the answer to "is this live?". */
@Composable
fun Freshness(seenAt: String?, everySeconds: Int, onRefresh: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            if (seenAt == null) "Not loaded yet" else "Live · updated $seenAt · every ${everySeconds}s",
            color = Grey, fontSize = 11.sp, modifier = Modifier.weight(1f)
        )
        TextButton(onClick = onRefresh, contentPadding = PaddingValues(horizontal = 8.dp)) {
            Text("Refresh", color = Ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
fun Chevron() {
    Text("›", color = Grey, fontSize = 22.sp, fontWeight = FontWeight.Light)
}

/** A step in a journey, drawn as a dot and a line, so "where am I" needs no reading. */
@Composable
fun JourneyStep(title: String, text: String?, state: String, last: Boolean = false) {
    val dot = when (state) {
        "done" -> Green
        "now" -> Red
        else -> Line
    }
    Row(Modifier.fillMaxWidth()) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(22.dp)) {
            Box(Modifier.size(if (state == "now") 14.dp else 10.dp).background(dot, RoundedCornerShape(50)))
            if (!last) Box(Modifier.width(2.dp).height(34.dp).background(Line))
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f).padding(bottom = if (last) 0.dp else 6.dp)) {
            Text(title, fontWeight = if (state == "now") FontWeight.Bold else FontWeight.Medium,
                fontSize = 14.sp, color = if (state == "todo") Grey else Ink)
            if (text != null) Text(text, color = Grey, fontSize = 12.sp, lineHeight = 16.sp)
        }
    }
}

@Composable
fun BigCode(label: String, code: String?) {
    Surface(color = Soft, shape = RoundedCornerShape(16.dp), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(label, color = Grey, fontSize = 12.sp)
            Text(if (code.isNullOrBlank()) "----" else code, fontSize = 36.sp, fontWeight = FontWeight.Black,
                letterSpacing = 8.sp, color = Ink)
        }
    }
}

@Composable
fun Empty(title: String, explain: String) {
    Card {
        Text(title, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        Text(explain, color = Grey, fontSize = 13.sp, lineHeight = 18.sp)
    }
}

@Composable
fun Centered(loading: Boolean = false, text: String) {
    Column(
        Modifier.fillMaxSize().background(Color.White).windowInsetsPadding(WindowInsets.safeDrawing),
        verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("BloodRide", color = Red, fontSize = 26.sp, fontWeight = FontWeight.Black)
        Spacer(Modifier.height(10.dp))
        Text(text, color = Grey, fontSize = 13.sp, textAlign = TextAlign.Center)
    }
}
