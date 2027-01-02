import SwiftUI
import Capacitor
import MapKit

/// Choosing a time zone: the system's own list, search field and sheet.
/// iOS has no public time zone picker, so the rows come from the web code,
/// which already knows each zone's names, offset and current time
/// (src/ios/ZoneField.tsx). Cities it doesn't know are looked up with Apple
/// Maps, which needs no location permission.
@objc(MeetSpanZonePlugin)
public class MeetSpanZonePlugin: CAPPlugin, CAPBridgedPlugin, UIAdaptivePresentationControllerDelegate {
    public let identifier = "MeetSpanZonePlugin"
    public let jsName = "MeetSpanZone"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "places", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise)
    ]
    private var pending: CAPPluginCall?
    private var list: ZoneList?
    private weak var sheet: UIViewController?
    private var finder: PlaceFinder?

    /// Opens the sheet. Resolves with the zone that was picked, or with none when it was closed.
    @objc func open(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.pending == nil, let host = self.bridge?.viewController, host.presentedViewController == nil else {
                call.reject("busy")
                return
            }
            guard let words = try? call.decode(ZoneWords.self) else { call.reject("invalid"); return }
            let list = ZoneList(words: words)
            list.typed = { [weak self] text in self?.notifyListeners("query", data: ["text": text]) }
            list.picked = { [weak self] zone in self?.close(zone: zone) }
            let sheet = UIHostingController(rootView: ZoneSheet(list: list))
            sheet.modalPresentationStyle = .formSheet
            sheet.sheetPresentationController?.prefersGrabberVisible = true
            sheet.presentationController?.delegate = self
            self.list = list
            self.sheet = sheet
            self.pending = call
            host.present(sheet, animated: true)
        }
    }

    /// The rows for what is typed now.
    @objc func show(_ call: CAPPluginCall) {
        guard let rows = try? call.decode(ZoneRows.self) else { call.reject("invalid"); return }
        DispatchQueue.main.async {
            self.list?.take(rows)
            call.resolve()
        }
    }

    /// Cities and regions matching the text, each with its time zone.
    @objc func places(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        Task { @MainActor in
            let finder = self.finder ?? PlaceFinder()
            self.finder = finder
            let found = await finder.find(text)
            call.resolve(["places": found.map { ["name": $0.name, "detail": $0.detail, "tz": $0.zone] }])
        }
    }

    /// The page that asked is gone.
    @objc func close(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.pending != nil { self.close(zone: nil) }
            call.resolve()
        }
    }

    public func presentationControllerDidDismiss(_ controller: UIPresentationController) { finish(nil) }

    private func close(zone: String?) {
        sheet?.dismiss(animated: true)
        finish(zone)
    }
    private func finish(_ zone: String?) {
        guard let call = pending else { return }
        pending = nil
        list = nil
        finder = nil
        call.resolve(zone.map { ["tz": $0] } ?? [:])
    }
}

/// The app can be set to another language than the phone, so its words come along.
struct ZoneWords: Decodable {
    let title: String
    let close: String
    let prompt: String
    let none: String
    let loading: String
    /// Red, green and blue, 0 to 255.
    let tint: [Double]
}
struct ZoneRow: Decodable, Identifiable {
    let id: String
    let tz: String
    let name: String
    let detail: String
    let time: String
    let selected: Bool
}
struct ZoneSection: Decodable, Identifiable {
    let id: String
    let title: String
    let rows: [ZoneRow]
}
struct ZoneRows: Decodable {
    /// What was typed when these were worked out.
    let text: String
    let ready: Bool
    let sections: [ZoneSection]
}

@MainActor
final class ZoneList: ObservableObject {
    let words: ZoneWords
    var typed: (String) -> Void = { _ in }
    var picked: (String?) -> Void = { _ in }
    @Published var text = "" {
        didSet { if text != oldValue { typed(text) } }
    }
    @Published private(set) var sections: [ZoneSection] = []
    @Published private(set) var ready = false
    /// Goes up when the rows belong to another search, so the list starts at its top.
    @Published private(set) var search = 0
    private var shown = ""

    init(words: ZoneWords) { self.words = words }

    func take(_ rows: ZoneRows) {
        // An answer to something typed earlier would flash by.
        guard rows.text == text else { return }
        sections = rows.sections
        ready = rows.ready
        if rows.text != shown {
            shown = rows.text
            search += 1
        }
    }
    var first: ZoneRow? { sections.first { !$0.rows.isEmpty }?.rows.first }
}

private struct ZoneSheet: View {
    @ObservedObject var list: ZoneList

