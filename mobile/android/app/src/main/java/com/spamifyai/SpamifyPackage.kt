package com.spamifyai

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class SpamifyPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(
            CallScreeningModule(context),
            AudioCaptureModule(context),
            TTSModule(context),
            VoskSTTModule(context),
            IntentClassifierModule(context),
            BillingModule(context),
            SimInfoModule(context),
            PermissionsModule(context),
            LocalDatabaseModule(context),
            VoiceSettingsModule(context),
            VoskModelModule(context),
            SmsModule(context),
            AndroidSTTModule(context),
        )

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}
