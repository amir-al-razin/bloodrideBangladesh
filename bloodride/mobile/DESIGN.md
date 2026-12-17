# BloodRide Android: Pure Tonal Sora

The Donor and Rider apps use the same approved design system as the website and the PWA:
**Pure Tonal Sora** (`S2` palette, `B1` surface-aware buttons, `P1` fitted form controls).
`app/src/main/java/bd/bloodride/app/ui/Design.kt` is the only place tokens live. A screen that
invents a colour, a border, or a button shape is a bug, not a variation.

## Palette

| Token | Value | Used for |
| --- | --- | --- |
| `Paper` | `#FFFFFF` | screen canvas, top bar, status and navigation bars |
| `Stone` | `#F2F4F7` | tonal card, KPI tile, pill tab track |
| `InputBg` | `#EEF0F5` | text fields, steppers, segmented tracks, unselected capsules |
| `SecondaryCanvas` | `#E6EBF2` | secondary pill sitting straight on white |
| `Obsidian` | `#0A0D12` | primary ink, solid focal card, active pill |
| `ObsidianElevated` | `#1E2636` | pressed or elevated ink |
| `InkSoft` | `#28303F` | strong secondary copy on a tinted card |
| `DarkMuted` | `#B4BDD0` | secondary copy inside an obsidian card |
| `Muted` | `#525B6C` | secondary copy on white, stone and input fills |
| `Hairline` | `#E2E6EE` | list separators only, never a card outline |
| `Crimson` | `#BE123C` | the one affirmative action, donor emphasis |
| `CrimsonPressed` | `#9F1239` | pressed crimson, strong error copy |
| `CrimsonSoft` | `#FFE4E8` | error and donor tint |
| `Emerald` | `#13793B` | available, saved, rest finished |
| `EmeraldSoft` | `#DCFCE7` | positive tonal fill |
| `EmeraldOnDark` | `#6EE7B7` | positive text on obsidian |
| `Ochre` | `#B45309` | temporary deferral, warning |
| `OchreSoft` | `#FEF3C7` | warning tonal fill |
| `OchreOnDark` | `#FCD34D` | warning text on obsidian |
| `Cobalt` | `#1D4ED8`, `CobaltSoft` `#DBEAFE`, `CobaltOnDark` `#93C5FD` | rider and informational emphasis |

Zero card borders. A card is a flat tonal fill with `14.dp` corners, no tonal elevation and no
shadow. Inputs are `12.dp` with no unfocused outline; focus is a `2.dp` obsidian ring.

## Typography

Four OFL families are bundled in `app/src/main/res/font` (licences in
`app/src/main/assets/fonts/OFL.txt`), so an offline emulator and a release build render the same
type without Google Play Services. `Design.kt` falls back to `FontFamily.SansSerif` and
`FontFamily.Monospace` if a resource is ever missing.

- **Sora** `600` / `700` - headings: `28.sp` page hero, `22.sp` screen title, `17.sp` card title.
  Never the old `40.sp+` shouting blocks.
- **DM Sans** `400` / `500` / `600` / `700` - body, buttons, labels, inputs. `12.sp` is the floor.
- **Hind Siliguri** `400` / `500` / `600` / `700` - the Bangla interface. Every Bengali heading,
  label, button and paragraph sets in it, at the same sizes as English, with `lineHeight >= 1.3x`
  so the vowel signs `ি ী ু ূ ঁ` never clip inside a `B1` pill or the 64dp bottom bar.
- **IBM Plex Mono** `500` / `600` / `700` - every number that must not dance: 4-digit PIN readouts
  and inputs, the 20-minute countdown, distances, fares, payout amounts, and blood groups (`O+`,
  `AB-`). `MonoNumeric` sets `fontFeatureSettings = "tnum"`. This family never follows the language.

## Bangla / English parity

`Lang.kt` holds one choice (`AppLang.EN` / `AppLang.BN`) in `SharedPreferences` (`bloodride_prefs`,
key `lang`), and `MainActivity` provides it through `LocalAppLang` / `LocalSetAppLang` before the
first frame. `Labels.kt` carries the whole dictionary as a pure `K -> (English, Bangla)` map, so
`text(lang, K.Refresh)` works in a unit test and `loc(K.Refresh)` works in a screen, and a missing
translation fails `LabelsTest` rather than shipping English.