    private var tint: Color {
        let rgb = list.words.tint
        guard rgb.count >= 3 else { return .accentColor }
        return Color(red: rgb[0] / 255, green: rgb[1] / 255, blue: rgb[2] / 255)
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { scroll in
                List {
                    ForEach(list.sections) { section in
                        Section {
                            ForEach(section.rows) { row in
                                Button { list.picked(row.tz) } label: { ZoneLine(row: row, tint: tint) }
                                    .accessibilityAddTraits(row.selected ? .isSelected : [])
                            }
                        } header: {
                            if !section.title.isEmpty { Text(section.title) }
                        }
                    }
                }
                .listStyle(.insetGrouped)
                // An empty list would turn plain white.
                .scrollContentBackground(.hidden)
                .background(Color(.systemGroupedBackground))
                .scrollDismissesKeyboard(.immediately)
                .overlay { if list.first == nil { empty } }
                .onChange(of: list.search) { _ in
                    if let first = list.first { scroll.scrollTo(first.id, anchor: .bottom) }
                }
            }
            .navigationTitle(list.words.title)
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $list.text, placement: .navigationBarDrawer(displayMode: .always), prompt: list.words.prompt)
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .onSubmit(of: .search) {
                if !list.text.trimmingCharacters(in: .whitespaces).isEmpty, let first = list.first { list.picked(first.tz) }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { list.picked(nil) } label: { Image(systemName: "xmark").foregroundStyle(Color.primary) }
                        .accessibilityLabel(list.words.close)
                }
            }
        }
        .tint(tint)
    }

    @ViewBuilder private var empty: some View {
        if list.ready {
            VStack(spacing: 12) {
                Image(systemName: "magnifyingglass").font(.largeTitle).foregroundStyle(.tertiary)
                Text(list.words.none).foregroundStyle(.secondary)
            }
            .accessibilityElement(children: .combine)
        } else {
            ProgressView().accessibilityLabel(list.words.loading)
        }
    }
}

private struct ZoneLine: View {
    let row: ZoneRow
    let tint: Color
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        HStack(spacing: 12) {
            if size.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 4) { names; time }
                Spacer(minLength: 0)
            } else {
                names
                Spacer(minLength: 0)
                time
            }
            if row.selected { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(tint) }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
    private var names: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(row.name).foregroundStyle(Color.primary)
            Text(row.detail).font(.subheadline).foregroundStyle(Color.secondary)
        }
    }
    private var time: some View {
        Text(row.time).monospacedDigit().foregroundStyle(Color.secondary)
    }
}

/// Apple's suggestions while typing, then the time zone of the first few.
@MainActor
final class PlaceFinder: NSObject, MKLocalSearchCompleterDelegate {
    struct Place { let name: String; let detail: String; let zone: String }
    private let completer = MKLocalSearchCompleter()
    private var waiting: CheckedContinuation<[MKLocalSearchCompletion], Never>?
    private var turn = 0

    override init() {
        super.init()
        completer.delegate = self
        completer.resultTypes = .address
        completer.region = MKCoordinateRegion(.world)
        if #available(iOS 18.0, *) {
            completer.addressFilter = MKAddressFilter(including: [.locality, .subLocality, .administrativeArea])
        }
    }

    func find(_ text: String) async -> [Place] {
        turn += 1
        let mine = turn
        answer([])
        let hits = await withCheckedContinuation { (next: CheckedContinuation<[MKLocalSearchCompletion], Never>) in
            waiting = next
            completer.queryFragment = text
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
                if self?.turn == mine { self?.answer([]) }
            }
        }
        guard mine == turn, !hits.isEmpty else { return [] }
        // A whole country can span several zones, so Apple's one answer for it would mislead.
        let asked = hits.filter { !$0.subtitle.isEmpty || $0.title.contains(",") || $0.title.contains("，") }.prefix(5).map { hit -> (name: String, detail: String, search: MKLocalSearch) in
            let request = MKLocalSearch.Request(completion: hit)
            request.resultTypes = .address
            return (hit.title, hit.subtitle, MKLocalSearch(request: request))
        }
        let lookups = asked.map { place in
            Task { @MainActor in (try? await place.search.start())?.mapItems.first?.timeZone?.identifier }
        }
        var found: [Place] = []
        for (place, lookup) in zip(asked, lookups) {
            if let zone = await lookup.value { found.append(Place(name: place.name, detail: place.detail, zone: zone)) }
        }
        return mine == turn ? found : []
    }

    private func answer(_ hits: [MKLocalSearchCompletion]) {
        let next = waiting
        waiting = nil
        next?.resume(returning: hits)
    }
    nonisolated func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        MainActor.assumeIsolated { answer(completer.results) }
    }
    nonisolated func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
        MainActor.assumeIsolated { answer([]) }
    }
}
