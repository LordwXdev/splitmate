plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.ndhusurvivors.splitmate"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.ndhusurvivors.splitmate"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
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

    kotlinOptions {
        jvmTarget = "17"
    }
}

// No extra libraries: the app uses only the Android SDK
// (HttpURLConnection for HTTP and org.json for JSON).
dependencies {
}
