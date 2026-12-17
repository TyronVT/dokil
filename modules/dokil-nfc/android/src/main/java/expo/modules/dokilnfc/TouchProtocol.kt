package expo.modules.dokilnfc

import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Pure Kotlin, no Android imports, so it can be unit-tested on the JVM. */
object TouchProtocol {
  const val VERSION: Byte = 0x01
  val AID: ByteArray = hex("F0446F6B696C01") // F0 + "Dokil" + 01
  const val SESSION_LEN = 16
  const val CHALLENGE_LEN = 32
  const val MAC_LEN = 32
  private val CONTEXT = "dokil-touch-v1".toByteArray(Charsets.US_ASCII)

  val OK = hex("9000")
  val WRONG_LENGTH = hex("6700")
  val UNKNOWN = hex("6D00")
  val NOT_FOUND = hex("6A82")      // the receive screen is not open

  fun selectApdu(): ByteArray =
    hex("00A40400") + byteArrayOf(AID.size.toByte()) + AID + byteArrayOf(0)

  fun challengeApdu(challenge: ByteArray): ByteArray {
    require(challenge.size == CHALLENGE_LEN)
    return hex("80100000") + byteArrayOf(CHALLENGE_LEN.toByte()) + challenge + byteArrayOf(0)
  }

  fun isSelect(apdu: ByteArray): Boolean =
    apdu.size >= 5 + AID.size &&
      apdu[0] == 0x00.toByte() && apdu[1] == 0xA4.toByte() && apdu[2] == 0x04.toByte() &&
      apdu[4].toInt() == AID.size &&
      apdu.copyOfRange(5, 5 + AID.size).contentEquals(AID)

  fun isChallenge(apdu: ByteArray): Boolean =
    apdu.size >= 2 && apdu[0] == 0x80.toByte() && apdu[1] == 0x10.toByte()

  fun mac(key: ByteArray, sessionId: ByteArray, challenge: ByteArray): ByteArray =
    Mac.getInstance("HmacSHA256").run {
      init(SecretKeySpec(key, "HmacSHA256"))
      update(CONTEXT); update(sessionId); update(challenge)
      doFinal()
    }

  /** Splits a response into its data and checks the 9000 status. Returns null on any other status. */
  fun payload(response: ByteArray): ByteArray? {
    if (response.size < 2) return null
    val status = response.copyOfRange(response.size - 2, response.size)
    return if (MessageDigest.isEqual(status, OK)) response.copyOfRange(0, response.size - 2) else null
  }

  fun hex(s: String): ByteArray = s.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
  fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
}

/**
 * The receiving phone's armed session. It answers every challenge, so a broken touch can be repeated.
 * Single use is enforced by the server.
 */
class ArmedSession(val id: ByteArray, private val key: ByteArray) {
  init { require(id.size == TouchProtocol.SESSION_LEN && key.size == 32) }

  fun respond(apdu: ByteArray): ByteArray = when {
    TouchProtocol.isSelect(apdu) -> byteArrayOf(TouchProtocol.VERSION) + id + TouchProtocol.OK
    !TouchProtocol.isChallenge(apdu) -> TouchProtocol.UNKNOWN
    apdu.size < 5 + TouchProtocol.CHALLENGE_LEN || apdu[4].toInt() != TouchProtocol.CHALLENGE_LEN ->
      TouchProtocol.WRONG_LENGTH
    else -> {
      val challenge = apdu.copyOfRange(5, 5 + TouchProtocol.CHALLENGE_LEN)
      TouchProtocol.mac(key, id, challenge) + TouchProtocol.OK
    }
  }
}

class TouchResult(val sessionId: ByteArray, val challenge: ByteArray, val mac: ByteArray)

/** The sending phone's half. `transceive` is IsoDep::transceive on a device. */
fun readTouch(challenge: ByteArray, transceive: (ByteArray) -> ByteArray): TouchResult? {
  val hello = TouchProtocol.payload(transceive(TouchProtocol.selectApdu())) ?: return null
  if (hello.size != 1 + TouchProtocol.SESSION_LEN || hello[0] != TouchProtocol.VERSION) return null
  val sessionId = hello.copyOfRange(1, hello.size)
  val mac = TouchProtocol.payload(transceive(TouchProtocol.challengeApdu(challenge))) ?: return null
  if (mac.size != TouchProtocol.MAC_LEN) return null
  return TouchResult(sessionId, challenge, mac)
}
