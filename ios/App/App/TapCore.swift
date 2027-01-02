import CryptoKit
import Foundation
import Network

// What “Tap phones” needs that has nothing to do with a screen: finding other
// phones, a private line to each, and deciding when two phones have met.
// It only uses Foundation, Network and CryptoKit, so scripts/test-tap.sh can
// run all of it, over a real network, on a Mac.

/// Messages travel as a length followed by that many bytes.
enum TapWire {
    /// Two weeks of free times and ten polls take up about 17 KB at most.
    static let limit = 48_000

    static func frame(_ body: Data) -> Data {
        var size = UInt32(body.count).bigEndian
        return Data(bytes: &size, count: 4) + body
    }

    static func length(_ head: Data) -> Int? {
        guard head.count == 4 else { return nil }
        let size = head.reduce(0) { $0 << 8 | Int($1) }
        return size > 0 && size <= limit ? size : nil
    }
}

/// What another phone may take up of this one. Anyone on the same network can
/// call, so a phone that goes far beyond what the app ever says is cut off.
struct TapBudget {
    let most: Double, perSecond: Double
    private var left: Double, at: TimeInterval?

    init(_ most: Double, perSecond: Double) {
        self.most = most
        self.perSecond = perSecond
        left = most
    }

    /// False once it is used up.
    mutating func spend(_ cost: Double, at now: TimeInterval = ProcessInfo.processInfo.systemUptime) -> Bool {
        if let at { left = min(most, left + (now - at) * perSecond) }
        at = now
        guard left >= cost else { return false }
        left -= cost
        return true
    }
}

/// Everything after the first message is encrypted with keys made for this one
/// connection (X25519, then ChaCha20-Poly1305, one key for each direction).
/// Nonces count up, so a message that is changed, repeated or left out fails.
struct TapSeal {
    private let own = Curve25519.KeyAgreement.PrivateKey()
    private var send: SymmetricKey?, receive: SymmetricKey?
    private var sent: UInt64 = 0, received: UInt64 = 0

    var publicKey: Data { own.publicKey.rawRepresentation }
    var ready: Bool { send != nil }

    enum Problem: Error { case key, early }

    mutating func agree(with other: Data) throws {
        // The same key on both sides is this phone's own message sent back to it.
        guard other.count == 32, other != publicKey else { throw Problem.key }
        let secret = try own.sharedSecretFromKeyAgreement(with: .init(rawRepresentation: other))
        func key(from: Data, to: Data) -> SymmetricKey {
            secret.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data("MeetSpan tap 1".utf8), sharedInfo: from + to, outputByteCount: 32)
        }
        send = key(from: publicKey, to: other)
        receive = key(from: other, to: publicKey)
    }

    private static func nonce(_ n: UInt64) throws -> ChaChaPoly.Nonce {
        var big = n.bigEndian
        return try ChaChaPoly.Nonce(data: Data(count: 4) + Data(bytes: &big, count: 8))
    }

    mutating func seal(_ body: Data) throws -> Data {
        guard let send else { throw Problem.early }
        let box = try ChaChaPoly.seal(body, using: send, nonce: Self.nonce(sent))
        sent += 1
        return box.ciphertext + box.tag
    }

    mutating func open(_ body: Data) throws -> Data {
        guard let receive, body.count >= 16 else { throw Problem.early }
        let box = try ChaChaPoly.SealedBox(nonce: Self.nonce(received), ciphertext: body.dropLast(16), tag: body.suffix(16))
        let plain = try ChaChaPoly.open(box, using: receive)
        received += 1
        return plain
    }
}

/// Decides when two phones have met. Distances come from Ultra Wideband and can’t
/// be made up by a phone across the room. Phones without it notice the knock
/// instead, when both feel one at the same moment. That can be chance, or a claim,
/// so a knock alone only brings up the question; it never counts as an answer.
struct TapMatcher {
    /// Meters. The exchange is over before the phones actually touch.
    static let touch: Float = 0.16
    /// They have to part this far before they can meet again.
    static let apart: Float = 0.45
    /// A knock doesn't count for someone who is measurably elsewhere.
    static let reach: Float = 0.7
    /// How far apart in time two phones may feel the same knock, including the way it travels.
    static let together: TimeInterval = 0.6

    enum Match: Equatable {
        case none, crowded
        /// `near`: the distance says so as well.
        case peer(String, near: Bool)
    }

