# BloodRide BD: stage demo

One laptop, one browser window, made-up sample data. About 4 minutes with the talking.

## Before you go on (5 minutes)

**Start** (once, leave the terminal open). Type the full path. The short `bloodride` command on this laptop starts a different, older copy.

```bash
bash /home/amir/orca/workspaces/bloodrideBangladesh/judge-final/start.sh dev
```

It rebuilds the sample database and, after about 10 seconds, prints `Ready. Open http://localhost:3000/request`.

| What the terminal says | What to do |
|---|---|
| `Ready. Open ...` | Carry on. |
| `port 3000 is busy, so use port 3001` | Nothing is wrong. Use the address it prints, everywhere this page says 3000. |
| `ALREADY RUNNING from this folder` | It is already up. Open the address it prints. To restart, press Ctrl+C where it runs and start again. |
| `Docker is not answering` | Run `sudo snap start docker`, wait half a minute, start again. |
| `port 5440 is busy` | Run `docker ps`, stop whatever uses 5440, start again. |

**Reset** (second terminal, before the first run and between runs, about 5 seconds):

```bash
bash /home/amir/orca/workspaces/bloodrideBangladesh/judge-final/start.sh reset
```

Then close old tabs and open `http://localhost:3000/request`.

**Stop** afterwards with Ctrl+C in the first terminal. The demo keeps its data in its own database (`bloodride-stage-db`), set in `bloodride/.local-db`. Do not delete that file or this folder before the demo: without the file, starting would rebuild the database of the other copy.

- Keep the internet on. Open the page once and check that the fonts and, at the rider step, the map appear.
- When the browser asks for your location, press **Block**. The demo moves the rider with the Sandbox buttons, and your real position stays off the screen. The rider screen then shows a red **Location access is blocked** box: that is expected, do not press **Retry GPS**, the map is just below it. If location was already allowed, the demo still works, but the map shows where you are.
- **Sandbox** is the dark button at the bottom right. It reads **Sandbox · Guest**, or the name of whoever you are now. It switches person in one click, so you never type a password. It exists only in development.
- The trip codes are at the bottom of the open Sandbox panel. Scroll the panel to see them.
- Keep this window in English. The language button is top right.

## Accounts (only if the Sandbox fails)

| Who | Mobile | Password |
|---|---|---|
| Demo General Hospital staff | 01500000004 | bloodride123 |
| Donor (Demo City Donor 8) | 01380000008 | sprint2-login |
| Rider (Rider IUT) | 01900000001 | sprint2-login |
| Ops desk | 01700000000 | bloodride123 |

These are sample accounts in a sample database.

## Opening: our own manual work (no clicks)

> "Before we wrote any software, we did this by hand. A hospital blood bank called us. We phoned donors from a Google Sheet, one by one, until someone agreed. We collected the donor, stayed with them, and took them home. It worked about six times. It also went wrong: a donor refused at the last moment, and once the blood did not match. This is that work, built into software. What you see now runs on made-up sample data."

Do not name the hospital. Do not say anyone uses the software.

## The ten steps

Say the quoted sentence while you click.

| # | Click | Say | If it fails |
|---|---|---|---|
| 1 | `/request`: Hospital **Demo General Hospital**, group **AB-**, name `Demo Family`, mobile `01711000000`, **Use sample slip**, **Send request to the hospital** | "A family needs blood: they send a photo of the doctor's slip, with no account." | Red message: read it, fill that field, send again. No sample button: you are not on the `dev` server. |
| 2 | Sandbox → **Staff**. **Approve and alert donors**, then **OK** | "Nothing reaches a donor until the blood bank checks the slip." | No card in the queue: wait 10 seconds or reload. Wrong hospital shown: Sandbox → Staff again. |
| 3 | Sandbox → **Donor**. Tick the three boxes, choose **Escorted two-way bike ride**, **I can donate** | "A nearby donor says yes, and asks for a ride there and back." | **Self travel is already selected.** If you confirm with it, there is no rider: reset and start again. Button grey: tick all three boxes. |
| 4 | Sandbox → **Rider**. **Take this trip**, tick both boxes, **Save checklist** | "A rider takes the trip after checking the spare helmet and the phone." | No trip listed: step 3 was done with Self travel. Reset. |
| 5 | Sandbox → **GPS -> Donor Pickup**, read the **pickup** code, **Close**. Type it, **Confirm pickup** | "The donor reads out a code, so we know the right person got on the right bike." | "Too far" or "refresh GPS": press **GPS -> Donor Pickup** again, then confirm. |
| 6 | Sandbox → read the **arrival** code, **Staff**. Tab **At the counter**, type it, **Confirm arrival**, then **Donated**, **OK** | "The counter confirms arrival and records only the result, never a disease or a reason." | Wrong code: open the Sandbox and read it again. Five wrong tries lock it: reset. |
| 7 | Sandbox → **Skip 20m Rest Timer**, then **Rider**. **Unlock return ride** | "The database holds the ride home for twenty minutes of rest; for this demo we skip the wait." | Skip button grey: step 6 did not record **Donated**. |
| 8 | Sandbox → **GPS -> Donor Pickup**, read the **drop-off** code, **Close**. Type it, **Confirm drop-off** | "A last code at the door, and the donor is home." | "Too far": press **GPS -> Donor Pickup** again. |
| 9 | Sandbox → **Open the family tracking page**, then **Close** | "The family sees that the blood was given, and never saw the donor's number." | Open the Sandbox → **Guest**. |
| 10 | Sandbox → **Donor**. **All my requests**, tab **History**, **Certificate** | "The donor gets a certificate, and ninety days before the next alert." | Skip it and finish on step 9. |

**Close:** "We did it by hand. Now we have built the flow, and we need to prove it works better, starting small."

If anything goes badly wrong: run **reset**, say "let me start that again", and begin at step 1.

## Backup video

If the live demo fails, play `bloodride/demo-backup.webm` in this folder (open it with Chrome or Firefox). It is a silent recording of these ten steps on this laptop, 2.5 minutes long. The first 40 seconds stay on the request page: tell the opening story over them. Say that it is a recording.

## Without internet

The app, the database and the whole click path run on this laptop.

| What | Without internet |
|---|---|
| Maps (OpenFreeMap tiles; the fallback map is also online) | The rider map is blank. The trip and codes still work. |
| Road line and road time | No road line. |
| "Directions" links (Google Maps) | Do not click them. |
| Fonts (Google Fonts, fetched by the dev server) | If they were loaded before, they may stay. Otherwise the page uses a system font. Not tested fully offline. |
| SMS, payments | Test mode anyway. Nothing is sent or charged. |

## If someone asks

- The other hospital names in the list are sample rows. We have no agreement with any of them.
- The slip is a drawing marked SAMPLE. The doctor and patient are made up.
- The login and repeat-request limits are relaxed, and the Sandbox GPS overrides the laptop, only on this development server. Production rules are unchanged.
