import Foundation
import MultipeerConnectivity
import NearbyInteraction
import UIKit

/// Touch between two iPhones. An iPhone cannot act as an NFC card for another app, so instead the receiver advertises
/// nearby, the reader finds it, both measure the distance with Nearby Interaction (ultra wideband), and the challenge
/// goes out only when the phones are held together. The receiver checks the distance too before it answers.
final class NearTouch: NSObject {
  /// Closer than this counts as held together. Ultra wideband is good to a few centimetres.
  static let touchMetres: Float = 0.2
  /// The receiver's own reading may lag the reader's by a little.
  static let answerMetres: Float = 0.35
  private static let service = "dokil-touch"

  enum Mode { case idle, receiving, reading }

  var onTouched: ((Data) -> Void)?
  var onRead: ((_ sessionId: Data, _ challenge: Data, _ mac: Data) -> Void)?
  var onError: ((String) -> Void)?

  private let queue = DispatchQueue(label: "dokil.touch")
  // A random name, because nearby phones can see it.
  private let me = MCPeerID(displayName: "Dokil-\(TouchProtocol.random(3).hex)")
  private var mode = Mode.idle
  private var armed: (id: Data, key: Data)?
  private var session: MCSession?
  private var advertiser: MCNearbyServiceAdvertiser?
  private var browser: MCNearbyServiceBrowser?
  private var peers: [MCPeerID: Peer] = [:]

  private final class Peer {
    let ni = NISession()
    var distance: Float?
    var challenge: Data?
    var sentAt = Date.distantPast
    var done = false
  }

  static var supported: Bool {
    if #available(iOS 16.0, *) { return NISession.deviceCapabilities.supportsPreciseDistanceMeasurement }
    return NISession.isSupported
  }

  // MARK: - Called from the module

  func arm(id: Data, key: Data) {
    queue.async {
      self.armed = (id, key)
      // A new session does not restart the radios, so a touch at that moment is not cut off.
      guard self.mode != .receiving else { return }
      self.mode = .receiving
      self.start()
    }
  }

  func startReading() {
    queue.async {
      self.mode = .reading
      self.start()
    }
  }

  func stop() {
    queue.async {
      self.mode = .idle
      self.armed = nil
      self.shutDown()
    }
  }

  func pause() { queue.async { self.shutDown() } }
  func resume() { queue.async { if self.mode != .idle { self.start() } } }

  // MARK: - Radios

  private func start() {
    shutDown()
    let session = MCSession(peer: me, securityIdentity: nil, encryptionPreference: .required)
    session.delegate = self
    self.session = session
    if mode == .receiving {
      let advertiser = MCNearbyServiceAdvertiser(peer: me, discoveryInfo: nil, serviceType: Self.service)
      advertiser.delegate = self
      advertiser.startAdvertisingPeer()
      self.advertiser = advertiser
    } else {
      let browser = MCNearbyServiceBrowser(peer: me, serviceType: Self.service)
      browser.delegate = self
      browser.startBrowsingForPeers()
      self.browser = browser
    }
  }

  private func shutDown() {
    advertiser?.stopAdvertisingPeer()
    browser?.stopBrowsingForPeers()
    session?.disconnect()
    peers.values.forEach { $0.ni.invalidate() }
    advertiser = nil
    browser = nil
    session = nil
    peers = [:]
  }

  private func send(_ kind: TouchProtocol.Kind, _ body: Data, to peer: MCPeerID) {
    var message = Data([kind.rawValue])
    message.append(body)
    try? session?.send(message, toPeers: [peer], with: .reliable)
  }

  // MARK: - The exchange

  private func connected(_ id: MCPeerID) {
    let peer = Peer()
    peer.ni.delegate = self
    peer.ni.delegateQueue = queue
    peers[id] = peer
    guard let token = peer.ni.discoveryToken,
          let data = try? NSKeyedArchiver.archivedData(withRootObject: token, requiringSecureCoding: true) else { return }
    send(.token, data, to: id)
  }