- A single `LangPill` sits in the top bar of Sign in, Onboarding, Donor home and Rider home. It
  shows the language you would switch to (`বাংলা` while reading English, `EN` while reading
  Bangla), and one tap re-renders every screen and persists the choice across restarts.
- Bangla is written the way a Dhaka blood bank counter speaks it: `আলার্ট`, `মিশন`, `সার্কেল`,
  `পিকআপ কোড`, `কাউন্টার কোড`, `ড্রপ-অফ কোড`, `ডিউটিতে আছি`, `মোট আয়`, `১ম ধাপ`, `২য় ধাপ`.
  Blood components keep the counter's words (`হোল ব্লাড`, `প্লেটলেট অ্যাফেরেসিস`, `PRBC`, `FFP`).
- Digits, PINs, fares, distances and blood groups stay ASCII in both languages. No em dash appears
  in either language; a plain hyphen or a middle dot is used instead.
- `PureTonalTypography(lang)` is the one type scale: it swaps Sora and DM Sans for Hind Siliguri in
  Bangla and leaves the mono family alone. `BloodRideTheme(lang)` provides the heading and body
  families so a screen that names a family still follows the language.

## Components

- `AppShell` - white top bar with brand mark, screen title, status pill and the `LangPill`, then
  the navigation as one `PillTabRow` segmented track or a bottom bar.
- `LangPill` - the one-tap `বাংলা` / `EN` control, surface-aware like every other `B1` pill.
- `StoneCard` / `DarkCard` - the only two focal surfaces. Both provide `LocalSurfaceTone`
  (`Stone` / `Dark`) so nested controls adapt automatically.
- `PrimaryCrimsonButton` - `#BE123C` pill, `48.dp` tall.
- `PrimaryObsidianButton` - ink pill; inside a `DarkCard` it flips to a white pill with ink type.
- `SecondaryTonalButton` - `B1` surface-aware: `#E6EBF2` on the white canvas, white inside a
  `StoneCard`, `white @ 15%` inside a `DarkCard`. No `1.dp` gray outline anywhere.
- `SegmentedPillTrack` - tabs, travel mode, rest rule, account section.
- `InlineStepper` - `[- value +]` capsule for max travel and alerts per week.
- `TonalDropdownField` - borderless circle picker.
- `BloodGroupSelector` - fitted 44 dp capsules, never a full-width brick grid.
- `KpiTile` - borderless stone tiles, `10.dp` apart, tabular mono values.

## Rules the visuals must not weaken

- A donor's four-digit Pickup, Counter Arrival and Drop-off codes appear only on the donor's own
  mission, inside an obsidian `DarkCard`, in large IBM Plex Mono digits. `RiderApp.kt` contains no
  reference to `pickup_code`, `arrival_code` or `dropoff_code`, and the rider types only what the
  donor reads out loud.
- The rider's active trip and the twenty-minute rest panel (`BR030`) are obsidian focal cards.
- The pre-pickup checklist (`BR033`), the fresh GPS fix (`BR046`), the named error banners
  (`BR039`, `BR030`, `BR045`), the masked thread, phone verification and password change all keep
  their existing behaviour and wording.
- A release build still refuses cleartext HTTP through `res/xml/network_security_config.xml`.

## Proof

```bash
cd bloodride/mobile
./gradlew assembleDonorDebug assembleRiderDebug assembleDonorRelease assembleRiderRelease
./gradlew testDonorDebugUnitTest testRiderDebugUnitTest
./gradlew lintDonorDebug lintRiderDebug
```

`DesignTest.kt` pins every token, the `B1` surface-aware maths, the `tnum` setting and the type
scale, plus the Bangla line-height floor and the fact that numbers stay in IBM Plex Mono.
`LabelsTest.kt` walks every dictionary key in both languages: non-blank, genuinely Bengali, no em
dash, placeholders filled, and no verification-code field in `RiderApp.kt`.
