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

## What each app does

**Donor**: sign in, home (can I donate today, next eligible date, available or paused), the list of
requests, one request (the health gate, then "I can donate"), the journey (rider name and plate, the
arrival code to show at the counter, the rest countdown), and the masked message thread.

**Rider**: sign in, on duty, trips near you (area and distance only, never the address), take a trip,
the checklist (spare helmet, charged phone), the pickup code, both codes on screen, the rest timer,
the way home, the drop-off code.

## Honest limits

- **No push yet.** The app polls every 5 to 8 seconds while it is open. Alerts arriving while the app
  is closed need Firebase Cloud Messaging, which needs a Google project key. The notification
  permission is asked for and the channel is ready; the sender is not written.
- **Cleartext HTTP** to `10.0.2.2` is allowed for the emulator. A real deployment gets https and this
  line comes out of the manifest.
- **No map.** The rider sees distance and the hospital address as text. A map is phase 2.
- Compose is used without a navigation library: the screens are three states in `MainActivity` and a
  pair of composables. That is deliberate at this size, and it is the first thing to change if the
  screen count doubles.