  private func received(_ message: Data, from id: MCPeerID) {
    guard let peer = peers[id], let first = message.first, let kind = TouchProtocol.Kind(rawValue: first) else { return }
    let body = message.dropFirst()
    switch kind {
    case .token:
      guard let token = try? NSKeyedUnarchiver.unarchivedObject(ofClass: NIDiscoveryToken.self, from: body) else { return }
      peer.ni.run(NINearbyPeerConfiguration(peerToken: token))
    case .challenge:
      // Answer only while held together, as an NFC card answers only in the field.
      guard mode == .receiving, let armed, body.count == TouchProtocol.challengeLength,
            let distance = peer.distance, distance <= Self.answerMetres else { return }
      send(.answer, TouchProtocol.answer(key: armed.key, sessionId: armed.id, challenge: Data(body)), to: id)
      onTouched?(armed.id)
    case .answer:
      guard mode == .reading, let challenge = peer.challenge else { return }
      guard let (sessionId, mac) = TouchProtocol.parseAnswer(Data(body)) else {
        onError?("NOT_READY")
        return
      }
      peer.done = true
      onRead?(sessionId, challenge, mac)
    }
  }

  private func measured(_ id: MCPeerID, _ peer: Peer, _ distance: Float?) {
    peer.distance = distance
    // While held together, ask again every second until the receiver answers: its own reading may still be catching up.
    guard mode == .reading, !peer.done, let distance, distance <= Self.touchMetres,
          Date().timeIntervalSince(peer.sentAt) > 1 else { return }
    let challenge = TouchProtocol.random(TouchProtocol.challengeLength)
    peer.challenge = challenge
    peer.sentAt = Date()
    send(.challenge, challenge, to: id)
  }
}

extension NearTouch: MCSessionDelegate {
  func session(_ session: MCSession, peer id: MCPeerID, didChange state: MCSessionState) {
    queue.async {
      guard session === self.session else { return }
      switch state {
      case .connected: self.connected(id)
      case .notConnected:
        // Lost after the challenge went out: the phones moved apart too soon.
        if let peer = self.peers.removeValue(forKey: id) {
          peer.ni.invalidate()
          if self.mode == .reading, peer.challenge != nil { self.onError?("LOST") }
        }
      default: break
      }
    }
  }

  func session(_ session: MCSession, didReceive data: Data, fromPeer id: MCPeerID) {
    queue.async { if session === self.session { self.received(data, from: id) } }
  }

  func session(_ session: MCSession, didReceive stream: InputStream, withName streamName: String, fromPeer peerID: MCPeerID) {}
  func session(_ session: MCSession, didStartReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, with progress: Progress) {}
  func session(_ session: MCSession, didFinishReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, at localURL: URL?, withError error: Error?) {}
}

extension NearTouch: MCNearbyServiceAdvertiserDelegate, MCNearbyServiceBrowserDelegate {
  func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didReceiveInvitationFromPeer peerID: MCPeerID, withContext context: Data?, invitationHandler: @escaping (Bool, MCSession?) -> Void) {
    queue.async { invitationHandler(self.mode == .receiving, self.session) }
  }

  func browser(_ browser: MCNearbyServiceBrowser, foundPeer peerID: MCPeerID, withDiscoveryInfo info: [String: String]?) {
    queue.async {
      guard let session = self.session, browser === self.browser else { return }
      browser.invitePeer(peerID, to: session, withContext: nil, timeout: 10)
    }
  }

  func browser(_ browser: MCNearbyServiceBrowser, lostPeer peerID: MCPeerID) {}
}

extension NearTouch: NISessionDelegate {
  func session(_ session: NISession, didUpdate nearbyObjects: [NINearbyObject]) {
    guard let (id, peer) = peers.first(where: { $0.value.ni === session }) else { return }
    measured(id, peer, nearbyObjects.first?.distance)
  }

  func session(_ session: NISession, didRemove nearbyObjects: [NINearbyObject], reason: NINearbyObject.RemovalReason) {
    guard let (_, peer) = peers.first(where: { $0.value.ni === session }) else { return }
    peer.distance = nil
  }

  func session(_ session: NISession, didInvalidateWith error: Error) {
    guard let (_, peer) = peers.first(where: { $0.value.ni === session }) else { return }
    peer.distance = nil
  }
}
