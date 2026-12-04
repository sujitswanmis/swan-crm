import UIKit
import Capacitor
import UserNotifications

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {

    static let notificationRouteEvent = Notification.Name("SpcIosNotificationRouteEvent")
    static var pendingNotificationRoute: String?

    var window: UIWindow?
    private var bgTaskId: UIBackgroundTaskIdentifier = .invalid

    static func sanitizeRoute(_ raw: String?) -> String? {
        guard let raw = raw else { return nil }
        let clean = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.isEmpty { return nil }
        if clean.hasPrefix("https://app.supujacreations.com"),
           let comps = URLComponents(string: clean) {
            let path = comps.path.isEmpty ? "/home" : comps.path
            if let q = comps.percentEncodedQuery, !q.isEmpty {
                return "\(path)?\(q)"
            }
            return path
        }
        if clean.hasPrefix("/") && !clean.hasPrefix("//") {
            return clean
        }
        return nil
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        if #available(iOS 14.0, *) {
            completionHandler([.banner, .list, .sound, .badge])
        } else {
            completionHandler([.alert, .sound, .badge])
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        let raw = (info["url"] as? String) ?? (info["route"] as? String) ?? (info["spc_route"] as? String)
        if let safeRoute = AppDelegate.sanitizeRoute(raw) {
            AppDelegate.pendingNotificationRoute = safeRoute
            NotificationCenter.default.post(
                name: AppDelegate.notificationRouteEvent,
                object: nil,
                userInfo: ["url": safeRoute]
            )
        }
        completionHandler()
    }

    func applicationWillResignActive(_ application: UIApplication) {
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        if bgTaskId != .invalid {
            application.endBackgroundTask(bgTaskId)
            bgTaskId = .invalid
        }
        bgTaskId = application.beginBackgroundTask(withName: "SpcPushSyncGrace") { [weak self] in
            guard let self = self else { return }
            if self.bgTaskId != .invalid {
                application.endBackgroundTask(self.bgTaskId)
                self.bgTaskId = .invalid
            }
        }
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        if bgTaskId != .invalid {
            application.endBackgroundTask(bgTaskId)
            bgTaskId = .invalid
        }
    }

    func applicationWillTerminate(_ application: UIApplication) {
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}
