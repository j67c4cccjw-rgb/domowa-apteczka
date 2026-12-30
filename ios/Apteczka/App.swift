import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var cover: UIView?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: scene)
        w.backgroundColor = WebController.tlo
        w.rootViewController = WebController()
        w.makeKeyAndVisible()
        window = w
    }

    // Lista leków nie jest widoczna na podglądzie w przełączniku aplikacji
    func sceneDidEnterBackground(_ scene: UIScene) {
        guard let window, cover == nil else { return }
        let v = UIView(frame: window.bounds)
        v.backgroundColor = WebController.tlo
        v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(v)
        cover = v
    }
    func sceneWillEnterForeground(_ scene: UIScene) { cover?.removeFromSuperview(); cover = nil }
}
