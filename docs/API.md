# API guide

Base address: `http://localhost:5000/api`. Everything is sent and received as JSON.

## Logging in

Every address needs a login, except `/health`, `/auth`, `/public` (citizens) and `/ingest` (sensors, with a device key). The backend checks the role on every call.

| Method | Address | Who | What it does |
|---|---|---|---|
| POST | `/auth/login` | everyone | `{ "username", "password", "role" }`. `role` is `driver` or `handler`. Sets the cookie |
| POST | `/auth/logout` | everyone | Ends the login |
| GET | `/auth/me` | everyone | `{ "user": { "username", "role", "driverId", "name" } }`, or `{ "user": null }` |
| GET | `/health` | everyone | Check that the backend is running |

The login is a cookie named `session` (HttpOnly, SameSite=Strict, 12 hours). Programs must send it back with every call. Other websites cannot use the API, unless their address is in `ALLOWED_ORIGINS`.

## Addresses for the handler

| Method | Address | What it does |
|---|---|---|
| GET | `/bins` | All dustbins |
| GET | `/bins/:id` | One dustbin |
| POST | `/bins` | Add a dustbin. `wasteType`: wet, dry (the default) or hazardous |
| PUT | `/bins/:id` | Change a dustbin |
| DELETE | `/bins/:id` | Delete a dustbin |
| PATCH | `/bins/:id/fill` | Change only the fill level (like a sensor would) |
| PATCH | `/bins/:id/status` | Change only the status: Pending or Collection Required. Refused (409, `beingChecked`) while the stop is being checked |
| GET | `/dashboard/stats` | Numbers for the dashboard |
| GET | `/collections` | Collection totals, how many today (`collectedToday`) and the last 10 collections |
| GET | `/settings` | Priority limits, status names, the depot, the sensor time and the time left |
| PUT | `/settings` | `{ "sensorMinutes": 5 }`, a whole number from 1 to 60. The countdown restarts at once. Also every limit in `limits` of the answer, such as `verifiedMax` (see `SETTINGS` in `backend/config.js`), for example `suspectJump` or `fullMinutes` |
| POST | `/simulate` | Add 3 to 15% waste to every simulated bin |
| POST | `/reset` | Restore the sample dustbins, trucks and drivers. Logins of added drivers are deleted |
| GET | `/fleet` | Trucks, drivers, routes and collections to check. `isSilent` of a driver: on duty, but not heard from for 1 minute |
| GET | `/alerts/urgent` | `{ "numbers": [12] }`: the open alerts about drivers who are away with pending dustbins, newest first |
| POST | `/fleet/reset` | Restore only the sample trucks and drivers |
| POST | `/fleet/trucks` | `{ "plate", "type", "capacityL", "compaction", "accepts": ["wet", "dry"] }`. `type`: auto, mini, tipper, compactor or other. A stop never goes to a truck that does not accept its type: `wrongType`. A change that would break a route: `typeInUse` |
| POST | `/fleet/trucks/:id/unloaded` | Confirm that the truck is empty |
| PUT, DELETE | `/fleet/trucks/:id` | Change or delete a truck |
| POST | `/fleet/drivers` | `{ "name", "placeId", "truckId", "username", "password" }`. `placeId` is the dustbin where the driver starts. The last three are optional, and so is `phone` (for SMS, with the country code) |
| POST | `/fleet/drivers/:id/new-shift` | Start counting stops and time again |
| PUT | `/fleet/drivers/:id` | Send only what changes: `name`, `truckId` (or null), `username`, `password`, `phone`, `maxStops`, `shiftMinutes` |
| DELETE | `/fleet/drivers/:id` | Delete a driver and their login. Their stops are shared out again. Refused (409, `driverChecked`) while one of their stops is being checked |
| PUT | `/fleet/drivers/:id/duty` | `{ "isOnline": true }` |
| POST | `/fleet/drivers/:id/release` | Release all stops of a driver |
| POST | `/fleet/drivers/:id/handover/plan` | Who would get the pending stops of this driver: `{ "driverIds": ["D2", "D3"] }`, one or more drivers on duty. Answers `moves` (`binId`, `driverId`), `stuck` (`binId`, `reason`, and for each driver in `drivers` the `reason` with `needL` and `freeL` or `missingMin`) and `loads` (for each driver `capacityL`, `limitL`, `collectedL`, `assignedL`, `newL`, `stops`). Changes nothing. 409 `chooseOnline` if one of them is not on duty |
| POST | `/fleet/drivers/:id/handover` | Do it: the same `driverIds`, a `reason` and `plan`, for example `{ "B003": "D2" }`, exactly as `moves` said. Optional `alert`: the number of the alert that this answers. 409 `planChanged` if the plan is no longer true or that alert is closed, 409 `nobodyCanTake` if nothing can move. The driver goes off duty |
| POST | `/fleet/stops/:binId/release` | Release one stop. Refused (409, `beingChecked`) while it is being checked |
| PUT | `/fleet/stops/:binId` | `{ "driverId": "D2" }`. Give a full dustbin to a driver who is online |
| POST | `/fleet/checks/:number` | The handler has looked at a collection from far away (collections saved before the sensor check existed) |
| GET | `/bins/:id/readings` | Last readings and sensor state |
| PUT, DELETE | `/bins/:id/sensor` | `{ "emptyCm", "fullCm" }`. The first PUT answers with the device key, once. DELETE makes it simulated again |
| POST | `/bins/:id/sensor/key` | New device key. The old one stops working |
| POST | `/bins/:id/simulate-empty` | Demo: a simulated sensor says `{ "level" }`. A sudden jump up is Suspect and does not change the level |
| POST | `/bins/:id/end-hold` | End a hold after a reported problem |
| GET | `/reviews` | Everything to decide: `flags`, `verifications`, `problems`, `reports`, `alerts`, and the decision `log`. A flag has the `kind` (jump, fast or cleaning), `holds` (no driver is sent), `level`, `levelBefore`, `times` (the usual rate) and `evidence` (open reports and problems of this dustbin). Problems and reports have `readingLevel`, `readingAt` and `readingAnswer`. An alert of the kind `driverAway` has `assignAt` and `msLeft` (until the automatic assignment), and in `details` the `cause`, the driver's `type` and `note`, and after a try `left`: what could not move, like `stuck` above. `autoAssigned` has the `loads` of the drivers who got something |
| POST | `/reviews/:number` | `{ "approve": true, "reason": "Called the driver" }`, or false. Only for a stop in review: 409 `notInReview` while the sensor is checking. Without a reason of 3 to 200 characters: 400 `needsReason` |
| POST | `/problems/:number` | `{ "decision" }`: keep, release, hold, full or releaseAll |
| POST | `/citizen-reports/:number` | `{ "decision" }`: review, collect, done or rejected |
| POST | `/sensor-flags/:number` | `{ "decision" }`: right or wrong for a jump or fast filling, cleaned or right for a sensor to clean |
| GET | `/unloads?from=2026-12-01&to=2026-12-31&truck=&driver=&type=&site=&state=` | The dumping site log, every filter is optional. `state`: waiting or confirmed. `litres` is the total, with `type` only of that type |
| GET | `/demo` | The frames of the demo, calculated from invented data. Changes nothing |
| GET | `/checklists` | The last 200 shift checklists |
| POST | `/checklists/:number` | `{ "approve": true, "reason": "..." }` |
| POST | `/citizen-reports/:number/reading`, `/problems/:number/reading` | `{ "isRight": true }` or false: whether the sensor was right when it was reported |
| POST | `/alerts/:number/seen` | Remove a message. Refused (409, `stillPending`) for a driver who is away with pending dustbins |
| GET | `/photos/:number` | A photo of a problem or report |
| GET | `/reports?days=7&date=2026-12-31` | `savings` (estimate for 1 to 90 days) and `day` (collected, partial, rejected, missed) |
| GET | `/impact?days=7` | For 1 (today), 7 or 30 days: km, fuel, CO2 and cost of the driven routes against a fixed daily route, overflow incidents, both per day, and `data`: `none`, `limited` or `ok` |
| GET | `/hotspots?days=7` | For 7 or 30 days: the areas, fastest filling first, with points per hour, hours until full, overflows and a suggestion. `perHour` is null without enough readings |
| GET | `/sms` | SMS provider, test mode, and the last 10 messages |

