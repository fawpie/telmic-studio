plugins {
    id("com.android.application")
}

android {
    namespace = "com.telmic.studio"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.telmic.studio"
        minSdk = 26
        targetSdk = 35
        versionCode = 10
        versionName = "1.2.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // Zero heavy external UI libraries — pure fast Android framework + Kotlin stdlib
}
