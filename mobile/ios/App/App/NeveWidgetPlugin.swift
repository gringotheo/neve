import Capacitor
import NeveWidgetKit
import WidgetKit

/// What the site tells the widget, and the stop of a tapped widget for the site.
@objc(NeveWidgetPlugin)
public class NeveWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NeveWidgetPlugin"
    public let jsName = "NeveWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeStop", returnType: CAPPluginReturnPromise)
    ]

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(linkArrived), name: WidgetLink.arrived, object: nil)
    }

    @objc private func linkArrived() {
        DispatchQueue.main.async {
            self.bridge?.webView?.evaluateJavaScript("window.dispatchEvent(new Event('neve:widget'))", completionHandler: nil)
        }
    }

    // M's sign-in page is shown in the same web view: only our site is answered.
    private func onOurSite(_ call: CAPPluginCall, _ work: @escaping () -> Void) {
        DispatchQueue.main.async {
            guard self.bridge?.webView?.url?.host == "gringotheo.github.io" else {
                call.reject("Not available on this page")
                return
            }
            work()
        }
    }

    @objc func save(_ call: CAPPluginCall) {
        onOurSite(call) {
            guard let data = call.getString("data") else {
                call.reject("No data")
                return
            }
            if SharedStore().save(snapshot: Data(data.utf8)) {
                WidgetCenter.shared.reloadAllTimelines()
            }
            call.resolve()
        }
    }

    @objc func takeStop(_ call: CAPPluginCall) {
        onOurSite(call) {
            if let stop = WidgetLink.take() {
                call.resolve(["stop": stop])
            } else {
                call.resolve()
            }
        }
    }
}
