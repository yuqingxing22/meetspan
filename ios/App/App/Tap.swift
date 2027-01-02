import Capacitor
import CoreMotion
import LinkPresentation
import NearbyInteraction
import UIKit

/// “Tap phones”: two phones with the same screen open swap what they chose to
/// share when they are brought together. This part finds the other phone,
/// measures how far it is and carries the messages; src/lib/tapSession.ts
/// decides what is said, and src/ios/TapScreen.tsx shows it.
///
/// It also tells iOS what the page on display is about, so that AirDrop can
/// send it when two iPhones are held together, without any screen of ours.
@objc(MeetSpanTapPlugin)
public class MeetSpanTapPlugin: CAPPlugin, CAPBridgedPlugin, NISessionDelegate {
    public let identifier = "MeetSpanTapPlugin"
    public let jsName = "MeetSpanTap"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keep", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "offer", returnType: CAPPluginReturnPromise)
    ]

    private var link: TapLink?
    private var matcher = TapMatcher()
    /// One ranging session for each phone found, as each needs a token of its own.
    private var ranging: [String: NISession] = [:]
    private var tokens: [String: NIDiscoveryToken] = [:]
    private let motion = CMMotionManager()
    private var lastKnock: TimeInterval = 0
    private var name = ""
    private var observers: [NSObjectProtocol] = []

    private var now: TimeInterval { ProcessInfo.processInfo.systemUptime }
    private var measures: Bool { NISession.deviceCapabilities.supportsPreciseDistanceMeasurement }

    // MARK: From the page

    @objc func start(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? ""
        DispatchQueue.main.async {
            self.end()
            self.name = name
            self.begin()
            self.watchApp()
            call.resolve(["id": self.link?.id ?? "", "measures": self.measures])
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.end()
            call.resolve()
        }
    }

    /// The exchange has happened: only that phone matters from here on.
    @objc func keep(_ call: CAPPluginCall) {
        let peer = call.getString("peer") ?? ""
        DispatchQueue.main.async {
            self.link?.keep(only: peer)
            self.stopSensing()
            call.resolve()
        }
    }

    @objc func send(_ call: CAPPluginCall) {
        let peer = call.getString("peer") ?? "", text = call.getString("text") ?? ""
        DispatchQueue.main.async {
            call.resolve(["sent": self.link?.send(text, to: peer) ?? false])
        }
    }

    // MARK: Finding and measuring

    private func begin() {
        let link = TapLink(hello: ["name": String(name.prefix(60)), "measures": measures])
        self.link = link
        matcher = TapMatcher()
        link.onJoin = { [weak self, weak link] peer, hello in
            guard let self, self.link === link else { return }
            let measured = self.measures && hello["measures"] as? Bool == true
            self.notifyListeners("join", data: ["peer": peer, "name": hello["name"] as? String ?? "", "measured": measured])
            if measured { self.measure(peer) }
        }
        link.onLeave = { [weak self, weak link] peer in
            guard let self, self.link === link else { return }
            self.forget(peer)
            self.notifyListeners("leave", data: ["peer": peer])
        }
        link.onMessage = { [weak self, weak link] peer, text in
            guard let self, self.link === link else { return }
            self.notifyListeners("message", data: ["peer": peer, "text": text])
        }
        link.onControl = { [weak self, weak link] peer, message in
            guard let self, self.link === link else { return }
            self.control(peer, message)
        }
        link.onProblem = { [weak self, weak link] problem in
            guard let self, self.link === link else { return }
            self.notifyListeners("problem", data: ["what": problem.rawValue])
        }
        link.start()
        feelKnocks()
        // Two people getting their phones out take a moment; the screen stays on meanwhile.
        UIApplication.shared.isIdleTimerDisabled = true
    }

    private func end() {
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        link?.stop()
        link = nil
        stopSensing()
    }

    private func stopSensing() {
        ranging.values.forEach { $0.invalidate() }
        ranging = [:]
        tokens = [:]
        motion.stopDeviceMotionUpdates()
        UIApplication.shared.isIdleTimerDisabled = false
        #if targetEnvironment(simulator)
        TapRehearsal.handler = nil
        #endif
    }

    /// Nothing of this runs in the background. The page starts again when the app is back.
    private func watchApp() {
        observers = [NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self, self.link != nil else { return }
            self.end()
            self.notifyListeners("paused", data: [:])
        }]
    }

    private func control(_ peer: String, _ message: [String: Any]) {
        switch message["c"] as? String {
        case "token":
            guard let text = message["data"] as? String, let data = Data(base64Encoded: text),
                  let token = try? NSKeyedUnarchiver.unarchivedObject(ofClass: NIDiscoveryToken.self, from: data) else { return }
            tokens[peer] = token
            ranging[peer]?.run(NINearbyPeerConfiguration(peerToken: token))
        case "knock":
            matcher.knocked(peer, at: now)
            settleSoon()
        case "met":
            if matcher.confirms(peer, at: now) { met(peer, tell: false) }
        default: break
        }
    }

    private func measure(_ peer: String) {
        let session = NISession()
        session.delegate = self
        session.delegateQueue = .main
        ranging[peer] = session
        guard let token = session.discoveryToken,
              let data = try? NSKeyedArchiver.archivedData(withRootObject: token, requiringSecureCoding: true) else { return }
        link?.send(control: ["c": "token", "data": data.base64EncodedString()], to: peer)
        if let theirs = tokens[peer] { session.run(NINearbyPeerConfiguration(peerToken: theirs)) }
    }

    private func forget(_ peer: String) {
        ranging.removeValue(forKey: peer)?.invalidate()
        tokens[peer] = nil
        matcher.forget(peer)
    }

    private func met(_ peer: String, tell: Bool = true) {
        if tell { link?.send(control: ["c": "met"], to: peer) }
        notifyListeners("met", data: ["peer": peer])
    }

    private func measured(_ meters: Float, _ peer: String) {
        notifyListeners("distance", data: ["peer": peer, "meters": Double(meters)])
        if matcher.measured(meters, from: peer, at: now) { met(peer) }
    }

    public func session(_ session: NISession, didUpdate nearbyObjects: [NINearbyObject]) {
        guard let peer = ranging.first(where: { $0.value === session })?.key,
              let meters = nearbyObjects.first(where: { $0.discoveryToken == tokens[peer] })?.distance else { return }
        measured(meters, peer)
    }

    /// Out of sight for a while, as when the phones lie face to face. Measuring only goes on when asked again.
    public func session(_ session: NISession, didRemove nearbyObjects: [NINearbyObject], reason: NINearbyObject.RemovalReason) {
        guard reason == .timeout, let peer = ranging.first(where: { $0.value === session })?.key, let token = tokens[peer] else { return }
        session.run(NINearbyPeerConfiguration(peerToken: token))
    }

    public func sessionSuspensionEnded(_ session: NISession) {
        guard let peer = ranging.first(where: { $0.value === session })?.key, let token = tokens[peer] else { return }
        session.run(NINearbyPeerConfiguration(peerToken: token))
    }

    public func session(_ session: NISession, didInvalidateWith error: Error) {
        guard let peer = ranging.first(where: { $0.value === session })?.key else { return }
        ranging[peer] = nil
        // A knock and a tap on the name still work.
        if (error as? NIError)?.code == .userDidNotAllow { notifyListeners("problem", data: ["what": "nearby"]) }
    }

    // MARK: Knocks

    private func feelKnocks() {
        #if targetEnvironment(simulator)
        TapRehearsal.handler = { [weak self] in self?.rehearse($0) }
        #endif
        guard motion.isDeviceMotionAvailable else { return }
        motion.deviceMotionUpdateInterval = 1 / 100
        motion.startDeviceMotionUpdates(to: .main) { [weak self] data, _ in
            guard let self, let a = data?.userAcceleration else { return }
            if (a.x * a.x + a.y * a.y + a.z * a.z).squareRoot() > 0.8 { self.knock() }
        }
    }

    private func knock() {
        // One knock rings on for a few readings.
        guard now - lastKnock > 0.7, let link else { return }
        lastKnock = now
        matcher.knocked(at: now)
        link.peers.forEach { link.send(control: ["c": "knock"], to: $0) }
        settleSoon()
    }

    /// Wait for a third phone that may have felt it as well.
    private func settleSoon() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self, self.link != nil else { return }
            switch self.matcher.settle(at: self.now) {
            case .peer(let peer, near: true): self.met(peer)
            case .peer(let peer, near: false): self.notifyListeners("knocked", data: ["peer": peer])
            case .crowded: self.notifyListeners("problem", data: ["what": "crowded"])
            case .none: break
            }
        }
    }

    // MARK: AirDrop

    private var offered: PageOffer?

    /// What holding two iPhones together sends from this page (iOS 17 and later),
    /// and what Siri shares when asked to “share this”. No address: nothing.
    @objc func offer(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? ""
        let url = call.getString("url").flatMap(URL.init(string:))
        DispatchQueue.main.async {
            self.offered = url?.scheme == "https" ? PageOffer(url: url!, title: title) : nil
            let page = self.bridge?.viewController
            page?.activityItemsConfiguration = self.offered
            // iOS asks the window's outermost controller, which is SwiftUI's, unless the scene names another.
            page?.view.window?.windowScene?.activityItemsConfigurationSource = page
            call.resolve()
        }
    }

    #if targetEnvironment(simulator)
    private func rehearse(_ what: String) {
        switch what {
        case "knock": knock()
        // Brings every phone found a little closer until they meet.
        case "near":
            for (n, meters) in [1.4, 0.9, 0.5, 0.3, 0.12, 0.06].enumerated() {
                DispatchQueue.main.asyncAfter(deadline: .now() + Double(n) * 0.25) { [weak self] in
                    self?.link?.peers.forEach { self?.measured(Float(meters), $0) }
                }
            }
        case "far": link?.peers.forEach { measured(2.5, $0) }
        default: break
        }
    }
    #endif
}