    private struct Reading { var meters: Float; var at: TimeInterval; var close = 0 }
    private var readings: [String: Reading] = [:]
    private var knocks: [String: TimeInterval] = [:]
    private var own: TimeInterval?
    /// Met already, and not apart since.
    private var met: Set<String> = []

    /// True as soon as this phone is close enough, twice in a row: one reading can be off.
    mutating func measured(_ meters: Float, from peer: String, at now: TimeInterval) -> Bool {
        guard meters.isFinite, meters >= 0 else { return false }
        var r = readings[peer] ?? Reading(meters: meters, at: now)
        if now - r.at > 1 { r.close = 0 }
        r.meters = meters
        r.at = now
        r.close = meters < Self.touch ? r.close + 1 : 0
        readings[peer] = r
        if meters > Self.apart { met.remove(peer) }
        guard r.close >= 2, !met.contains(peer) else { return false }
        met.insert(peer)
        return true
    }

    mutating func knocked(at now: TimeInterval) { own = now }
    mutating func knocked(_ peer: String, at now: TimeInterval) { knocks[peer] = now }

    /// Who felt the same knock. Two at once can't be told apart, so neither counts.
    mutating func settle(at now: TimeInterval) -> Match {
        guard let own, now - own < 2 else { return .none }
        let who = knocks.filter { abs($0.value - own) <= Self.together && !far($0.key, at: now) }.keys.sorted()
        guard !who.isEmpty else { return .none }
        self.own = nil
        who.forEach { knocks[$0] = nil }
        guard who.count == 1 else { return .crowded }
        guard near(who[0], at: now) else { return .peer(who[0], near: false) }
        met.insert(who[0])
        return .peer(who[0], near: true)
    }

    /// The other phone says they met. Believed only if this one measures it close by.
    mutating func confirms(_ peer: String, at now: TimeInterval) -> Bool {
        near(peer, at: now) && met.insert(peer).inserted
    }

    private func near(_ peer: String, at now: TimeInterval) -> Bool {
        readings[peer].map { now - $0.at < 1.5 && $0.meters < Self.apart } ?? false
    }

    private func far(_ peer: String, at now: TimeInterval) -> Bool {
        readings[peer].map { now - $0.at < 1.5 && $0.meters > Self.reach } ?? false
    }

    mutating func forget(_ peer: String) {
        readings[peer] = nil
        knocks[peer] = nil
        met.remove(peer)
    }
}

/// Finds phones that have the same screen open and keeps a line to each. Works
/// over Wi-Fi, and directly between phones that share no network.
/// Use it from the main queue; that is also where it answers.
final class TapLink {
    static let service = "_meetspan-tap._tcp"
    static let crowd = 12

    /// `fine`: what `network` said is over.
    enum Problem: String { case network, failed, fine }

    let id: String
    private let service: String
    private let hello: [String: Any]
    private var listener: NWListener?
    private var browser: NWBrowser?
    private var lines: [String: Line] = [:]
    /// Connections that haven't said who they are.
    private var strangers: [ObjectIdentifier: Line] = [:]
    private var seen: [String: NWEndpoint] = [:]
    private var running = false
    private var retry = 0
    private var denied = false
    private var callers = TapBudget(40, perSecond: 2)

    var onJoin: (_ peer: String, _ hello: [String: Any]) -> Void = { _, _ in }
    var onLeave: (_ peer: String) -> Void = { _ in }
    /// Between the two apps themselves: distances, knocks.
    var onControl: (_ peer: String, _ message: [String: Any]) -> Void = { _, _ in }
    /// What the screens have to say to each other.
    var onMessage: (_ peer: String, _ text: String) -> Void = { _, _ in }
    var onProblem: (Problem) -> Void = { _ in }

    /// `hello` is told to every phone with this screen open, and to nobody else.
    init(hello: [String: Any], id: String = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased(),
         service: String = TapLink.service) {
        self.service = service
        self.hello = hello
        self.id = id
    }

    private static func parameters() -> NWParameters {
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.connectionTimeout = 8
        tcp.enableKeepalive = true
        tcp.keepaliveIdle = 3
        tcp.keepaliveInterval = 2
        tcp.keepaliveCount = 3
        let parameters = NWParameters(tls: nil, tcp: tcp)
        parameters.includePeerToPeer = true
        return parameters
    }

