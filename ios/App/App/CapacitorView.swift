import SwiftUI
import Capacitor
import Vision
import VisionKit
import PhotosUI
import WebKit
import EventKit
import EventKitUI
import AuthenticationServices
import CryptoKit

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        MeetSpanViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// The web view's controller, plus MeetSpan's own native plugin.
class MeetSpanViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        webView?.configuration.userContentController.add(FirstZoneKeyboard(), name: "firstZoneKeyboard")
        bridge?.registerPluginInstance(MeetSpanCalendarPlugin())
        bridge?.registerPluginInstance(MeetSpanAuthPlugin())
        bridge?.registerPluginInstance(MeetSpanDevicePlugin())
        bridge?.registerPluginInstance(MeetSpanTextPlugin())
        bridge?.registerPluginInstance(MeetSpanZonePlugin())
        bridge?.registerPluginInstance(MeetSpanTapPlugin())
        // Capacitor turns the system's elastic scrolling off.
        webView?.scrollView.bounces = true
        webView?.scrollView.alwaysBounceVertical = true
    }
}

/// WebKit starts the keyboard transition when the focused field changes
/// from inputmode=none to text. Skip the slide only on the first direct tap.
@MainActor
private final class FirstZoneKeyboard: NSObject, WKScriptMessageHandler {
    private var used = false
    private var paused = false

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard !used, message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == "capacitor",
              let window = message.webView?.window, window.isKeyWindow,
              window.windowScene?.activationState == .foregroundActive,
              UIView.areAnimationsEnabled else { return }
        used = true

        // UIKit's animation switch is app-wide. Restore it as soon as the
        // transition starts, including cancellation and app switching.
        let center = NotificationCenter.default
        for event in [UIResponder.keyboardWillShowNotification, UIResponder.keyboardWillHideNotification,
                      UIWindow.didResignKeyNotification, UIScene.willDeactivateNotification] {
            center.addObserver(self, selector: #selector(restore), name: event, object: nil)
        }
        paused = true
        UIView.setAnimationsEnabled(false)
        // Limit the change to the WebKit handoff (about two 60 Hz frames).
        // An external keyboard may never produce a show notification.
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(32)) { self.restore() }
    }

    @objc private func restore() {
        guard paused else { return }
        paused = false
        NotificationCenter.default.removeObserver(self)
        UIView.setAnimationsEnabled(true)
    }
}

/// "Add to Calendar": opens the system's new-event sheet, filled in with the
/// confirmed meeting time. The person reviews it and taps Add; MeetSpan never
/// reads the calendar.
///
/// JS side: src/lib/native.ts (addToCalendar).
@objc(MeetSpanCalendarPlugin)
public class MeetSpanCalendarPlugin: CAPPlugin, CAPBridgedPlugin, EKEventEditViewDelegate {
    public let identifier = "MeetSpanCalendarPlugin"
    public let jsName = "MeetSpanCalendar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "addEvent", returnType: CAPPluginReturnPromise)
    ]

    // Only allocate the calendar store when the user opens the event editor.
    private lazy var store = EKEventStore()
    private var pending: CAPPluginCall?

    @objc func addEvent(_ call: CAPPluginCall) {
        guard let startMs = call.getDouble("startMs"), let endMs = call.getDouble("endMs") else {
            call.reject("startMs and endMs are required")
            return
        }
        if #available(iOS 17.0, *) {
            // The event sheet runs outside the app: no calendar permission needed.
            DispatchQueue.main.async { self.present(call, startMs: startMs, endMs: endMs) }
        } else {
            store.requestAccess(to: .event) { granted, _ in
                DispatchQueue.main.async {
                    if granted {
                        self.present(call, startMs: startMs, endMs: endMs)
                    } else {
                        call.reject("Calendar access was not allowed")
                    }
                }
            }
        }
    }

    private func present(_ call: CAPPluginCall, startMs: Double, endMs: Double) {
        guard let host = bridge?.viewController else {
            call.reject("No screen to show the event on")
            return
        }
        let event = EKEvent(eventStore: store)
        event.title = call.getString("title") ?? ""
        event.notes = call.getString("notes")
        if let location = call.getString("location"), !location.isEmpty {
            event.location = location
            event.url = URL(string: location)
        }
        event.startDate = Date(timeIntervalSince1970: startMs / 1000)
        event.endDate = Date(timeIntervalSince1970: endMs / 1000)
        if call.getBool("weekly") ?? false {
            var end: EKRecurrenceEnd?
            if let count = call.getInt("count"), count > 0 {
                end = EKRecurrenceEnd(occurrenceCount: count)
            } else if let untilMs = call.getDouble("untilMs") {
                end = EKRecurrenceEnd(end: Date(timeIntervalSince1970: untilMs / 1000))
            }
            event.addRecurrenceRule(EKRecurrenceRule(recurrenceWith: .weekly, interval: 1, end: end))
        }

        let editor = EKEventEditViewController()
        editor.eventStore = store
        editor.event = event
        editor.editViewDelegate = self
        pending = call
        host.present(editor, animated: true)
    }

    public func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
        controller.dismiss(animated: true)
        pending?.resolve(["saved": action == .saved])
        pending = nil
    }
}

