plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "bd.bloodride.app"
    compileSdk = 36

    defaultConfig {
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
    debugImplementation("androidx.compose.ui:ui-tooling")
}
