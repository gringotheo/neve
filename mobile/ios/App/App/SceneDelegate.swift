import UIKit
import WebKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = AppViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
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
    private let bridge = CAPBridgeViewController()
    private var edgeToEdge = false
    private var insetConstraints: [NSLayoutConstraint] = []
    private var edgeConstraints: [NSLayoutConstraint] = []
    private var urlObservation: NSKeyValueObservation?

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
        urlObservation = bridge.webView?.observe(\.url, options: [.initial, .new]) { [weak self] webView, _ in
            self?.setEdgeToEdge(webView.url?.host == "gringotheo.github.io")
        }
    }

    private func setEdgeToEdge(_ on: Bool) {
        guard on != edgeToEdge else { return }
        edgeToEdge = on
        NSLayoutConstraint.deactivate(on ? insetConstraints : edgeConstraints)
        NSLayoutConstraint.activate(on ? edgeConstraints : insetConstraints)
        setNeedsStatusBarAppearanceUpdate()
    }
}