## Addresses for a driver

The driver always comes from the login, so nobody can ask for another driver's route.

| Method | Address | What it does |
|---|---|---|
| GET | `/my/route` | Own details, stops in visit order, planned later trips (`laterTrips`), finished stops, depot and time to the next update |
| PUT | `/my/duty` | `{ "isOnline": true }`, with `latitude` and `longitude` if known. Going off duty needs a reason: `{ "isOnline": false, "type": "fuel" }`, `breakdown`, `accident`, `health`, `shiftEnded`, or `other` with a `note` of 3 to 200 characters |
| POST | `/my/checklist` | `{ "items": { "fuel": true, "tyres": true, "brakes": true, "lift": true }, "note" }`. Needed before every shift, otherwise `/my/duty` answers 409 with `"code": "needsChecklist"`. With a `false`, the handler decides first (`checklistWaits`) |
| PUT | `/my/position` | `{ "latitude", "longitude" }` from the device |
| POST | `/my/stops/:binId/collect` | Mark an own stop as collected. Send `latitude` and `longitude` if known. Only on duty: otherwise 409 with `"code": "offDuty"`. For a saved action, the time `at` must be from the time on duty |
| POST | `/my/stops/:binId/undo` | Undo that, within `undoSeconds` from the answer of `collect`. Later, or if the dustbin has changed since: 409 with `"code": "undoTooLate"` |
| POST | `/my/stops/:binId/problem` | `{ "type", "photo" }`. `type`: blocked, damaged, truckFull or breakdown. `photo` is optional: base64, JPEG, PNG or WebP, up to 1 MB |
| POST | `/my/messages/:number/seen` | Close one of the own `messages` from `/my/route` |
| POST | `/my/cant-continue` | `{ "type": "breakdown" }`, with the same types and `note` as `/my/duty`. The driver goes off duty and the handler is told. Can be sent later with `actionId` and `at` |
| POST | `/my/unload` | The truck is empty. Counts at once if GPS is at the depot, otherwise the handler confirms |

