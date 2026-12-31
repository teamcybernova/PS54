# Member 3: how the route works

```
bins from backend -> pick bins -> nearest neighbour -> 2-opt -> map and side panel
```

1. **Pick:** every bin marked "Collection Required" (76% or more, set automatically).
   The checkbox also adds Medium bins.
2. **First order:** from the depot, always go to the closest unvisited bin.
3. **Improve (2-opt):** reverse parts of the route and keep a change only if the
   round trip gets shorter. This removes crossing lines.
4. **Show:** numbered markers, a line, the distance and the stop list.
   It updates when the bin data refreshes.

Distances are by road, from OSRM. If it does not answer, the haversine formula gives
the straight-line distance on a sphere, and the page says so.

## Questions judges may ask

**Is this the shortest route?** Not guaranteed. It is a good, fast suggestion.
Trying every order grows too quickly: 10 bins already have 3.6 million orders.

**Does it follow roads?** Yes, with OSRM. The answers are kept in the database, so the same
road is not asked twice. If OSRM fails, the map shows straight lines and says so.

**What if a bin fills up?** The data refreshes every 10 seconds and the route is
worked out again.

**Are the sensors real?** One can be: an ESP32 with an ultrasonic sensor. The backend
simulates the others and never touches the real one.

**What about truck capacity?** Each truck has a volume, and at most 90% of it is planned.
The rest waits for a later trip.

**What about traffic?** Not included. Times are for free roads.