/// Sign-in for the app: Sign in with Apple, and Google through the system's
/// sign-in sheet. Both hand an ID token back to the web code, which signs in
/// to Firebase with it (src/firebase.ts). No Google or Firebase SDK is
/// bundled; MeetSpan asks each provider only for the person's name and email.
@objc(MeetSpanAuthPlugin)
public class MeetSpanAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "MeetSpanAuthPlugin"
    public let jsName = "MeetSpanAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "apple", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "google", returnType: CAPPluginReturnPromise)
    ]

    private var appleCall: CAPPluginCall?
    private var webSession: ASWebAuthenticationSession?

    private var anchor: ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { anchor }
    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { anchor }

    // MARK: Apple

    /// `hashedNonce` is the SHA-256 (hex) of a random string the web code keeps; Firebase checks the pair.
    @objc func apple(_ call: CAPPluginCall) {
        guard let nonce = call.getString("hashedNonce"), !nonce.isEmpty else {
            call.reject("Missing sign-in nonce")
            return
        }
        DispatchQueue.main.async {
            guard self.appleCall == nil, self.webSession == nil else { call.reject("busy"); return }
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = nonce
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.appleCall = call
            controller.performRequests()
        }
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        defer { appleCall = nil }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let idToken = String(data: tokenData, encoding: .utf8) else {
            appleCall?.reject("Apple did not return a sign-in token")
            return
        }
        var result: [String: Any] = ["idToken": idToken]
        if let codeData = credential.authorizationCode, let code = String(data: codeData, encoding: .utf8) {
            result["authorizationCode"] = code
        }
        // Apple gives the name only the first time someone signs in to this app.
        if let given = credential.fullName?.givenName { result["givenName"] = given }
        appleCall?.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        appleCall?.reject(error.localizedDescription, cancelled ? "cancelled" : "failed")
        appleCall = nil
    }

    // MARK: Google

    /// Google's sign-in page in the system sheet (authorization code with PKCE,
    /// the flow Google documents for installed apps). `clientId` is the iOS
    /// OAuth client of the Firebase project; its reversed form is the callback scheme.
    @objc func google(_ call: CAPPluginCall) {
        guard let clientId = call.getString("clientId"), clientId.hasSuffix(".apps.googleusercontent.com") else {
            call.reject("Google sign-in isn't set up")
            return
        }
        let scheme = "com.googleusercontent.apps." + clientId.replacingOccurrences(of: ".apps.googleusercontent.com", with: "")
        let redirect = "\(scheme):/oauth2redirect"
        guard let verifier = Self.randomToken(), let state = Self.randomToken() else {
            call.reject("Could not initialize sign-in")
            return
        }
        let challenge = Self.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))

        var parts = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        parts.queryItems = [
            URLQueryItem(name: "client_id", value: clientId),
            URLQueryItem(name: "redirect_uri", value: redirect),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid email profile"),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "prompt", value: "select_account")
        ]
        guard let url = parts.url else {
            call.reject("Couldn't build the Google sign-in address")
            return
        }

        DispatchQueue.main.async {
            guard self.appleCall == nil, self.webSession == nil else { call.reject("busy"); return }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { callback, error in
                self.webSession = nil
                if let error = error {
                    let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                    call.reject(error.localizedDescription, cancelled ? "cancelled" : "failed")
                    return
                }
                guard let callback, callback.scheme == scheme, callback.host == nil,
                      callback.path == "/oauth2redirect",
                      let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems,
                      items.first(where: { $0.name == "state" })?.value == state,
                      let code = items.first(where: { $0.name == "code" })?.value, !code.isEmpty else {
                    call.reject("Google did not return a sign-in code")
                    return
                }
                self.exchange(code: code, clientId: clientId, redirect: redirect, verifier: verifier, call: call)
            }
            session.presentationContextProvider = self
            self.webSession = session
            if !session.start() {
                self.webSession = nil
                call.reject("Couldn't open Google sign-in")
            }
        }
    }

    /// Trade the one-time code for an ID token. An iOS client has no secret; the PKCE verifier proves it's us.
    private func exchange(code: String, clientId: String, redirect: String, verifier: String, call: CAPPluginCall) {
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var form = URLComponents()
        form.queryItems = [
            URLQueryItem(name: "grant_type", value: "authorization_code"),
            URLQueryItem(name: "code", value: code),
            URLQueryItem(name: "client_id", value: clientId),
            URLQueryItem(name: "redirect_uri", value: redirect),
            URLQueryItem(name: "code_verifier", value: verifier)
        ]
        request.httpBody = form.percentEncodedQuery?.data(using: .utf8)
        URLSession.shared.dataTask(with: request) { data, _, error in
            guard error == nil, let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let idToken = json["id_token"] as? String else {
                call.reject("Google sign-in didn't finish. Please try again.")
                return
            }
            call.resolve(["idToken": idToken])
        }.resume()
    }

    private static func randomToken() -> String? {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        return base64url(Data(bytes))
    }

    private static func base64url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}


