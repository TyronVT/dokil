package expo.modules.dokilnfc

import android.nfc.cardemulation.HostApduService
import android.os.Bundle

class DokilHceService : HostApduService() {
  override fun processCommandApdu(apdu: ByteArray?, extras: Bundle?): ByteArray {
    val session = armed?.takeIf { foreground } ?: return TouchProtocol.NOT_FOUND
    if (apdu == null) return TouchProtocol.UNKNOWN
    val response = session.respond(apdu)
    if (response.size == TouchProtocol.MAC_LEN + TouchProtocol.OK.size) onTouched?.invoke(session.id)
    return response
  }

  override fun onDeactivated(reason: Int) = Unit

  companion object {
    /** Set only while the Receive or Hand over screen is open. Null means the phone answers nothing. */
    @Volatile var armed: ArmedSession? = null
    /** Android keeps sending touches here while another app is open, so the phone has to stop answering by itself. */
    @Volatile var foreground = true
    @Volatile var onTouched: ((ByteArray) -> Unit)? = null
  }
}
