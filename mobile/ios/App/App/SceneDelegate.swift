import UIKit
import WebKit
import Capacitor
import NeveWidgetKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = AppViewController()
        window?.makeKeyAndVisible()

        // A tap on the widget that started the app.
        connectionOptions.urlContexts.forEach { WidgetLink.open($0.url) }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        URLContexts.forEach { WidgetLink.open($0.url) }
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

// Our site keeps its own text and buttons clear of the clock and the camera cutout, so its map can
// run under them: the web view is edge to edge. Other pages shown here (M's sign-in, the local
// error page) don't, so the web view stays below the status bar and inside the cutouts for them.
// The bottom is full screen in both cases.
class AppViewController: UIViewController {
    private let bridge = NeveBridgeViewController()
    private var edgeToEdge = false
    private var insetConstraints: [NSLayoutConstraint] = []
    private var edgeConstraints: [NSLayoutConstraint] = []
    // Held here: the web view keeps only a weak reference to its navigation delegate.
    private var commitWatcher: CommitWatcher?

    // Our site picks the clock's colour (its theme may differ from the phone's); elsewhere the
    // strip behind the clock follows the phone, and so does the clock.
    override var childForStatusBarStyle: UIViewController? { edgeToEdge ? bridge : nil }
    override var childForStatusBarHidden: UIViewController? { bridge }

    override func viewDidLoad() {
        super.viewDidLoad()
        // Same two colours as the site's background, light and dark.
        view.backgroundColor = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 14 / 255, green: 24 / 255, blue: 25 / 255, alpha: 1)
                : UIColor(red: 243 / 255, green: 246 / 255, blue: 246 / 255, alpha: 1)
        }
        addChild(bridge)
        view.addSubview(bridge.view)
        bridge.view.translatesAutoresizingMaskIntoConstraints = false
        insetConstraints = [
            bridge.view.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            bridge.view.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            bridge.view.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor)
        ]
        edgeConstraints = [
            bridge.view.topAnchor.constraint(equalTo: view.topAnchor),
            bridge.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bridge.view.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ]
        bridge.view.bottomAnchor.constraint(equalTo: view.bottomAnchor).isActive = true
        NSLayoutConstraint.activate(insetConstraints)
        bridge.didMove(toParent: self)
        guard let webView = bridge.webView, let capacitor = webView.navigationDelegate else { return }
        // Switch when the new page takes over, not when it is asked for (`webView.url` changes
        // then): the page still on screen would be resized under the rider's eyes.
        let watcher = CommitWatcher(capacitor) { [weak self] webView in
            self?.setEdgeToEdge(webView.url?.host == "gringotheo.github.io")
        }
        commitWatcher = watcher
        webView.navigationDelegate = watcher
        // M's sign-in fields have small text: iOS zooms in on them, and with pinching off there is
        // no way back out. Capping the page's scale stops the zoom. Nothing is read or sent.
        webView.configuration.userContentController.addUserScript(WKUserScript(
            source: """
            if (location.hostname === "pass.mobilites-m.fr") {
              const viewport = document.querySelector('meta[name="viewport"]');
              if (viewport) viewport.content += ",maximum-scale=1";
            }
            """,
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true
        ))
    }

    private func setEdgeToEdge(_ on: Bool) {
        guard on != edgeToEdge else { return }
        edgeToEdge = on
        NSLayoutConstraint.deactivate(on ? insetConstraints : edgeConstraints)
        NSLayoutConstraint.activate(on ? edgeConstraints : insetConstraints)
        setNeedsStatusBarAppearanceUpdate()
    }
}

// Capacitor's controller, with the widget's plugin added.
final class NeveBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NeveWidgetPlugin())
    }
}

// Stands in as the web view's navigation delegate to hear when a new page takes over. Every other
// call goes to Capacitor's own delegate, which must keep all of them (links, errors, reloads).
private final class CommitWatcher: NSObject, WKNavigationDelegate {
    private let capacitor: WKNavigationDelegate
    private let onCommit: (WKWebView) -> Void

    init(_ capacitor: WKNavigationDelegate, onCommit: @escaping (WKWebView) -> Void) {
        self.capacitor = capacitor
        self.onCommit = onCommit
        super.init()
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        onCommit(webView)
    }

    override func responds(to aSelector: Selector!) -> Bool {
        super.responds(to: aSelector) || capacitor.responds(to: aSelector)
    }

    override func forwardingTarget(for aSelector: Selector!) -> Any? {
        capacitor
    }
}
