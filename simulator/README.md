# CivicLoop simulator

A working day with invented dustbins, drivers, citizens and a handler. The real backend (`backend/server.js`, unchanged) runs inside it, and the bots use the same API, logins and permissions as people do. Everything is marked **Simulated**.

Run it in the main folder of the project. `npm install` must have been done in `backend`, and in `frontend` for the map.

```
npm run simulate -- --hours 8 --speed 60 --drivers 5 --bins 100
```

Then open http://localhost:5601: clock, trucks, dustbin levels and event log, with pause and speed. Ctrl+C stops it. At the end the report is printed and saved in `simulator/reports` as `.md`, `.json` (all numbers) and `.log` (every event).

| Option | Meaning | Default |
|---|---|---|
| `--hours` | simulated hours | 8 |
| `--speed` | 60 = one real second is one simulated minute. `max` = as fast as the computer can | 60 |
| `--drivers`, `--bins` | how many | 5, 100 |
| `--seed` | any text. The same seed and options give the same run | a new one each time |
| `--start` | when the simulated day begins | `2027-01-04T06:00` |
| `--breakdown`, `--offline` | chance per driver and hour | 0.04, 0.15 |
| `--blocked`, `--sensor` | chance per dustbin and hour: road blocked, sensor fails | 0.02, 0.01 |
| `--partial` | chance per collection that the dustbin is not emptied completely | 0.06 |
| `--report` | chance per overflowing dustbin and hour that a citizen reports it | 0.3 |
| `--handler-minutes` | how long the handler needs to react, on average | 3 |
| `--reading-seconds` | time between two readings of a sensor | 60 |
| `--port`, `--page-port` | simulated backend and page to watch | 5600, 5601 |
| `--no-page`, `--no-compare`, `--out` | no page, no fixed route, another folder for the report | |

Changing the speed or pausing never changes the result, because nothing happens between two moments of the simulated clock. A new version of the app can change the result of a seed.

It ends with code 1 if a rule was broken or something failed, so it can be used in an automatic check.

## Why nothing real is touched

- Its own database, in the temporary folder of the computer, new for each run. It stops if the backend opened any other file.
- Its own ports. The ports of the real app are refused.
- SMS in test mode and no keys, whatever `backend/.env` says. Calls with `fetch` to other computers are blocked, which covers SMS and the road server. The project makes no AI calls.
- Each dustbin gets an invented sensor with its own key. The real ESP32 is not involved.
- The simulated clock exists only in this process. The app has no code for it.

The page to watch is open only on this computer. The map pictures come from OpenStreetMap, as in the app.

## Rules that are checked each simulated minute

1. No dustbin has two drivers.
2. No truck holds more than its capacity: in the app, and really.
3. No stop is verified without 3 valid sensor readings after the collection. Stops that the handler approves are counted separately.

## The fixed daily route

The same dustbins, waste, trucks, breakdowns and blocked roads, without the app: each truck visits all its dustbins once, in a fixed order, and unloads when it is full. The simulator calculates it. Read the whole table, not one number: a fixed route also empties dustbins that are half empty, so it has more collections and more kilometres.

## What could not be simulated

- **Roads and traffic.** Trucks drive in straight lines at about 18 km/h. Real kilometres are longer, for both columns.
- **The real ESP32:** WiFi, battery, strange echoes. The sensors send clean numbers until they fail.
- **Real phones:** GPS between buildings, camera, voice guidance, Google Maps, apps that the phone puts to sleep.
- **The website.** The bots use its API, not its buttons, languages or alert sound. The frontend tests cover some of that.
- **Real SMS,** and people who do not read them.
- **People.** The bots follow the rules and never forget a button. A real handler may be away.
- **Many users at the same moment.** The calls come one after the other, so that a seed can repeat a run. This is not a load test.
- **The fixed route in the app.** Nobody reacts to a breakdown in it.
- **The invented amounts of waste.** Nobody measured them, so the numbers compare two ways of working. They do not predict a real city.

## Files

`run.js` command · `options.js` options · `simulation.js` puts everything together · `clock.js` simulated time · `random.js` seed · `world.js` dustbins, waste and trucks · `backend.js` starts the backend safely · `api.js` calls · `driverBot.js`, `handlerBot.js`, `citizens.js`, `sensors.js` the bots · `checks.js` rules · `fixedRoute.js` comparison · `report.js` report · `page.js`, `page.html` page to watch · `tests/` tests (`npm run test:simulator` in the main folder)