@objc(MeetSpanTextPlugin)
public class MeetSpanTextPlugin: CAPPlugin, CAPBridgedPlugin, VNDocumentCameraViewControllerDelegate, PHPickerViewControllerDelegate {
    public let identifier = "MeetSpanTextPlugin"
    public let jsName = "MeetSpanText"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise)]
    private var pending: CAPPluginCall?

    @objc func scan(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pending == nil, let host = self.bridge?.viewController else { call.reject("busy"); return }
            self.pending = call
            if call.getString("source") == "photos" {
                var configuration = PHPickerConfiguration()
                configuration.filter = .images
                configuration.selectionLimit = 1
                let picker = PHPickerViewController(configuration: configuration)
                picker.delegate = self
                host.present(picker, animated: true)
            } else if VNDocumentCameraViewController.isSupported {
                let scanner = VNDocumentCameraViewController()
                scanner.delegate = self
                host.present(scanner, animated: true)
            } else {
                self.pending = nil
                call.reject("unavailable")
            }
        }
    }
    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true)
        finish(error: "cancelled")
    }
    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        controller.dismiss(animated: true)
        finish(error: "unavailable")
    }
    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        controller.dismiss(animated: true)
        guard scan.pageCount > 0 else { finish(error: "cancelled"); return }
        // Bound the amount of image data held during recognition.
        guard scan.pageCount <= 5 else { finish(error: "tooManyPages"); return }
        recognize((0..<scan.pageCount).map { scan.imageOfPage(at: $0) })
    }
    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let result = results.first else { finish(error: "cancelled"); return }
        result.itemProvider.loadObject(ofClass: UIImage.self) { object, _ in
            guard let image = object as? UIImage else { self.finish(error: "unavailable"); return }
            self.recognize([image])
        }
    }
    private func recognize(_ images: [UIImage]) {
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                var pages: [String] = []
                for image in images {
                    let scale = min(1, 2600 / max(image.size.width, image.size.height))
                    let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
                    let format = UIGraphicsImageRendererFormat()
                    format.scale = 1
                    let normalized = UIGraphicsImageRenderer(size: size, format: format).image { _ in
                        image.draw(in: CGRect(origin: .zero, size: size))
                    }
                    guard let cgImage = normalized.cgImage else { continue }
                    let request = VNRecognizeTextRequest()
                    request.recognitionLevel = .accurate
                    request.usesLanguageCorrection = true
                    request.automaticallyDetectsLanguage = true
                    request.recognitionLanguages = ["zh-Hans", "en-US"]
                    try VNImageRequestHandler(cgImage: cgImage).perform([request])
                    pages.append((request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n"))
                }
                self.finish(text: String(pages.joined(separator: "\n").prefix(16000)))
            } catch { self.finish(error: "unavailable") }
        }
    }
    private func finish(text: String = "", error: String? = nil) {
        DispatchQueue.main.async {
            guard let call = self.pending else { return }
            self.pending = nil
            if let error = error { call.reject(error) }
            else { call.resolve(["text": text]) }
        }
    }
}
