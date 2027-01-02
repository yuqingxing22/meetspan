import UIKit
import WebKit
import Capacitor
import UserNotifications
import StoreKit

class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        MeetSpanDevicePlugin.finish(token.map { String(format: "%02x", $0) }.joined())
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        MeetSpanDevicePlugin.finish(nil)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completion: @escaping (UNNotificationPresentationOptions) -> Void) {
        MeetSpanDevicePlugin.updated()
        completion([])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completion: @escaping () -> Void) {
        DispatchQueue.main.async {
            MeetSpanDevicePlugin.openInbox(route: response.notification.request.content.userInfo["route"] as? String ?? "/notifications")
            completion()
        }
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        // The app was closed when a Home Screen quick action was chosen.
        if let item = options.shortcutItem { MeetSpanDevicePlugin.open(item) }
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)
    }
}

@objc(MeetSpanDevicePlugin)
public class MeetSpanDevicePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MeetSpanDevicePlugin"
    public let jsName = "MeetSpanDevice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "releaseInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pushEnvironment", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enablePush", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disablePush", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notificationStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appearance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pullToRefresh", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endRefresh", returnType: CAPPluginReturnPromise)
    ]
    private static var pending: CAPPluginCall?
    private static weak var active: MeetSpanDevicePlugin?
    private static var tapped = false
    private static var destination = "/notifications"
    private static var shortcut: String?
    private var spinner: UIActivityIndicatorView?
    private var spinnerTop: NSLayoutConstraint?
    private var pull: NSKeyValueObservation?
    private var refreshing = false
    private var released = false
    private var spent = false
    #if DEBUG || targetEnvironment(simulator)
    private static let sandbox = true
    #else
    private static let sandbox = false
    #endif

    @objc func pushEnvironment(_ call: CAPPluginCall) {
        call.resolve(["sandbox": Self.sandbox])
    }

    public override func load() {
        Self.active = self
        if Self.tapped { Self.openInbox() }
        if let action = Self.shortcut { Self.send(action) }
    }

    /// Home Screen quick actions (Info.plist, UIApplicationShortcutItems).
    static func open(_ item: UIApplicationShortcutItem) {
        send(item.type)
    }
    private static func send(_ action: String) {
        guard let plugin = active else { shortcut = action; return }
        shortcut = nil
        plugin.notifyListeners("shortcut", data: ["action": action], retainUntilConsumed: true)
    }

    /// The page can be light or dark on its own. Keyboards, menus, alerts and the
    /// area behind the page follow it instead of showing the system's other look.
    @objc func appearance(_ call: CAPPluginCall) {
        let theme = call.getString("theme")
        let rgb = (call.getArray("background") ?? []).compactMap { ($0 as? NSNumber)?.doubleValue }
        DispatchQueue.main.async {
            guard let web = self.bridge?.webView else { call.reject("unavailable"); return }
            let style: UIUserInterfaceStyle = theme == "dark" ? .dark : theme == "light" ? .light : .unspecified
            if let window = web.window { window.overrideUserInterfaceStyle = style }
            else { self.bridge?.viewController?.overrideUserInterfaceStyle = style }
            if rgb.count >= 3 {
                let color = UIColor(red: rgb[0] / 255, green: rgb[1] / 255, blue: rgb[2] / 255, alpha: 1)
                web.backgroundColor = color
                web.scrollView.backgroundColor = color
                web.underPageBackgroundColor = color
            }
            call.resolve()
        }
    }

    /// Pull to refresh, on the screens that list things. UIRefreshControl
    /// makes room with a content inset, which also pushes the page's fixed
    /// tab bar down; here the page makes the room itself once it is let go.
    @objc func pullToRefresh(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        let top = CGFloat(call.getDouble("top") ?? 0)
        DispatchQueue.main.async {
            guard let web = self.bridge?.webView else { call.reject("unavailable"); return }
            if enabled {
                if self.spinner == nil { self.addSpinner(to: web) }
                self.spinnerTop?.constant = top + 28
            } else {
                self.pull = nil
                self.spinner?.removeFromSuperview()
                self.spinner = nil
                self.refreshing = false
            }
            call.resolve()
        }
    }
    private func addSpinner(to web: WKWebView) {
        let spinner = UIActivityIndicatorView(style: .medium)
        spinner.hidesWhenStopped = false
        spinner.alpha = 0
        spinner.isAccessibilityElement = false
        spinner.isUserInteractionEnabled = false
        spinner.translatesAutoresizingMaskIntoConstraints = false
        web.addSubview(spinner)
        let top = spinner.centerYAnchor.constraint(equalTo: web.safeAreaLayoutGuide.topAnchor)
        NSLayoutConstraint.activate([spinner.centerXAnchor.constraint(equalTo: web.centerXAnchor), top])
        self.spinner = spinner
        spinnerTop = top
        pull = web.scrollView.observe(\.contentOffset) { [weak self] view, _ in
            self?.pulled(view)
        }
    }
    private func pulled(_ view: UIScrollView) {
        let distance = -view.contentOffset.y
        let held = view.isTracking
        if !held && distance <= 0 { spent = false }
        if refreshing {
            guard !held, !released else { return }
            released = true
            notifyListeners("refreshReleased", data: [:])
        } else if held, !spent, distance >= 92 {
            refreshing = true
            released = false
            spent = true
            spinner?.alpha = 1
            spinner?.startAnimating()
            notifyListeners("refresh", data: [:])
        } else if !spent {
            spinner?.alpha = min(1, max(0, (distance - 24) / 60))
        }
    }
    @objc func endRefresh(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.refreshing = false
            let spinner = self.spinner
            UIView.animate(withDuration: 0.2, animations: { spinner?.alpha = 0 }, completion: { _ in
                if !self.refreshing { spinner?.stopAnimating() }
            })
            call.resolve()
        }
    }

    static func updated() {
        active?.notifyListeners("inboxUpdated", data: [:])
    }
    @objc func notificationStatus(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let status: String
            switch settings.authorizationStatus {
            case .notDetermined: status = "ask"
            case .denied: status = "denied"
            default: status = "allowed"
            }
            call.resolve(["status": status])
        }
    }
    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else { call.reject("unavailable"); return }
            UIApplication.shared.open(url) { opened in
                if opened { call.resolve() } else { call.reject("unavailable") }
            }
        }
    }
    static func openInbox(route: String? = nil) {
        if let route = route { destination = route }

        guard let plugin = active else { tapped = true; return }
        tapped = false
        plugin.notifyListeners("inbox", data: ["route": destination], retainUntilConsumed: true)
    }

    @objc func releaseInfo(_ call: CAPPluginCall) {
        #if DEBUG || targetEnvironment(simulator)
        let channel = "development"
        #else
        let channel = Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt" ? "testflight" : "store"
        #endif
        Task {
            let country = await Storefront.current?.countryCode ?? ""
            call.resolve(["channel": channel, "country": country])
        }
    }

    @objc func enablePush(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard Self.pending == nil else { call.reject("busy"); return }
            Self.pending = call
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { allowed, _ in
                DispatchQueue.main.async {
                    guard Self.pending === call else { return }
                    guard allowed else { Self.finish(nil); return }
                    UIApplication.shared.registerForRemoteNotifications()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
                        if Self.pending === call { Self.finish(nil) }
                    }
                }
            }
        }
    }

    static func finish(_ token: String?) {
        guard let call = pending else { return }
        pending = nil
        guard let token else { call.reject("unavailable"); return }
        call.resolve(["token": token, "sandbox": sandbox])
    }

    @objc func disablePush(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            Self.finish(nil)
            UIApplication.shared.unregisterForRemoteNotifications()
            UNUserNotificationCenter.current().removeAllDeliveredNotifications()
            call.resolve()
        }
    }
}
