import CryptoKit
import Foundation
import Network

// Runs on a Mac: scripts/test-tap.sh. The link tests use the real network stack
// (Bonjour, TCP), with several “phones” in this one process.

var passed = 0, failed = 0
func expect(_ ok: @autoclosure () throws -> Bool, _ what: @autoclosure () -> String, line: Int = #line) {
    if (try? ok()) == true { passed += 1 } else { failed += 1; print("  ✗ line \(line): \(what())") }
}
func throwsError(_ body: () throws -> Void) -> Bool { do { try body(); return false } catch { return true } }
func test(_ name: String, _ body: () throws -> Void) {
    let before = failed, start = Date()
    do { try body() } catch { failed += 1; print("  ✗ \(error)") }
    print((failed == before ? "✓ " : "✗ ") + name + String(format: "  (%.2f s)", Date().timeIntervalSince(start)))
}
@discardableResult
func wait(_ seconds: TimeInterval, until done: () -> Bool) -> Bool {
    let end = Date().addingTimeInterval(seconds)
    while !done() && Date() < end { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
    return done()
}

/// Not the app's own, so phones and simulators nearby don't join in.
let quiet = "_mst\(Int.random(in: 10_000...99_999))._tcp"

final class Phone {
    let link: TapLink
    var joined: [String: String] = [:], left: [String] = [], texts: [(String, String)] = [], controls: [(String, [String: Any])] = []
    var problems: [TapLink.Problem] = []
    init(_ name: String, service: String = quiet) {
        link = TapLink(hello: ["name": name], service: service)
        link.onJoin = { [unowned self] in self.joined[$0] = $1["name"] as? String }
        link.onLeave = { [unowned self] in self.joined[$0] = nil; self.left.append($0) }
        link.onMessage = { [unowned self] in self.texts.append(($0, $1)) }
        link.onControl = { [unowned self] in self.controls.append(($0, $1)) }
        link.onProblem = { [unowned self] in self.problems.append($0) }
    }
}

test("lengths: only sensible ones are accepted") {
    expect(TapWire.length(TapWire.frame(Data(count: 300)).prefix(4)) == 300, "round trip")
    expect(TapWire.length(Data([0, 0, 0, 0])) == nil, "empty")
    expect(TapWire.length(Data([0xff, 0xff, 0xff, 0xff])) == nil, "4 GB")
    expect(TapWire.length(Data([0, 1])) == nil, "cut short")
}

test("sealing: both ways, in order, and nothing else") {
    var a = TapSeal(), b = TapSeal(), c = TapSeal()
    expect(throwsError { _ = try a.seal(Data("x".utf8)) }, "no key yet")
    try a.agree(with: b.publicKey)
    try b.agree(with: a.publicKey)
    try c.agree(with: a.publicKey)
    let one = try a.seal(Data("空闲时间".utf8)), two = try a.seal(Data("two".utf8))
    expect(!one.contains(Data("空闲".utf8)), "not readable on the way")
    expect(throwsError { _ = try c.open(one) }, "a third phone can’t read it")
    expect(throwsError { _ = try b.open(two) }, "out of order")
    expect(try String(data: b.open(one), encoding: .utf8) == "空闲时间", "first")
    expect(throwsError { _ = try b.open(one) }, "repeated")
    var bad = two; bad[bad.startIndex] ^= 1
    expect(throwsError { _ = try b.open(bad) }, "changed")
    expect(try b.open(two) == Data("two".utf8), "second")
    expect(throwsError { _ = try a.open(one) }, "sent back to its sender")
    expect(try a.open(b.seal(Data("back".utf8))) == Data("back".utf8), "other way")
    var d = TapSeal()
    expect(throwsError { try d.agree(with: d.publicKey) }, "own key")
    expect(throwsError { try d.agree(with: Data(count: 32)) }, "a key that gives everyone the same secret")
    expect(throwsError { try d.agree(with: Data(count: 5)) }, "not a key")
}

test("distance: close twice in a row, once per meeting") {
    var m = TapMatcher()
    expect(!m.measured(1.2, from: "a", at: 0), "far")
    expect(!m.measured(0.1, from: "a", at: 0.1), "one close reading may be wrong")
    expect(!m.measured(0.9, from: "a", at: 0.2), "it was")
    expect(!m.measured(0.1, from: "a", at: 0.3), "first")
    expect(m.measured(0.08, from: "a", at: 0.4), "second: met")
    expect(!m.measured(0.05, from: "a", at: 0.5), "still together")
    expect(!m.measured(0.3, from: "a", at: 0.6), "a little apart")
    expect(!m.measured(0.1, from: "a", at: 0.7) && !m.measured(0.1, from: "a", at: 0.8), "not again yet")
    expect(!m.measured(0.6, from: "a", at: 0.9), "apart")
    expect(!m.measured(0.1, from: "a", at: 1.0) && m.measured(0.1, from: "a", at: 1.1), "met again")
    expect(!m.measured(.nan, from: "b", at: 1) && !m.measured(-1, from: "b", at: 1), "nonsense")
    expect(!m.measured(0.1, from: "c", at: 2) && !m.measured(0.1, from: "c", at: 5), "two readings long apart don’t add up")
}

test("knock: felt by both at once") {
    var m = TapMatcher()
    m.knocked(at: 10)
    expect(m.settle(at: 10.3) == .none, "only this phone")
    m.knocked("a", at: 10.2)
    expect(m.settle(at: 10.4) == .peer("a", near: false), "both")
    expect(m.settle(at: 10.5) == .none, "used up")
    m.knocked("a", at: 20)
    m.knocked(at: 21)
    expect(m.settle(at: 21.2) == .none, "a second apart")
    m.knocked(at: 30); m.knocked("a", at: 30.1); m.knocked("b", at: 30.2)
    expect(m.settle(at: 30.4) == .crowded, "three phones at once")
    expect(m.settle(at: 30.5) == .none, "and it is over")
    _ = m.measured(2.5, from: "b", at: 40)
    m.knocked(at: 40.1); m.knocked("a", at: 40.1); m.knocked("b", at: 40.1)
    expect(m.settle(at: 40.3) == .peer("a", near: false), "the one across the room doesn’t count")
    _ = m.measured(0.1, from: "a", at: 40.5)
    expect(m.measured(0.1, from: "a", at: 40.6), "a knock doesn’t keep the distance from settling it")
    _ = m.measured(0.3, from: "c", at: 50)
    m.knocked(at: 50.1); m.knocked("c", at: 50.1)
    expect(m.settle(at: 50.3) == .peer("c", near: true), "knocked, and measurably here")
}

test("the other phone says so: believed only with a sign of it here") {
    var m = TapMatcher()
    expect(!m.confirms("a", at: 0), "nothing noticed")
    _ = m.measured(0.3, from: "a", at: 1)
    expect(m.confirms("a", at: 1.2), "near enough")
    expect(!m.confirms("a", at: 1.3), "once")
    _ = m.measured(3, from: "b", at: 2)
    m.knocked(at: 2)
    expect(!m.confirms("b", at: 2.1), "knocked, but measurably far away")
    expect(!m.confirms("c", at: 2.1), "a jolt here doesn’t make a stranger’s claim true")
    _ = m.measured(0.2, from: "d", at: 3)
    expect(!m.confirms("d", at: 9), "long ago")
}

test("two phones find each other and talk") {
    let a = Phone("小林"), b = Phone("Ana")
    a.link.start(); b.link.start()
    expect(wait(8) { a.joined.count == 1 && b.joined.count == 1 }, "found")
    expect(a.joined[b.link.id] == "Ana" && b.joined[a.link.id] == "小林", "names")
    for n in 0..<100 { a.link.send("a\(n)", to: b.link.id); b.link.send("b\(n)", to: a.link.id) }
    let long = String(repeating: "会", count: 15_000)
    expect(a.link.send(long, to: b.link.id), "long one leaves")
    expect(!a.link.send(String(repeating: "x", count: 50_000), to: b.link.id), "too long")
    a.link.send(control: ["c": "bump"], to: b.link.id)
    expect(wait(5) { b.texts.count == 101 && a.texts.count == 100 && b.controls.count == 1 }, "all arrive")
    expect(b.texts.prefix(100).map(\.1) == (0..<100).map { "a\($0)" } && b.texts.last?.1 == long, "in order")
    expect(!a.link.send("x", to: "nobody"), "nobody there")
    b.link.stop()
    expect(wait(5) { a.joined.isEmpty && a.left == [b.link.id] }, "leaving is noticed")
    a.link.stop()
}

test("a phone that won’t stop talking is cut off") {
    var budget = TapBudget(10, perSecond: 2)
    expect((0..<10).allSatisfy { _ in budget.spend(1, at: 5) } && !budget.spend(1, at: 5), "used up")
    expect(budget.spend(2, at: 6) && !budget.spend(1, at: 6), "comes back with time")
    expect(budget.spend(10, at: 99) && !budget.spend(1, at: 99), "never more than the most")
    let a = Phone("A"), b = Phone("B")
    a.link.start(); b.link.start()
    expect(wait(8) { a.joined.count == 1 && b.joined.count == 1 }, "found")
    for _ in 0..<20 { a.link.send(String(repeating: "x", count: 40_000), to: b.link.id) }
    expect(wait(5) { b.left.count == 1 }, "the line is cut")
    expect(b.texts.count <= 5, "after a few: \(b.texts.count)")
    a.link.stop(); b.link.stop()
}

test("five phones in one room") {
    let phones = (1...5).map { Phone("P\($0)") }
    phones.forEach { $0.link.start() }
    expect(wait(10) { phones.allSatisfy { $0.joined.count == 4 } }, "everyone sees everyone: \(phones.map { $0.joined.count })")
    phones[0].link.send("only you", to: phones[3].link.id)
    expect(wait(3) { phones[3].texts.count == 1 }, "arrives")
    wait(0.3) { false }
    expect(phones.filter { !$0.texts.isEmpty }.count == 1, "nobody else gets it")
    phones[0].link.keep(only: phones[3].link.id)
    expect(wait(5) { phones[0].joined.count == 1 && phones[1].joined.count == 3 }, "the others are let go")
    wait(1.5) { false }
    expect(phones[1].joined.count == 3 && phones[0].joined.count == 1, "and stay away")
    expect(phones[0].link.send("still here", to: phones[3].link.id) && wait(3) { phones[3].texts.count == 2 }, "the line stays")
    phones.forEach { $0.link.stop() }
    wait(0.5) { false }
}

test("coming back after leaving") {
    let a = Phone("A"), b = Phone("B")
    a.link.start(); b.link.start()
    expect(wait(8) { a.joined.count == 1 && b.joined.count == 1 }, "found")
    b.link.stop()
    expect(wait(5) { a.joined.isEmpty }, "gone")
    let again = Phone("B")
    again.link.start()
    expect(wait(8) { a.joined.count == 1 && again.joined.count == 1 }, "found again")
    b.link.start()
    expect(wait(8) { a.joined.count == 2 }, "the first one too")
    [a, b, again].forEach { $0.link.stop() }
}

test("strangers who send nonsense are let go, and nobody else notices") {
    let a = Phone("A"), b = Phone("B")
    a.link.start(); b.link.start()
    expect(wait(8) { a.joined.count == 1 && b.joined.count == 1 && a.link.port != nil }, "found")
    func knock(_ bytes: Data) -> Bool {
        let c = NWConnection(host: "127.0.0.1", port: a.link.port!, using: .tcp)
        var over = false
        func read() {
            c.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, end, error in
                if end || error != nil { over = true } else { read() }
            }
        }
        c.start(queue: .main)
        c.send(content: bytes, completion: .contentProcessed { _ in })
        read()
        let done = wait(4) { over }
        c.cancel()
        return done
    }
    func first(_ o: [String: Any]) -> Data { TapWire.frame(try! JSONSerialization.data(withJSONObject: o)) }
    let key = Curve25519.KeyAgreement.PrivateKey().publicKey.rawRepresentation.base64EncodedString()
    let id = String(repeating: "a", count: 32)
    expect(knock(Data("GET / HTTP/1.1\r\n\r\n".utf8)), "a browser")
    expect(knock(Data([0xff, 0xff, 0xff, 0xff])), "a huge length")
    expect(knock(TapWire.frame(Data("[1,2]".utf8))), "not an introduction")
    expect(knock(first(["v": 1, "id": id, "key": "AAAA"])), "a bad key")
    expect(knock(first(["v": 2, "id": id, "key": key])), "another version")
    expect(knock(first(["v": 1, "id": a.link.id, "key": key])), "pretending to be this phone")
    expect(knock(first(["v": 1, "id": id, "key": key]) + TapWire.frame(Data("{\"c\":\"hello\"}".utf8))), "unsealed after the key")
    expect(a.joined.count == 1 && a.left.isEmpty && a.link.send("ok", to: b.link.id) && wait(3) { b.texts.count == 1 }, "B is still there")
    a.link.stop(); b.link.stop()
}

