# Guide for Member 3: map and route

The map and route are built. How they work is in [HOW_IT_WORKS.md](HOW_IT_WORKS.md). This page describes the data they use, in case you want to change them.

| File | What it does |
|---|---|
| `frontend/src/components/RouteMap.jsx` | Draws the map, markers and line |
| `frontend/src/services/planRoute.js` | Picks the bins and works out the order |
| `frontend/src/services/planRoute.test.mjs` | Tests. Run `npm test` in `frontend` |

## What you receive

| Name | What it is |
|---|---|
| `bins` | A list of all dustbins, refreshed every 10 seconds |
| `depot` | `{ name, latitude, longitude }`. Change it in `backend/config.js` |
| `onRouteReady` | A function you call when you have a route |

The fields of each dustbin are in [API.md](API.md).

## Which bins should the truck visit?

```js
const toVisit = bins.filter((bin) => bin.status === "Collection Required");
```

## Show your route in the side panel

Call this after your algorithm finishes, inside `useEffect` or a button click. Do not call it directly while rendering, because React would loop forever.

```js
onRouteReady({ stops: ["B005", "B003", "B014"], distanceKm: 8.4 });
```

The side panel then shows the distance and the numbered stops.

`bins` is a new list on every refresh. If your algorithm is slow, or uses a paid map service, run it from a "Plan route" button and not on every refresh.

## If you write your route code separately

A program must log in as the handler first. For example in Python:

```python
import os, requests
session = requests.Session()  # keeps the login cookie
session.post("http://localhost:5000/api/auth/login", json={
    "username": os.environ["HANDLER_USERNAME"], "password": os.environ["HANDLER_PASSWORD"], "role": "handler",
}).raise_for_status()
bins = session.get(
    "http://localhost:5000/api/bins",
    params={"status": "Collection Required"},
).json()
```

- Address: `http://localhost:5000/api/bins?status=Collection%20Required`
- Method: GET
- Answer: a list of dustbin records

The depot is in `GET http://localhost:5000/api/settings`, under `depot`.

## When the truck collects a bin

Nobody can set a bin to `Collected` directly. The driver who has the stop marks it, with the driver's own login:

```
POST http://localhost:5000/api/my/stops/B005/collect
{ "latitude": 19.0176, "longitude": 72.8562 }
```

The sensor then checks the bin. If it cannot confirm the pickup, the handler decides with a reason. Send the driver's real position.
