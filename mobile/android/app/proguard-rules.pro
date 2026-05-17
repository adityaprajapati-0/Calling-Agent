-keep class com.facebook.react.** { *; }
-keep class com.spamifyai.** { *; }

-keep class org.vosk.** { *; }
-dontwarn org.vosk.**

-keep class org.tensorflow.lite.** { *; }
-dontwarn org.tensorflow.lite.**

-keep class com.android.billingclient.** { *; }

-keep class net.sqlcipher.** { *; }
-dontwarn net.sqlcipher.**

-keepclassmembers class * {
    @com.facebook.react.bridge.ReactMethod *;
}