/// Two phones that meet, part and meet again. Each lane has a service of its own, so several can run at once.
final class Lane {
    let service: String
    var left: Int, pair: (Phone, Phone)?, start = Date(), slowest = 0.0, misses = 0
    init(_ n: Int, rounds: Int) { service = "_meetspan-tap-\(n)._tcp"; left = rounds }
    /// True once all rounds are over.
    func step() -> Bool {
        guard let (a, b) = pair else {
            guard left > 0 else { return true }
            let next = (Phone("A", service: service), Phone("B", service: service))
            pair = next
            start = Date()
            next.0.link.start(); next.1.link.start()
            return false
        }
        let took = Date().timeIntervalSince(start)
        let met = a.joined[b.link.id] != nil && b.joined[a.link.id] != nil
        guard met || took > 8 else { return false }
        if !met { misses += 1 }
        slowest = max(slowest, took)
        a.link.stop(); b.link.stop()
        pair = nil
        left -= 1
        return false
    }
}

test("meeting again and again: 20 rounds in 4 lanes") {
    let lanes = (1...4).map { Lane($0, rounds: 5) }
    expect(wait(45) { lanes.map { $0.step() }.allSatisfy { $0 } }, "all rounds end")
    expect(lanes.allSatisfy { $0.misses == 0 }, "misses: \(lanes.map(\.misses))")
    print(String(format: "  slowest: %.2f s", lanes.map(\.slowest).max()!))
}

print("\(passed) checks passed, \(failed) failed")
exit(failed == 0 ? 0 : 1)
