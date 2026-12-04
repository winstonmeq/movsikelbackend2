# Required Android updates

The passenger and driver apps now check public `GET /api/app-version?app=passenger|driver` before opening their normal UI, on foreground resume, and once per foreground minute. The installed Android versionCode comes from package_info_plus, not a hard-coded version string. The minimum is the integer after `+` in pubspec.yaml (e.g. `0.2.6+6` means build 6).

Initial backend defaults are disabled:

```dotenv
PASSENGER_MIN_BUILD=0
DRIVER_MIN_BUILD=0
```

First publish the mobile release containing app_update_gate.dart. Only installations that have this code can display the required-update screen. Older releases without the checker cannot be made to display this UI remotely. This is a compatibility/UI mechanism, not a server authorization or anti-tampering control.

For a future release:
1. Increment versionCode beyond the highest build already uploaded to Play Console. Build on the production laptop using the existing production signing configuration and Maps keys.
2. Publish and verify that the new release is available to ALL affected users (countries, tracks, compatible devices). Do not raise the minimum during staged rollout or while review is pending.
3. Set the relevant `PASSENGER_MIN_BUILD` or `DRIVER_MIN_BUILD` to the released build number in the VPS environment. Restart existing backend workers with updated environment; no mobile code edit is needed to raise the minimum.
4. Test with one older and one current build. The old build shows Update required with a fixed official Google Play link and Check again. It cannot skip the screen. Updating is still performed by Google Play, not silently by this app.
5. To undo accidental enforcement, set the minimum to 0 and restart. Devices recover when their next successful version check receives the lower value.

The gate defers enforcement during active rides, including pending passenger requests, then checks again each minute. If active-ride status cannot be checked, enforcement is deferred until connectivity returns. On driver blocking, its UI is disposed, foreground location service stopped and an offline request attempted. Server presence TTL remains the fallback if offline reporting fails.

On version-service failure, apps retain the last successfully cached minimum. If there is no cached policy, they permit access rather than locking all users out during an outage. A cached required update remains blocked unless an active ride is detected or its state cannot be verified. Device storage/package read failure retains an existing block. iOS/web are not covered by this Android gate.

Copy `lib/`, `pubspec.yaml`, and `pubspec.lock` to the matching production mobile project, preserving production values in lib/config.dart. Run flutter pub get, flutter analyze and flutter build appbundle --release. package_info_plus is the new dependency. Do not copy local keystores or replace android/google-services settings.