`collect` starts the check by sensor and GPS: the stop becomes `Verifying`. It never answers "collected" by itself.

An action that was saved without a connection also sends a random `actionId` and its time `at`. It counts only once, even if it is sent twice.

## Addresses for both

| Method | Address | What it does |
|---|---|---|
| POST | `/roads` | A list of points. Answers with the line, distance and time by road, or says that it is a straight line |
| PUT | `/locations/:deviceId` | Save the location a browser shared |
| GET | `/locations/:deviceId` | Read that location |
| DELETE | `/locations/:deviceId` | Delete that location |

## Addresses without a login

| Method | Address | What it does |
|---|---|---|
| GET | `/public/bins/:id` | Only `id` and `location` |
| POST | `/public/bins/:id/token` | `{ "token", "seconds": 120 }`: for one photo of this dustbin |
| POST | `/public/bins/:id/reports` | `{ "kind": "overflow", "photo", "token", "latitude", "longitude", "accuracy" }`, or damage. Answers with a `ticket`. Errors: `needsPhoto`, `needsGps`, `gpsWeak` (worse than 50 m), `tooFar`, `photoExpired`, `repeatReport` (the same within 30 minutes). At most 5 in 15 minutes from one address and 20 in an hour for one dustbin |
| GET | `/public/tickets/:ticket` | `status` (received, inReview, resolved, rejected), `kind`, `binId`, `location`, `createdAt` |
| POST | `/ingest/readings` | `{ "distanceCm": 63.4 }` from an ESP32, with its key in the header `X-Device-Key`. See [SENSOR_SETUP.md](SENSOR_SETUP.md) |

## The dustbin record

```json
{
  "id": "B003",
  "location": "Crawford Market",
  "latitude": 18.9472,
  "longitude": 72.8345,
  "fillPercentage": 90,
  "priority": "High",
  "status": "Collection Required",
  "lastUpdated": "2026-12-27T08:15:00.000Z"
}
```

| Field | Type | Notes |
|---|---|---|
| id | text | Letters, numbers and dashes. Cannot be changed later |
| location | text | Required |
| latitude, longitude | number | Required |
| fillPercentage | number | 0 to 100 |
| priority | text | Low, Medium or High. **Calculated by the backend. Ignored if you send it** |
| status | text | Pending, Collection Required, Verifying, Partly collected or Collected. While a driver has the dustbin it does not change by itself, whatever the sensor says |
| sizeL | number | Size of the dustbin in litres |
| lastUpdated | text | Set by the backend, in UTC |

## Filter the list

`GET /bins?priority=High` and `GET /bins?status=Collection%20Required`. You can use both together with `&`.

## Add a dustbin

`POST /bins`. The `id` and `status` are optional. Without an `id`, the next number is used.

```json
{ "location": "Sion Circle", "latitude": 19.04, "longitude": 72.86, "fillPercentage": 55 }
```

Answer: code 201 and the full record, with `"priority": "Medium"`.

## Change a dustbin

`PUT /bins/B003`. Send only the fields you want to change.

```json
{ "fillPercentage": 30 }
```

## Change the status

`PATCH /bins/B003/status`. Only `Pending` and `Collection Required` can be chosen. `Collected` comes only from the sensor or from an approved review.

```json
{ "status": "Collection Required" }
```

## Save a shared location

`PUT /locations/3f2b8c1e-5d47-4a90-8e6b-1c2d3e4f5a6b`. The device ID is a random UUID made by the website. `accuracy` is in metres and optional. Only the latest location is kept, and it is removed after 24 hours without an update.

```json
{ "latitude": 18.98, "longitude": 72.83, "accuracy": 25 }
```

## Dashboard numbers

```json
{
  "totalBins": 15, "highPriority": 5, "mediumPriority": 5, "lowPriority": 5,
  "collectionRequired": 5, "totalLocations": 14, "averageFill": 56.3
}
```

`totalLocations` counts different location names. Two sample bins are at Crawford Market, so 15 bins give 14 locations.

## Errors

| Code | Meaning |
|---|---|
| 400 | Something you sent is wrong |
| 401 | Not logged in, or a wrong password |
| 403 | This login may not do that, or the call comes from another website |
| 404 | That dustbin or address does not exist |
| 409 | Something is already used or taken, or the driver must confirm |
| 413 | The photo is too large |
| 429 | Too many wrong passwords, readings or reports. Wait and try again |
| 500 | A problem inside the server |

```json
{
  "error": "fillPercentage: Fill percentage must be a number from 0 to 100.",
  "fields": { "fillPercentage": "Fill percentage must be a number from 0 to 100." }
}
```

Many errors also have a `code`, such as `usernameUsed`. The website uses it to show the message in the chosen language.
