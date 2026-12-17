plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// Real closed-app push switches on the moment a Firebase config is present. Without it, the app
// builds cleanly and keeps polling in the foreground, which is the honest fallback.
val googleServicesFile = file("google-services.json")
if (googleServicesFile.exists()) {
    apply(plugin = "com.google.gms.google-services")
}

// Where the API lives. Debug builds default to the emulator's view of the laptop loopback; a
// release build must be https, because a fare, a donor's record and a session cookie do not belong
// on cleartext HTTP. Override either with -PAPI_BASE_URL=... or the older -PapiBase=...
val devApiBase = (project.findProperty("API_BASE_URL") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: (project.findProperty("apiBase") as String?)?.takeIf { it.isNotBlank() }
    ?: "http://10.0.2.2:8000"
val releaseOverride = (project.findProperty("API_BASE_URL") as String?)
    ?.takeIf { it.isNotBlank() }
    ?: (project.findProperty("apiBase") as String?)?.takeIf { it.isNotBlank() }
// A release build must be https. Only enforce it when a release task is actually requested, so a
// developer pointing a debug build at their laptop's wifi address is not blocked by the rule.
val asksForRelease = gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) }
if (asksForRelease && releaseOverride != null && !releaseOverride.startsWith("https://")) {
    throw GradleException(
        "A release build needs an https:// API base (got $releaseOverride). " +
            "Pass -PAPI_BASE_URL=https://... or build a debug variant."
    )
}
val releaseApiBase = releaseOverride?.takeIf { it.startsWith("https://") } ?: "https://api.bloodride.bd"

android {
    namespace = "bd.bloodride.app"
    compileSdk = 36

    defaultConfig {
        // A verification build only: lets a test harness sign in and open a screen with an intent,
        // because this phone blocks input injection. Never true in a normal build.
        buildConfigField("boolean", "VERIFY_HOOKS", ((project.findProperty("verify") as String?) ?: "false"))
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1-phase1"
    }

    // One codebase, two installs: a donor never sees the rider's console, and the rider's app has
    // its own name and icon on the home screen.
    flavorDimensions += "role"
    productFlavors {
        create("donor") {
            dimension = "role"
            applicationIdSuffix = ".donor"
            resValue("string", "app_name", "BloodRide")
            buildConfigField("String", "ROLE", "\"donor\"")
            buildConfigField("String", "APP_FLAVOR", "\"donor\"")
        }
        create("rider") {
            dimension = "role"
            applicationIdSuffix = ".rider"
            resValue("string", "app_name", "BloodRide Rider")
            buildConfigField("String", "ROLE", "\"rider\"")
            buildConfigField("String", "APP_FLAVOR", "\"rider\"")
        }
    }

    // A release build, signed with the debug key so it can be installed: Compose in a debug build
    // is visibly slower, and "the app is slow" was a fair complaint.
    buildTypes {
        debug {
            buildConfigField("String", "API_BASE", "\"$devApiBase\"")
        }
        release {
            buildConfigField("String", "API_BASE", "\"$releaseApiBase\"")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.01.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation("androidx.core:core-ktx:1.15.0")
    // firebase-messaging drags in play-services-base, which asks for fragment 1.1.0. That old
    // version predates the Activity Result API this app uses for the notification permission, so
    // the release lint gate is right to refuse it. Pinning a modern fragment fixes the real issue.
    implementation("androidx.fragment:fragment:1.8.5")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    // Optional FCM: present in every build, inert until google-services.json is added.
    implementation("com.google.firebase:firebase-messaging:24.1.0")
    testImplementation("junit:junit:4.13.2")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
