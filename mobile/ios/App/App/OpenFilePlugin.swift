import Capacitor
import QuickLook

/// Opens a payslip, document or report in the iPhone's own viewer, which can also save or send it.
/// The file is deleted when the viewer closes.
@objc(OpenFilePlugin)
class OpenFilePlugin: CAPPlugin, CAPBridgedPlugin, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
    let identifier = "OpenFilePlugin"
    let jsName = "OpenFile"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("opened", isDirectory: true)
    private var file: URL?

    override func load() {
        clear()
    }

    @objc func open(_ call: CAPPluginCall) {
        guard let data = Data(base64Encoded: call.getString("data") ?? "") else {
            call.reject("The file could not be read.")
            return
        }
        let name = safeName(call.getString("name") ?? "")
        DispatchQueue.main.async {
            guard let screen = self.bridge?.viewController, screen.presentedViewController == nil else {
                call.reject("Close what is open first, then try again.")
                return
            }
            self.clear()
            let address = self.folder.appendingPathComponent(name)
            do {
                try FileManager.default.createDirectory(at: self.folder, withIntermediateDirectories: true)
                try data.write(to: address, options: .completeFileProtection)
            } catch {
                call.reject("The file could not be saved on this phone.")
                return
            }
            self.file = address
            let viewer = QLPreviewController()
            viewer.dataSource = self
            viewer.delegate = self
            screen.present(viewer, animated: true) { call.resolve() }
        }
    }

    private func safeName(_ name: String) -> String {
        let unsafe = CharacterSet(charactersIn: "/\\:*?\"<>|").union(.controlCharacters)
        let plain = name.components(separatedBy: unsafe).joined(separator: "-")
        let short = String(plain.drop(while: { $0 == "." }).suffix(100))
        return short.isEmpty ? "document" : short
    }

    private func clear() {
        file = nil
        try? FileManager.default.removeItem(at: folder)
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
        file == nil ? 0 : 1
    }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        (file ?? folder) as NSURL
    }

    func previewControllerDidDismiss(_ controller: QLPreviewController) {
        clear()
    }
}
