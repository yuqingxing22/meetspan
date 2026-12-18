import SwiftUI
import Capacitor
import EventKit
import EventKitUI

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        MeetSpanViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// The web view's controller, plus MeetSpan's own native plugin.
class MeetSpanViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(MeetSpanCalendarPlugin())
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

    private let store = EKEventStore()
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
