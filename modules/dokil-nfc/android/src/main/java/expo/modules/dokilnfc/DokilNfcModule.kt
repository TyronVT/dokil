package expo.modules.dokilnfc

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.nfc.cardemulation.CardEmulation
import android.nfc.tech.IsoDep
import android.os.Build
import android.provider.Settings
import expo.modules.dokilnfc.TouchProtocol.toHex
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.SecureRandom

class DokilNfcModule : Module() {
  private enum class Mode { IDLE, RECEIVING, READING }
  private var mode = Mode.IDLE
  private val random = SecureRandom()

  private fun adapter(activity: Activity): NfcAdapter? = NfcAdapter.getDefaultAdapter(activity)

  override fun definition() = ModuleDefinition {
    Name("DokilNfc")
    Events("onTouched", "onTouchRead", "onTouchError")

    /** "ready" | "off" | "unsupported" */
    Function("status") {
      val context = appContext.reactContext
      val nfc = context?.let { NfcAdapter.getDefaultAdapter(it) }
      when {
        context == null || nfc == null -> "unsupported"
        !context.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION) -> "unsupported"
        !nfc.isEnabled -> "off"
        else -> "ready"
      }
    }

    AsyncFunction("arm") { sessionHex: String, keyHex: String ->
      val activity = appContext.throwingActivity
      DokilHceService.armed = ArmedSession(TouchProtocol.hex(sessionHex), TouchProtocol.hex(keyHex))
      DokilHceService.onTouched = { id -> sendEvent("onTouched", mapOf("sessionId" to id.toHex())) }
      // A new session does not restart the radio, so a touch at that moment is not cut off.
      val started = mode == Mode.RECEIVING
      mode = Mode.RECEIVING
      if (!started) startReceiving(activity)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("startReading") {
      mode = Mode.READING
      startReading(appContext.throwingActivity)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("stop") {
      appContext.currentActivity?.let { stopAll(it) }
      mode = Mode.IDLE
      DokilHceService.armed = null
      DokilHceService.onTouched = null
    }.runOnQueue(Queues.MAIN)

    Function("openNfcSettings") {
      appContext.currentActivity?.startActivity(Intent(Settings.ACTION_NFC_SETTINGS))
    }

    OnActivityEntersForeground {
      DokilHceService.foreground = true
      appContext.currentActivity?.let {
        when (mode) {
          Mode.RECEIVING -> startReceiving(it)
          Mode.READING -> startReading(it)
          Mode.IDLE -> Unit
        }
      }
    }
    OnActivityEntersBackground {
      DokilHceService.foreground = false
      appContext.currentActivity?.let { stopAll(it) }
    }
    OnDestroy { DokilHceService.armed = null; DokilHceService.onTouched = null }
  }

  private fun startReceiving(activity: Activity) {
    val nfc = adapter(activity) ?: return
    nfc.disableReaderMode(activity)
    // Throws on a phone that has NFC but cannot act as a card.
    val cards = runCatching { CardEmulation.getInstance(nfc) }.getOrNull() ?: return
    cards.setPreferredService(activity, ComponentName(activity, DokilHceService::class.java))
    // Android 15+: listen only, so two phones in contact do not both try to be the reader.
    if (Build.VERSION.SDK_INT >= 35) {
      runCatching {
        nfc.setDiscoveryTechnology(
          activity, NfcAdapter.FLAG_READER_DISABLE, NfcAdapter.FLAG_LISTEN_NFC_PASSIVE_A
        )
      }
    }
  }

  private fun startReading(activity: Activity) {
    val nfc = adapter(activity) ?: return
    val flags = NfcAdapter.FLAG_READER_NFC_A or
      NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK or
      NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
    nfc.enableReaderMode(activity, { tag ->
      val isoDep = IsoDep.get(tag) ?: return@enableReaderMode
      try {
        isoDep.connect()
        isoDep.timeout = 1500
        val challenge = ByteArray(TouchProtocol.CHALLENGE_LEN).also(random::nextBytes)
        val touch = readTouch(challenge, isoDep::transceive)
        if (touch == null) sendEvent("onTouchError", mapOf("code" to "NOT_READY"))
        else sendEvent(
          "onTouchRead",
          mapOf(
            "sessionId" to touch.sessionId.toHex(),
            "challenge" to touch.challenge.toHex(),
            "mac" to touch.mac.toHex()
          )
        )
      } catch (e: Exception) {
        sendEvent("onTouchError", mapOf("code" to "LOST"))
      } finally {
        runCatching { isoDep.close() }
      }
    }, flags, null)
  }

  private fun stopAll(activity: Activity) {
    val nfc = adapter(activity) ?: return
    nfc.disableReaderMode(activity)
    runCatching { CardEmulation.getInstance(nfc).unsetPreferredService(activity) }
    if (Build.VERSION.SDK_INT >= 35) runCatching { nfc.resetDiscoveryTechnology(activity) }
  }
}