    func start() {
        guard !running else { return }
        running = true
        listen()
        browse()
    }

    /// Stop looking for others, and let go of everyone but this phone.
    func keep(only peer: String) {
        running = false
        quiet()
        for line in strangers.values { line.close() }
        for (other, line) in lines where other != peer { line.close() }
    }

    func stop() {
        running = false
        quiet()
        seen = [:]
        for line in Array(strangers.values) + Array(lines.values) { line.close() }
    }

    private func quiet() {
        listener?.cancel()
        browser?.cancel()
        listener = nil
        browser = nil
    }

    private func listen() {
        guard let listener = try? NWListener(using: Self.parameters()) else { return onProblem(.failed) }
        self.listener = listener
        listener.service = .init(name: id, type: service)
        listener.newConnectionHandler = { [weak self] connection in
            guard let self, self.running, self.lines.count + self.strangers.count < Self.crowd,
                  self.callers.spend(1) else { return connection.cancel() }
            self.open(connection, to: nil)
        }
        listener.stateUpdateHandler = { [weak self, weak listener] state in
            guard let self, self.listener === listener else { return }
            self.watch(state.trouble, failed: state.failed)
        }
        listener.start(queue: .main)
    }

    private func browse() {
        let browser = NWBrowser(for: .bonjour(type: service, domain: nil), using: Self.parameters())
        self.browser = browser
        browser.browseResultsChangedHandler = { [weak self, weak browser] results, _ in
            guard let self, self.browser === browser else { return }
            self.seen = [:]
            for result in results {
                if case let .service(name, _, _, _) = result.endpoint, name != self.id { self.seen[name] = result.endpoint }
            }
            self.dial()
        }
        browser.stateUpdateHandler = { [weak self, weak browser] state in
            guard let self, self.browser === browser else { return }
            // iOS also says “denied” while it is still asking.
            if case .ready = state, self.denied {
                self.denied = false
                self.onProblem(.fine)
            }
            self.watch(state.trouble, failed: state.failed)
        }
        browser.start(queue: .main)
    }

    private func watch(_ error: NWError?, failed: Bool) {
        guard let error else { return }
        // kDNSServiceErr_PolicyDenied: “Local Network” is off for this app.
        if case .dns(-65570) = error {
            denied = true
            onProblem(.network)
        }
        guard failed, running else { return }
        quiet()
        retry += 1
        guard retry < 6 else { return onProblem(.failed) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self, self.running, self.listener == nil else { return }
            self.listen()
            self.browse()
        }
    }

    /// Of two phones that see each other, the one with the smaller id calls.
    private func dial() {
        guard running else { return }
        for (peer, endpoint) in seen where id < peer && lines[peer] == nil && lines.count < Self.crowd {
            open(NWConnection(to: endpoint, using: Self.parameters()), to: peer)
        }
    }

    private func open(_ connection: NWConnection, to peer: String?) {
        let line = Line(connection, from: id, to: peer)
        if let peer { lines[peer] = line } else { strangers[ObjectIdentifier(line)] = line }
        line.onOpen = { [weak self, weak line] name in
            guard let self, let line else { return }
            self.strangers[ObjectIdentifier(line)] = nil
            // A phone only calls again when its first call is gone.
            if let old = self.lines[name], old !== line {
                self.lines[name] = nil
                old.onClose = {}
                old.close()
                if old.greeted { self.onLeave(name) }
            }
            self.lines[name] = line
            var hello = self.hello
            hello["c"] = "hello"
            line.send(control: hello)
        }
        line.onControl = { [weak self, weak line] message in
            guard let self, let line, let name = line.peer else { return }
            if message["c"] as? String == "hello" {
                guard !line.greeted else { return }
                line.greeted = true
                self.onJoin(name, message)
            } else if line.greeted { self.onControl(name, message) }
        }
        line.onText = { [weak self, weak line] text in
            guard let self, let line, line.greeted, let name = line.peer else { return }
            self.onMessage(name, text)
        }
        line.onClose = { [weak self, weak line] in
            guard let self, let line else { return }
            self.strangers[ObjectIdentifier(line)] = nil
            guard let name = line.peer, self.lines[name] === line else { return }
            self.lines[name] = nil
            if line.greeted { self.onLeave(name) }
            // It may still be there, as when only the connection broke.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in self?.dial() }
        }
        line.start()
    }

