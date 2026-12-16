plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.bootybay.vpn"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.bootybay.vpn"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        // BootyBay ships arm64 only (PRD §7).
        ndk { abiFilters += "arm64-v8a" }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { viewBinding = true }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.material)
    implementation(libs.kotlinx.coroutines.android)

    // TODO (Q-ANDROID-BASE resolved → ics-openvpn): add the OpenVPN engine.
    // ics-openvpn has no official Maven artifact; integrate it as a Gradle
    // module (git submodule of schwabe/ics-openvpn → include its `:main`) or a
    // locally built AAR. BootyBayVpnService will delegate the tunnel to it.
    // implementation(project(":openvpn"))
}
