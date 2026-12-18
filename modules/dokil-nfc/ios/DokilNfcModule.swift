import ExpoModulesCore
import UIKit

/// The iPhone side of the touch module. Same functions and events as Android, so the screens do not change.
/// It works only between two iPhones that have ultra wideband (iPhone 11 or later).
public class DokilNfcModule: Module {
  private let touch = NearTouch()

  public func definition() -> ModuleDefinition {
    Name("DokilNfc")
    Events("onTouched", "onTouchRead", "onTouchError")

    OnCreate {
      self.touch.onTouched = { [weak self] id in self?.sendEvent("onTouched", ["sessionId": id.hex]) }
      self.touch.onRead = { [weak self] id, challenge, mac in
        self?.sendEvent("onTouchRead", ["sessionId": id.hex, "challenge": challenge.hex, "mac": mac.hex])
      }
      self.touch.onError = { [weak self] code in self?.sendEvent("onTouchError", ["code": code]) }
    }

    /// Never "off": an iPhone has no switch for this. A refused permission shows up as touches that never happen.
    Function("status") { NearTouch.supported ? "ready" : "unsupported" }

    AsyncFunction("arm") { (sessionHex: String, keyHex: String) in
      guard let id = Data(hex: sessionHex), id.count == TouchProtocol.sessionLength,
            let key = Data(hex: keyHex), key.count == 32 else {
        throw Exception(name: "BadSession", description: "The touch session is malformed")
      }
      self.touch.arm(id: id, key: key)
    }

    AsyncFunction("startReading") { self.touch.startReading() }
    AsyncFunction("stop") { self.touch.stop() }

    Function("openNfcSettings") {
      DispatchQueue.main.async {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
      }
    }

    OnAppEntersBackground { self.touch.pause() }
    OnAppEntersForeground { self.touch.resume() }
    OnDestroy { self.touch.stop() }
  }
}
