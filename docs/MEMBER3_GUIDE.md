# Guide for Member 3: map and route

You only need to edit **one file**: `frontend/src/components/RouteMap.jsx`. It is already shown on the "Route map" page.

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

Any program can read the bins from the backend, for example Python:

```python
import requests
bins = requests.get(
    "http://localhost:5000/api/bins",
    params={"status": "Collection Required"},
).json()
```

- Address: `http://localhost:5000/api/bins?status=Collection%20Required`
- Method: GET
- Answer: a list of dustbin records

The depot is in `GET http://localhost:5000/api/settings`, under `depot`.

## When the truck collects a bin

```
PATCH http://localhost:5000/api/bins/B005/status
{ "status": "Collected", "emptyBin": true }
```
