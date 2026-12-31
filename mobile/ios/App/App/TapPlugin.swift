import Capacitor
import UIKit

/// The light tap felt when a check-in or check-out is saved.
@objc(TapPlugin)
class TapPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "TapPlugin"
    let jsName = "Tap"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "tap", returnType: CAPPluginReturnPromise)
    ]

    @objc func tap(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            call.resolve()
        }
    }
}
