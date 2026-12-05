import Foundation
import UIKit
import Capacitor
import UserNotifications
import CoreLocation
import AVFoundation
import WebKit

/// Custom Capacitor root ViewController registering native SPC plugins for iOS
@objc(SpcBridgeViewController)
public class SpcBridgeViewController: CAPBridgeViewController {
    private let notificationHost = "app.supujacreations.com"
    private var notificationPageObservation: NSKeyValueObservation?
    private var notificationDispatchInProgress = false
    private var notificationDispatchRequested = false

    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(SpcFieldTrackerPlugin())
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handlePendingNotificationRoute),
            name: AppDelegate.notificationRouteEvent,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handlePendingNotificationRoute),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
        notificationPageObservation = webView?.observe(\.isLoading, options: [.new]) { [weak self] _, change in
            if change.newValue == false {
                self?.dispatchPendingNotificationRoute()
            }
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func handlePendingNotificationRoute() {
        dispatchPendingNotificationRoute()
    }

    private func dispatchPendingNotificationRoute() {
        DispatchQueue.main.async { [weak self] in
            guard let self = self,
                  let route = AppDelegate.pendingNotificationRoute,
                  let wv = self.webView else { return }
            guard route.hasPrefix("/"), !route.hasPrefix("//"), !route.contains("\\"),
                  route.rangeOfCharacter(from: .controlCharacters) == nil else {
                AppDelegate.pendingNotificationRoute = nil
                return
            }
            if self.notificationDispatchInProgress {
                self.notificationDispatchRequested = true
                return
            }
            guard !wv.isLoading else { return }

            let origin = "https://\(self.notificationHost)"
            guard self.isNotificationOrigin(wv.url) else {
                self.loadNotificationRoute(route, in: wv)
                return
            }
            guard let data = try? JSONSerialization.data(withJSONObject: [route]),
                  let arrStr = String(data: data, encoding: .utf8) else { return }
            let quoted = String(arrStr.dropFirst().dropLast())
            let js = """
            (() => {
                if (window.location.origin !== '\(origin)' || document.readyState === 'loading') return 'waiting';
                try {
                    window.localStorage.setItem('spc_pending_notification_route', \(quoted));
                    window.dispatchEvent(new CustomEvent('spc_native_route', { detail: { url: \(quoted) } }));
                    return 'stored';
                } catch(e) { return 'unavailable'; }
            })()
            """
            self.notificationDispatchInProgress = true
            wv.evaluateJavaScript(js) { [weak self] result, _ in
                guard let self = self else { return }
                self.notificationDispatchInProgress = false
                let retry = self.notificationDispatchRequested
                self.notificationDispatchRequested = false
                if AppDelegate.pendingNotificationRoute == route {
                    if result as? String == "stored" {
                        AppDelegate.pendingNotificationRoute = nil
                    } else if result as? String == "unavailable" || !wv.isLoading {
                        self.loadNotificationRoute(route, in: wv)
                    }
                }
                if retry {
                    self.dispatchPendingNotificationRoute()
                }
            }
        }
    }

    private func isNotificationOrigin(_ url: URL?) -> Bool {
        guard let url = url else { return false }
        return url.scheme?.lowercased() == "https" && url.host?.lowercased() == notificationHost
            && url.user == nil && (url.port == nil || url.port == 443)
    }

    private func loadNotificationRoute(_ route: String, in webView: WKWebView) {
        guard let url = URL(string: "https://\(notificationHost)\(route)"), isNotificationOrigin(url),
              webView.load(URLRequest(url: url)) != nil else { return }
        if AppDelegate.pendingNotificationRoute == route {
            AppDelegate.pendingNotificationRoute = nil
        }
    }

    override open func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        let versionStr = (Bundle.main.infoDictionary?["CFBundleVersion"] as? String) ?? "1"
        let js = "try { window.localStorage.setItem('spc_ios_version_code', '\(versionStr)'); window.localStorage.setItem('spc_ios_dynamic_perms', '1'); } catch(e){}"
        webView?.evaluateJavaScript(js, completionHandler: nil)
        dispatchPendingNotificationRoute()
    }
}

