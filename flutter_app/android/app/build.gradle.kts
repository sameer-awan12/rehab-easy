import java.io.File
import java.util.Properties
import javax.imageio.ImageIO
import java.awt.RenderingHints
import java.awt.image.BufferedImage

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Release signing: key.properties (local, never committed) ya CI
// environment variables se. Dono na hon to debug fallback taake
// local run na rukay, lekin asal release hamesha release key se ho.
val keystoreProperties = Properties()
val keystorePropertiesFile = rootProject.file("key.properties")
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(keystorePropertiesFile.inputStream())
}
fun signingValue(name: String, env: String): String? =
    keystoreProperties.getProperty(name) ?: System.getenv(env)

val releaseStoreFile = signingValue("storeFile", "ANDROID_KEYSTORE_PATH")
val releaseStorePassword = signingValue("storePassword", "ANDROID_KEYSTORE_PASSWORD")
val releaseKeyAlias = signingValue("keyAlias", "ANDROID_KEY_ALIAS")
val releaseKeyPassword = signingValue("keyPassword", "ANDROID_KEY_PASSWORD")
val hasReleaseSigning = listOf(
    releaseStoreFile, releaseStorePassword, releaseKeyAlias, releaseKeyPassword
).all { !it.isNullOrBlank() }

android {
    namespace = "com.rehabeasy.rehab_easy"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.rehabeasy.rehab_easy"
        minSdk = maxOf(flutter.minSdkVersion, 24)
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(releaseStoreFile!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (hasReleaseSigning) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")
}

// R logo launcher icon har build par asal logo asset se banta hai,
// taake Flutter default icon kabhi APK mein na jaye.
val generateLauncherIcons by tasks.registering {
    val logoFile = File(projectDir, "../../assets/logo_r.png")
    inputs.file(logoFile)
    doLast {
        if (!logoFile.exists()) return@doLast
        val source = ImageIO.read(logoFile) ?: return@doLast
        val densities = mapOf(
            "mipmap-mdpi" to 48,
            "mipmap-hdpi" to 72,
            "mipmap-xhdpi" to 96,
            "mipmap-xxhdpi" to 144,
            "mipmap-xxxhdpi" to 192
        )
        densities.forEach { (folder, size) ->
            val dir = File(projectDir, "src/main/res/$folder")
            dir.mkdirs()
            // Legacy icon: poora R logo.
            val legacy = BufferedImage(size, size, BufferedImage.TYPE_INT_RGB)
            legacy.createGraphics().apply {
                setRenderingHint(
                    RenderingHints.KEY_INTERPOLATION,
                    RenderingHints.VALUE_INTERPOLATION_BILINEAR
                )
                drawImage(source, 0, 0, size, size, null)
                dispose()
            }
            ImageIO.write(legacy, "png", File(dir, "ic_launcher.png"))
            // Adaptive foreground: R safe zone ke andar, black background.
            val fgSize = size * 2
            val foreground = BufferedImage(fgSize, fgSize, BufferedImage.TYPE_INT_RGB)
            foreground.createGraphics().apply {
                color = java.awt.Color.BLACK
                fillRect(0, 0, fgSize, fgSize)
                setRenderingHint(
                    RenderingHints.KEY_INTERPOLATION,
                    RenderingHints.VALUE_INTERPOLATION_BILINEAR
                )
                val inset = (fgSize * 0.14).toInt()
                drawImage(
                    source, inset, inset,
                    fgSize - inset * 2, fgSize - inset * 2, null
                )
                dispose()
            }
            ImageIO.write(foreground, "png", File(dir, "ic_launcher_foreground.png"))
        }
    }
}

tasks.named("preBuild") {
    dependsOn(generateLauncherIcons)
}

// Resource linking se pehle icon files maujood hon, warna adaptive
// icon ka foreground resource nahi milta.
tasks.configureEach {
    if (name.contains("Merge") && name.contains("Resources") ||
        name.contains("Process") && name.contains("Resources") ||
        name.contains("Package") && name.contains("Resources")
    ) {
        dependsOn(generateLauncherIcons)
    }
}
