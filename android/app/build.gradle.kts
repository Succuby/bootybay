plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.bootybay.vpn"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.bootybay.vpn"
        minSdk = 24
        targetSdk = 36
        versionCode = 3
        versionName = "0.2.1"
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
    // aidl: the OpenVPN for Android remote-control API (src/main/aidl)
    buildFeatures { aidl = true }
}

// The UI is the desktop's web UI (desktop/dist, built with `npm run build`),
// copied into the APK's assets so both platforms share one interface.
val copyWebUi by tasks.registering(Copy::class) {
    from(rootProject.file("../desktop/dist"))
    into(layout.projectDirectory.dir("src/main/assets/web"))
}
tasks.named("preBuild") { dependsOn(copyWebUi) }

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.webkit)
    implementation(libs.material)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.androidx.lifecycle.runtime.ktx)
}
