import Capacitor
import UIKit
import WebKit

/// The web view with the live HRMS in it, and the parts of the phone the site can use.
class HrmsViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(GoogleSignInPlugin())
        bridge?.registerPluginInstance(OpenFilePlugin())
        bridge?.registerPluginInstance(TapPlugin())
        // A swipe from the edge goes back a page, as in other iPhone apps.
        webView?.allowsBackForwardNavigationGestures = true
        // The offline page has no page before it on an iPhone, so it needs the address to try again.
        if let address = bridge?.config.serverURL.absoluteString {
            runBeforeEachPage(script: "window.hrmsAddress = \"\(address)\";")
        }
        for name in ["google-sign-in", "google-script", "open-files", "phone-feel", "clear-clock"] {
            runBeforeEachPage(name)
        }
    }

    /// SwiftUI owns the window and never asks this view for its status bar style, so the clock and
    /// battery follow the window's light or dark setting instead.
    override func setStatusBarStyle(_ statusBarStyle: UIStatusBarStyle) {
        super.setStatusBarStyle(statusBarStyle)
        let look: UIUserInterfaceStyle
        switch statusBarStyle {
        case .lightContent: look = .dark
        case .darkContent: look = .light
        default: look = .unspecified
        }
        view.window?.overrideUserInterfaceStyle = look
    }

    private func runBeforeEachPage(_ name: String) {
        guard
            let file = Bundle.main.url(forResource: name, withExtension: "js", subdirectory: "public"),
            let text = try? String(contentsOf: file, encoding: .utf8)
        else {
            fatalError("\(name).js is not in the app. Run: npx cap sync ios")
        }
        runBeforeEachPage(script: text)
    }

    private func runBeforeEachPage(script text: String) {
        let script = WKUserScript(source: text, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        webView?.configuration.userContentController.addUserScript(script)
    }
}
