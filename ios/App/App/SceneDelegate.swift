import UIKit

// Nearly empty on purpose. SwiftUI owns the window, and a scene delegate that implements
// scene(_:openURLContexts:) would take URL delivery away from App.swift's .onOpenURL.
// It only receives what SwiftUI does not surface: Home Screen quick actions.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        MeetSpanDevicePlugin.open(shortcutItem)
        completionHandler(true)
    }
}
