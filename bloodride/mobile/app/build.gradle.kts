plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "bd.bloodride.app"
    compileSdk = 36

    defaultConfig {
        // Where the API lives. The emulator reaches the laptop's loopback at 10.0.2.2; a real phone
        // gets either a reverse adb tunnel (127.0.0.1) or the laptop's address on the wifi.
        //   ./gradlew :app:assembleRiderDebug -PapiBase=http://192.168.0.113:8000
        val apiBase = (project.findProperty("apiBase") as String?) ?: "http://10.0.2.2:8000"
        buildConfigField("String", "API_BASE", "\"$apiBase\"")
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
        }
        create("rider") {
            dimension = "role"
            applicationIdSuffix = ".rider"
            resValue("string", "app_name", "BloodRide Rider")
            buildConfigField("String", "ROLE", "\"rider\"")
        }
    }

    // A release build, signed with the debug key so it can be installed: Compose in a debug build
    // is visibly slower, and "the app is slow" was a fair complaint.
    buildTypes {
        release {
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
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
