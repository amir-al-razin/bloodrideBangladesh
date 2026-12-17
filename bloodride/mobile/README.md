# BloodRide apps (Android)

Two installs from one codebase: **a donor app** and **a rider app**. The screen graph is chosen by the
build flavor, so the donor app contains no rider console and the rider app contains no donor requests.
Both talk to the same FastAPI as the website, so there is one account and one set of rules.

```bash
cd bloodride/mobile
./gradlew :app:assembleDonorDebug     # app-donor-debug.apk
./gradlew :app:assembleRiderDebug     # app-rider-debug.apk
adb install -r app/build/outputs/apk/donor/debug/app-donor-debug.apk
adb install -r app/build/outputs/apk/rider/debug/app-rider-debug.apk
```

The apps expect the API on the host machine at `http://10.0.2.2:8000`, which is how the Android
emulator reaches the laptop's loopback. Start it with `cd bloodride && ./run.sh`.

| App | Demo account | Password |
|---|---|---|
| Donor | 01800000001 | bloodride123 |
| Donor (seeded) | 01710000074 | sprint2-login |
| Rider | 01900000001 to 01900000006 | sprint2-login |

## Where the API lives, and why a release says https

`BuildConfig.API_BASE` is a build property, not a constant in a Kotlin file:

```bash
# emulator (the default for a debug build)
./gradlew :app:assembleDonorDebug

# a real phone on the same wifi as the laptop
./gradlew :app:assembleRiderDebug -PAPI_BASE_URL=http://192.168.0.113:8000

# a release build, which must be https
./gradlew :app:assembleDonorRelease -PAPI_BASE_URL=https://api.yourhost.bd
```

- A debug build defaults to `http://10.0.2.2:8000` and allows cleartext, because the emulator and a
  laptop on the wifi are how this is tested. See `app/src/debug/res/xml/network_security_config.xml`.
- A release build defaults to `https://api.bloodride.bd`, and passing an `http://` URL to a release
  task fails the build with a sentence that says so. `app/src/main/res/xml/network_security_config.xml`
  sets `cleartextTrafficPermitted="false"`, and `AndroidManifest.xml` no longer contains
  `android:usesCleartextTraffic`. A fare, a donor's record and a session cookie never travel in the
  open once the app is installed as a release.

## Firebase Cloud Messaging: three steps, whenever the keys arrive

The app builds and ships without Firebase today. While it has no config it polls the API every 15
seconds in the foreground, and that fallback keeps working after Firebase is switched on.

1. Create an Android app in the Firebase console for each application id: `bd.bloodride.app.donor`
   and `bd.bloodride.app.rider`. Download one `google-services.json` that contains both clients (or
   add both applications to one Firebase project).
2. Put the file at `bloodride/mobile/app/google-services.json`. That path is the whole switch: the
   Gradle plugin `com.google.gms.google-services` is applied only when this file exists, so nothing
   else in the build changes.
3. Rebuild and install. On the next sign-in the app obtains the FCM token and calls
   `POST /api/devices/push-token` with `{"platform": "android", "token": "...", "app_flavor":
   "donor"|"rider"}`. Signing out calls `DELETE /api/devices/push-token`, so a shared phone stops
   ringing for the account that left.

`app/google-services.json` is in `.gitignore`. Do not commit real Firebase keys.

Push is drawn on the `bloodride_alerts` channel with high importance and opens the app when tapped.
`data`-only messages are rendered by `BloodRideMessagingService`; the `notification` block is rendered
by the system. Both land on the same channel.

## What each app does

**Donor**: sign in, home (can I donate today, the 90/120-day cooldown in days, a temporary or
permanent deferral in words, next eligible date, available or paused), the list of requests, one
request (blood component and request mode, the health gate, a three-item readiness check, a travel
mode choice, then "I can donate"), the journey (rider name and plate, the donor-only 4-digit
**pickup**, **counter arrival** and **drop-off** code cards that appear only at the moment each is
needed, the live 20-minute rest countdown, the masked thread), the circle tab (join with a `JOIN-...`
invite code, with the server's own `invite_bad` answer when the code is used up), and settings
(limits, phone verification by OTP, password change).

**Rider**: sign in, on duty, trips near you (area and distance only, never the address; split-leg pay
is shown before accepting), take a trip, the pre-pickup checklist (spare helmet, charged phone) which
the database requires before a pickup counts, a 4-digit PIN box for the code the donor reads out
loud, the live 20-minute rest countdown before the return ride unlocks, the drop-off PIN box, the map,
split-leg earnings from the append-only payout ledger, a "Refresh GPS" action when the 300 m/350 m
geofence refuses a confirmation, and account safety (OTP, password change).

## The rule the rider app is built around

The rider's app never receives, stores, or displays `pickup_code`, `arrival_code` or `dropoff_code`.
The server does not send them to any rider endpoint. The only way a rider learns a code is hearing the
donor read four digits out loud, and the only place they go is a numeric input box. A screenshot of a
rider's phone therefore cannot prove a pickup that never happened.

## Honest limits

- **Push depends on the owner's Firebase project.** The wiring is complete and inert; step 1 above is
  the only thing missing. Without it the app polls while it is open, as before.
- **Android does not guarantee a background poll.** A closed app gets nothing until FCM is configured.
- **No map tile provider.** The rider sees distance, the hospital address, and a schematic map. A real
  tile map is phase 2.
- **Phone verification and password change depend on the API.** If a deployment has not switched the
  OTP routes on, the app says so in plain words and changes nothing.
- Compose is used without a navigation library: the screens are three states in `MainActivity` and a
  pair of composables. That is deliberate at this size, and it is the first thing to change if the
  screen count doubles.
