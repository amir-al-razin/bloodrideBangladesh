# Bugs

The adversarial role keeps this. A bug nobody wrote down did not happen.

| # | What breaks | How to see it | Who owns it | State |
|---|---|---|---|---|
| 1 | The in-app map has never been seen drawing on a real device | build the rider release, open a trip with a live position | rider | open |
| 2 | A donor who cancels mid-ride reaches the rider only on the next 15 s poll | accept a trip, then cancel as the donor | rider | open |
| 3 | Push when the app is closed does not exist; the app polls only while open | kill the app, have a hospital approve a request | nobody yet, needs a Firebase key | open, blocked |
| 4 | Bangla is not implemented anywhere | open any screen | nobody yet | open |
| 5 | Nothing verifies the certificate prints on one page | print `/certificate/<id>` | family + ops | open |
| 6 | The API container wedged after ~30 minutes: healthy by Docker's check, answering nothing, including from inside the container | `bloodride status` shows api 000 while `docker ps` says healthy | integrator | open; `bloodride restart` clears it, and the compose files now restart on exit, not on hang |
| 7 | `docker stop` answers `permission denied` on this host, so a stack cannot be recreated without sudo | run `bloodride stop` | integrator | environment, not code |

## How to file one

One line, in this table, before you tell anyone. Then add the check that would have caught it, in
`scripts/web_check.sh` or `backend/tests/`, and put the number in the commit message. A bug closed
without a check comes back.