/// Native iOS implementation matching the web CRM's FieldTracker plugin contract
/// so notifications, on-demand permissions, device health audits, and settings
/// bridges work seamlessly on iPhone / iPad without code branching.
@objc(SpcFieldTrackerPlugin)
public class SpcFieldTrackerPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "SpcFieldTrackerPlugin"
    public let jsName = "FieldTracker"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "showNotification", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCapabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkModulePermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestModulePermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAppSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openLocationSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestBatteryExemption", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startTracking", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopTracking", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "flushNow", returnType: CAPPluginReturnPromise)
    ]

    private static let supportedKeys = [
        "camera",
        "microphone",
        "location",
        "background_location",
        "notifications",
        "storage_media",
        "battery_unrestricted",
        "phone_call",
        "bluetooth"
    ]

    private var locationManager: CLLocationManager?
    private var pendingLocationCall: CAPPluginCall?
    private var pendingLocationKeys: [String] = []
    private var isTrackingActive = false

    private func buildVersionMeta() -> (code: Int, name: String) {
        let info = Bundle.main.infoDictionary
        let buildStr = (info?["CFBundleVersion"] as? String) ?? "1"
        let shortStr = (info?["CFBundleShortVersionString"] as? String) ?? "1.0"
        return (Int(buildStr) ?? 1, "v\(shortStr)")
    }

    private func extractRequestedKeys(_ call: CAPPluginCall) -> [String] {
        let rawArr = call.getArray("permissions", String.self) ?? []
        var unique: [String] = []
        for item in rawArr {
            let clean = item.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            if !clean.isEmpty && !unique.contains(clean) {
                unique.append(clean)
            }
        }
        return unique
    }

    private func snapshotPermissions(_ keys: [String], completion: @escaping (JSObject) -> Void) {
        UNUserNotificationCenter.current().getNotificationSettings { notifSettings in
            DispatchQueue.main.async {
                let locAuth = CLLocationManager().authorizationStatus
                let camAuth = AVCaptureDevice.authorizationStatus(for: .video)
                let micAuth = AVCaptureDevice.authorizationStatus(for: .audio)

                var statuses = JSObject()
                var allGranted = true
                var requiresAppSettings = false

                for key in keys {
                    var granted = true
                    var state = "granted"
                    var canRequestDirectly = false

                    switch key {
                    case "notifications":
                        switch notifSettings.authorizationStatus {
                        case .authorized, .provisional, .ephemeral:
                            granted = true
                            state = "granted"
                        case .notDetermined:
                            granted = false
                            state = "prompt"
                            canRequestDirectly = true
                        default:
                            granted = false
                            state = "permanently_denied"
                            requiresAppSettings = true
                        }
                    case "camera":
                        switch camAuth {
                        case .authorized:
                            granted = true
                            state = "granted"
                        case .notDetermined:
                            granted = false
                            state = "prompt"
                            canRequestDirectly = true
                        default:
                            granted = false
                            state = "permanently_denied"
                            requiresAppSettings = true
                        }
                    case "microphone":
                        switch micAuth {
                        case .authorized:
                            granted = true
                            state = "granted"
                        case .notDetermined:
                            granted = false
                            state = "prompt"
                            canRequestDirectly = true
                        default:
                            granted = false
                            state = "permanently_denied"
                            requiresAppSettings = true
                        }
                    case "location":
                        switch locAuth {
                        case .authorizedAlways, .authorizedWhenInUse:
                            granted = true
                            state = "granted"
                        case .notDetermined:
                            granted = false
                            state = "prompt"
                            canRequestDirectly = true
                        default:
                            granted = false
                            state = "permanently_denied"
                            requiresAppSettings = true
                        }
                    case "background_location":
                        switch locAuth {
                        case .authorizedAlways:
                            granted = true
                            state = "granted"
                        case .authorizedWhenInUse, .notDetermined:
                            granted = false
                            state = "prompt"
                            canRequestDirectly = true
                        default:
                            granted = false
                            state = "permanently_denied"
                            requiresAppSettings = true
                        }
                    default:
                        granted = true
                        state = "granted"
                    }

                    if !granted {
                        allGranted = false
                    }

                    var entry = JSObject()
                    entry["granted"] = granted
                    entry["state"] = state
                    entry["canRequestDirectly"] = canRequestDirectly
                    statuses[key] = entry
                }

                var result = JSObject()
                result["allGranted"] = allGranted
                result["requiresAppSettings"] = requiresAppSettings
                result["statuses"] = statuses
                completion(result)
            }
        }
    }

    @objc public func showNotification(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? "SPC Workspace"
        let message = call.getString("message") ?? ""
        let rawRoute = call.getString("url") ?? call.getString("route") ?? ""
        let cleanRoute = rawRoute.trimmingCharacters(in: .whitespacesAndNewlines)
        let center = UNUserNotificationCenter.current()

        center.getNotificationSettings { settings in
            let dispatchNotif = {
                let content = UNMutableNotificationContent()
                content.title = title
                content.body = message
                content.sound = .default
                if !cleanRoute.isEmpty {
                    content.userInfo = ["url": cleanRoute, "route": cleanRoute]
                }
                let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 0.1, repeats: false)
                let notifId = "spc-\(Int(Date().timeIntervalSince1970 * 1000))"
                let request = UNNotificationRequest(identifier: notifId, content: content, trigger: trigger)
                center.add(request) { err in
                    if let err = err {
                        call.reject("iOS notification failed: \(err.localizedDescription)")
                    } else {
                        call.resolve(["success": true, "id": notifId])
                    }
                }
            }

            if settings.authorizationStatus == .notDetermined {
                center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
                    if granted {
                        dispatchNotif()
                    } else {
                        call.resolve(["success": false, "permissionDenied": true])
                    }
                }
            } else if settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional || settings.authorizationStatus == .ephemeral {
                dispatchNotif()
            } else {
                call.resolve(["success": false, "permissionDenied": true])
            }
        }
    }

    @objc public func getCapabilities(_ call: CAPPluginCall) {
        let meta = buildVersionMeta()
        call.resolve([
            "supportsDynamicPermissions": true,
            "platform": "ios",
            "appVersionCode": meta.code,
            "appVersionName": meta.name,
            "supportedKeys": SpcFieldTrackerPlugin.supportedKeys
        ])
    }

    @objc public func getStatus(_ call: CAPPluginCall) {
        let meta = buildVersionMeta()
        DispatchQueue.global(qos: .userInitiated).async {
            let gpsEnabled = CLLocationManager.locationServicesEnabled()
            UNUserNotificationCenter.current().getNotificationSettings { notifSettings in
                DispatchQueue.main.async {
                    let locAuth = CLLocationManager().authorizationStatus
                    let hasFg = (locAuth == .authorizedAlways || locAuth == .authorizedWhenInUse)
                    let hasBg = (locAuth == .authorizedAlways)
                    let locationMode = !hasFg ? "denied" : (hasBg ? "all_the_time" : "while_using")
                    let notifEnabled = (notifSettings.authorizationStatus == .authorized || notifSettings.authorizationStatus == .provisional || notifSettings.authorizationStatus == .ephemeral)

                    call.resolve([
                        "running": self.isTrackingActive,
                        "pendingCount": 0,
                        "platform": "ios",
                        "hasForegroundLocation": hasFg,
                        "hasBackgroundLocation": hasBg,
                        "locationMode": locationMode,
                        "appVersionCode": meta.code,
                        "appVersionName": meta.name,
                        "osVersion": UIDevice.current.systemVersion,
                        "deviceManufacturer": "Apple",
                        "deviceModel": UIDevice.current.model,
                        "batteryUnrestricted": true,
                        "notificationsEnabled": notifEnabled,
                        "gpsProviderEnabled": gpsEnabled
                    ])
                }
            }
        }
    }

    @objc public func checkModulePermissions(_ call: CAPPluginCall) {
        let keys = extractRequestedKeys(call)
        snapshotPermissions(keys) { snapshot in
            call.resolve(snapshot)
        }
    }

    @objc public func requestModulePermissions(_ call: CAPPluginCall) {
        let keys = extractRequestedKeys(call)
        if keys.isEmpty {
            snapshotPermissions([]) { snap in call.resolve(snap) }
            return
        }

        let group = DispatchGroup()

        if keys.contains("notifications") {
            group.enter()
            UNUserNotificationCenter.current().getNotificationSettings { st in
                if st.authorizationStatus == .notDetermined {
                    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in
                        group.leave()
                    }
                } else {
                    group.leave()
                }
            }
        }

        if keys.contains("camera") && AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined {
            group.enter()
            AVCaptureDevice.requestAccess(for: .video) { _ in group.leave() }
        }

        if keys.contains("microphone") && AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined {
            group.enter()
            AVCaptureDevice.requestAccess(for: .audio) { _ in group.leave() }
        }

        group.notify(queue: .main) {
            let needsLoc = keys.contains("location") || keys.contains("background_location")
            let currentLoc = CLLocationManager().authorizationStatus

            if needsLoc && (currentLoc == .notDetermined || (keys.contains("background_location") && currentLoc == .authorizedWhenInUse)) {
                self.pendingLocationCall = call
                self.pendingLocationKeys = keys
                let mgr = self.locationManager ?? CLLocationManager()
                mgr.delegate = self
                self.locationManager = mgr
                if currentLoc == .notDetermined && !keys.contains("background_location") {
                    mgr.requestWhenInUseAuthorization()
                } else if currentLoc == .authorizedWhenInUse {
                    mgr.requestAlwaysAuthorization()
                } else {
                    mgr.requestWhenInUseAuthorization()
                }
                return
            }

            self.snapshotPermissions(keys) { snapshot in
                call.resolve(snapshot)
            }
        }
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard let call = pendingLocationCall else { return }
        let keys = pendingLocationKeys
        let status = manager.authorizationStatus
        if status == .notDetermined { return }

        if keys.contains("background_location") && status == .authorizedWhenInUse {
            manager.requestAlwaysAuthorization()
            return
        }

        pendingLocationCall = nil
        pendingLocationKeys = []
        snapshotPermissions(keys) { snapshot in
            call.resolve(snapshot)
        }
    }

    @objc public func openAppSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString), UIApplication.shared.canOpenURL(url) {
                UIApplication.shared.open(url, options: [:]) { ok in
                    call.resolve(["opened": ok])
                }
            } else {
                call.resolve(["opened": false])
            }
        }
    }

    @objc public func openLocationSettings(_ call: CAPPluginCall) {
        openAppSettings(call)
    }

    @objc public func requestBatteryExemption(_ call: CAPPluginCall) {
        call.resolve(["alreadyUnrestricted": true, "opened": false, "batteryUnrestricted": true])
    }

    @objc public func startTracking(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.isTrackingActive = true
            let mgr = self.locationManager ?? CLLocationManager()
            mgr.delegate = self
            self.locationManager = mgr
            if mgr.authorizationStatus == .notDetermined {
                mgr.requestWhenInUseAuthorization()
            }
            call.resolve(["started": true, "running": true])
        }
    }

    @objc public func stopTracking(_ call: CAPPluginCall) {
        isTrackingActive = false
        call.resolve(["stopped": true])
    }

    @objc public func flushNow(_ call: CAPPluginCall) {
        call.resolve(["triggered": true])
    }
}
