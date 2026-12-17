// Firebase messaging is optional: the plugin classpath is only added when the owner has dropped
// app/google-services.json into the project, so an ordinary build has no Google dependency at all.
buildscript {
    repositories {
        google()
        mavenCentral()
    }
    if (file("app/google-services.json").exists()) {
        dependencies {
            classpath("com.google.gms:google-services:4.4.3")
        }
    }
}

plugins {
    id("com.android.application") version "8.13.0" apply false
    id("org.jetbrains.kotlin.android") version "2.1.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.0" apply false
}
