import { adoptSceneLifecycle, withSceneManifest } from "../plugins/with-scene-lifecycle";

// The didFinishLaunching shape of Expo's SDK 57 AppDelegate.swift template.
const TEMPLATE = `@main
class AppDelegate: ExpoAppDelegate {
  var window: UIWindow?
  var reactNativeFactory: RCTReactNativeFactory?

  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    reactNativeFactory = factory

#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`;

describe("with-scene-lifecycle", () => {
  it("declares a single non-multiple scene backed by the app's SceneDelegate", () => {
    const plist = withSceneManifest({ CFBundleName: "Storelah" });
    expect(plist.CFBundleName).toBe("Storelah");
    expect(plist.UIApplicationSceneManifest).toEqual({
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: "Default Configuration",
            UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).SceneDelegate",
          },
        ],
      },
    });
  });

  it("makes the AppDelegate a factory provider that no longer creates the window", () => {
    const result = adoptSceneLifecycle(TEMPLATE);
    expect(result).toContain("class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {");
    expect(result).toContain("reactNativeFactory = factory");
    expect(result).not.toContain("UIWindow(frame:");
    expect(result).not.toContain("startReactNative");
    expect(adoptSceneLifecycle(result)).toBe(result);
  });

  it("fails loudly when the template changes", () => {
    expect(() => adoptSceneLifecycle(TEMPLATE.replace("UIScreen.main.bounds", ".zero"))).toThrow(
      /no longer matches the Expo template/,
    );
  });
});
