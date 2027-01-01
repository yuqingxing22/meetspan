import UIKit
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
        completion([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completion: @escaping () -> Void) {
        DispatchQueue.main.async {
            MeetSpanDevicePlugin.openInbox()
            completion()
        }
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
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
        CAPPluginMethod(name: "disablePush", returnType: CAPPluginReturnPromise)
    ]
    private static var pending: CAPPluginCall?
    private static weak var active: MeetSpanDevicePlugin?
    private static var tapped = false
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
    }

    static func openInbox() {
        guard let plugin = active else { tapped = true; return }
        tapped = false
        plugin.notifyListeners("inbox", data: [:], retainUntilConsumed: true)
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
