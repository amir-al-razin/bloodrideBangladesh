## What this changes

<!-- one sentence: which work package, which behaviour -->

Work package: <!-- 1 database / 2 hospital / 3 rider / 4 donor / 5 family+ops / 6 test+release -->

## The checklist that keeps five people out of each other's way

- [ ] `bash bloodride/scripts/test.sh` passes (all pytest tests pass, new ones included)
- [ ] If I touched `bloodride/db/`, `bash bloodride/scripts/reset.sh` passes and I am the database owner
- [ ] If I changed a route's shape, `docs/API.md` is updated in this same PR
- [ ] If I touched a screen, I looked at it in a browser or on a device, and said which
- [ ] No file from another work package is in this diff
- [ ] Five files or fewer, or the description explains why not

## How I know it works

<!-- the commands you ran, or the page you opened, and what you saw -->
