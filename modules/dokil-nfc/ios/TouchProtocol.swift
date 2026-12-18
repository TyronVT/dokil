import CryptoKit
import Foundation

/// The same exchange as Android's TouchProtocol.kt, carried over MultipeerConnectivity instead of NFC APDUs.
/// The server checks the MAC with the same key, so it cannot tell the two apart.
enum TouchProtocol {
  static let version: UInt8 = 0x01
  static let sessionLength = 16
  static let challengeLength = 32
  static let macLength = 32
  private static let context = Data("dokil-touch-v1".utf8)

  /// First byte of every message between the phones.
  enum Kind: UInt8 {
    case token = 1      // this phone's Nearby Interaction token
    case challenge = 2  // reader to receiver: 32 random bytes
    case answer = 3     // receiver to reader: version, session id, MAC
  }

  static func mac(key: Data, sessionId: Data, challenge: Data) -> Data {
    var hmac = HMAC<SHA256>(key: SymmetricKey(data: key))
    hmac.update(data: context)
    hmac.update(data: sessionId)
    hmac.update(data: challenge)
    return Data(hmac.finalize())
  }

  /// The body of an answer: version, session id, MAC.
  static func answer(key: Data, sessionId: Data, challenge: Data) -> Data {
    var out = Data([version])
    out.append(sessionId)
    out.append(mac(key: key, sessionId: sessionId, challenge: challenge))
    return out
  }

  /// Splits an answer into session id and MAC, or nil if it is not one.
  static func parseAnswer(_ body: Data) -> (sessionId: Data, mac: Data)? {
    guard body.count == 1 + sessionLength + macLength, body.first == version else { return nil }
    let start = body.startIndex + 1
    return (body[start..<start + sessionLength], body[(start + sessionLength)...])
  }

  static func random(_ count: Int) -> Data {
    var bytes = [UInt8](repeating: 0, count: count)
    precondition(SecRandomCopyBytes(kSecRandomDefault, count, &bytes) == errSecSuccess)
    return Data(bytes)
  }
}

extension Data {
  init?(hex: String) {
    guard hex.count % 2 == 0 else { return nil }
    var out = Data(capacity: hex.count / 2)
    var index = hex.startIndex
    while index < hex.endIndex {
      let next = hex.index(index, offsetBy: 2)
      guard let byte = UInt8(hex[index..<next], radix: 16) else { return nil }
      out.append(byte)
      index = next
    }
    self = out
  }

  var hex: String { map { String(format: "%02x", $0) }.joined() }
}
