import Capacitor
import GoogleSignIn

/// Opens Google's own sign-in and hands back an ID token for the HRMS server to check. The token is
/// made for the website's client id, so the server needs no change.
@objc(GoogleSignInPlugin)
class GoogleSignInPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "GoogleSignInPlugin"
    let jsName = "GoogleSignIn"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)
    ]

    @objc func signIn(_ call: CAPPluginCall) {
        let website = call.getString("clientId") ?? ""
        let iPhone = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String ?? ""
        // Without the value in Google.xcconfig only the ending is left.
        guard !website.isEmpty, !iPhone.isEmpty, !iPhone.hasPrefix(".") else {
            call.reject("Google sign-in is not set up. Fill in Google.xcconfig.")
            return
        }
        DispatchQueue.main.async {
            guard let screen = self.bridge?.viewController else {
                call.reject("The app is not ready.")
                return
            }
            let google = GIDSignIn.sharedInstance
            google.configuration = GIDConfiguration(clientID: iPhone, serverClientID: website)
            google.signIn(withPresenting: screen) { result, error in
                if let error = error as? GIDSignInError, error.code == .canceled {
                    call.resolve(["cancelled": true])
                } else if let token = result?.user.idToken?.tokenString {
                    call.resolve(["credential": token])
                } else {
                    call.reject(error?.localizedDescription ?? "Google returned something other than a sign-in.")
                }
                // The HRMS keeps its own session. Nothing of Google's stays on the phone.
                google.signOut()
            }
        }
    }
}
