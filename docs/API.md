# API guide

Base address: `http://localhost:5000/api`. Everything is sent and received as JSON.

| Method | Address | What it does |
|---|---|---|
| GET | `/bins` | All dustbins |
| GET | `/bins/:id` | One dustbin |
| POST | `/bins` | Add a dustbin |
| PUT | `/bins/:id` | Change a dustbin |
| DELETE | `/bins/:id` | Delete a dustbin |
| PATCH | `/bins/:id/fill` | Change only the fill level (like a sensor would) |
| PATCH | `/bins/:id/status` | Change only the status |
| GET | `/dashboard/stats` | Numbers for the dashboard |
| GET | `/collections` | Collection totals and the last 10 collections |
| GET | `/settings` | Priority limits, status names and the depot |
| POST | `/simulate` | Add 3 to 15% waste to every bin |
| POST | `/reset` | Delete everything and restore the sample data |
| PUT | `/locations/:deviceId` | Save the location a browser shared |
| GET | `/locations/:deviceId` | Read that location |
| DELETE | `/locations/:deviceId` | Delete that location |
| GET | `/health` | Check that the backend is running |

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
| status | text | Pending, Collection Required or Collected |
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

`PATCH /bins/B003/status`. `emptyBin` is optional. With `"Collected"` it also sets the fill level to 0.

```json
{ "status": "Collected", "emptyBin": true }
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
| 404 | That dustbin or address does not exist |
| 409 | That dustbin ID is already used |
| 500 | A problem inside the server |

```json
{
  "error": "fillPercentage: Fill percentage must be a number from 0 to 100.",
  "fields": { "fillPercentage": "Fill percentage must be a number from 0 to 100." }
}
```