/// A page as something to share: its public link and its name.
final class PageOffer: NSObject, UIActivityItemsConfigurationReading {
    let url: URL, title: String
    init(url: URL, title: String) {
        self.url = url
        self.title = title
    }
    var itemProvidersForActivityItemsConfiguration: [NSItemProvider] { [NSItemProvider(object: url as NSURL)] }
    func activityItemsConfigurationSupports(interaction: UIActivityItemsConfigurationInteraction) -> Bool { interaction == .share }
    func activityItemsConfigurationMetadata(key: UIActivityItemsConfigurationMetadataKey) -> Any? {
        switch key {
        case .title: return title.isEmpty ? nil : title
        case .linkPresentationMetadata: return metadata
        default: return nil
        }
    }
    func activityItemsConfigurationMetadataForItem(at index: Int, key: UIActivityItemsConfigurationMetadataKey) -> Any? {
        activityItemsConfigurationMetadata(key: key)
    }
    private var metadata: LPLinkMetadata {
        let about = LPLinkMetadata()
        about.originalURL = url
        about.url = url
        about.title = title.isEmpty ? "MeetSpan" : title
        return about
    }
}

#if targetEnvironment(simulator)
/// Simulators can't be held together or knocked. Tests do it from outside:
/// xcrun simctl spawn <device> notifyutil -p app.meetspan.tap.near (or .knock, .far)
enum TapRehearsal {
    static var handler: ((String) -> Void)? { didSet { listen() } }
    private static var listening = false
    private static func listen() {
        guard !listening else { return }
        listening = true
        for what in ["near", "knock", "far"] {
            CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, name, _, _ in
                guard let what = (name?.rawValue as String?)?.split(separator: ".").last.map(String.init) else { return }
                DispatchQueue.main.async { TapRehearsal.handler?(what) }
            }, "app.meetspan.tap.\(what)" as CFString, nil, .deliverImmediately)
        }
    }
}
#endif