    func send(control message: [String: Any], to peer: String) { lines[peer]?.send(control: message) }

    /// False when there is no line to that phone any more.
    @discardableResult
    func send(_ text: String, to peer: String) -> Bool {
        guard let line = lines[peer], line.greeted else { return false }
        return line.send(text: text)
    }

    var port: NWEndpoint.Port? { listener?.port }
    var peers: [String] { lines.filter { $0.value.greeted }.keys.sorted() }
}

private extension NWListener.State {
    var trouble: NWError? {
        switch self {
        case .waiting(let e), .failed(let e): return e
        default: return nil
        }
    }
    var failed: Bool { if case .failed = self { return true } else { return false } }
}
private extension NWBrowser.State {
    var trouble: NWError? {
        switch self {
        case .waiting(let e), .failed(let e): return e
        default: return nil
        }
    }
    var failed: Bool { if case .failed = self { return true } else { return false } }
}

/// One connection. The first message each way is a key and an id in the open; all others are sealed.
final class Line {
    private let connection: NWConnection
    private let own: String
    private(set) var peer: String?
    var greeted = false
    private var seal = TapSeal()
    private var closed = false
    /// In kilobytes; a short message counts as one.
    private var budget = TapBudget(200, perSecond: 10)

    var onOpen: (String) -> Void = { _ in }
    var onControl: ([String: Any]) -> Void = { _ in }
    var onText: (String) -> Void = { _ in }
    var onClose: () -> Void = {}

    init(_ connection: NWConnection, from own: String, to peer: String?) {
        self.connection = connection
        self.own = own
        self.peer = peer
    }

    func start() {
        connection.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            switch state {
            case .ready: self.introduce()
            case .failed, .cancelled: self.close()
            default: break
            }
        }
        connection.start(queue: .main)
        // Someone who doesn't speak the same language, or never answers.
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            guard let self, !self.greeted else { return }
            self.close()
        }
    }

    private func introduce() {
        let first: [String: Any] = ["v": 1, "id": own, "key": seal.publicKey.base64EncodedString()]
        if let body = try? JSONSerialization.data(withJSONObject: first) { write(body) }
        read()
    }

    private func write(_ body: Data) {
        connection.send(content: TapWire.frame(body), completion: .contentProcessed { [weak self] error in
            if error != nil { self?.close() }
        })
    }

    private func read() {
        connection.receive(minimumIncompleteLength: 4, maximumLength: 4) { [weak self] head, _, _, _ in
            guard let self, !self.closed else { return }
            guard let head, let length = TapWire.length(head), self.budget.spend(max(1, Double(length) / 1000)) else { return self.close() }
            self.connection.receive(minimumIncompleteLength: length, maximumLength: length) { [weak self] body, _, _, _ in
                guard let self, !self.closed else { return }
                guard let body, body.count == length, self.take(body) else { return self.close() }
                self.read()
            }
        }
    }

    /// False ends the connection: nothing that arrives here should ever be wrong.
    private func take(_ body: Data) -> Bool {
        guard seal.ready else {
            guard let first = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
                  first["v"] as? Int == 1,
                  let id = first["id"] as? String, id.count == 32, id != own, peer == nil || peer == id,
                  let text = first["key"] as? String, let key = Data(base64Encoded: text),
                  (try? seal.agree(with: key)) != nil else { return false }
            peer = id
            onOpen(id)
            return true
        }
        guard let plain = try? seal.open(body), let kind = plain.first else { return false }
        let rest = Data(plain.dropFirst())
        if kind == 1 {
            guard let text = String(data: rest, encoding: .utf8) else { return false }
            onText(text)
            return true
        }
        guard kind == 0, let message = try? JSONSerialization.jsonObject(with: rest) as? [String: Any] else { return false }
        onControl(message)
        return true
    }

    func send(control message: [String: Any]) {
        guard let body = try? JSONSerialization.data(withJSONObject: message) else { return }
        send(kind: 0, body)
    }
    func send(text: String) -> Bool { send(kind: 1, Data(text.utf8)) }

    @discardableResult
    private func send(kind: UInt8, _ body: Data) -> Bool {
        guard !closed, body.count < TapWire.limit - 64, let sealed = try? seal.seal(Data([kind]) + body) else { return false }
        write(sealed)
        return true
    }

    func close() {
        guard !closed else { return }
        closed = true
        connection.cancel()
        onClose()
    }
}
