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

Distance uses the haversine formula: straight-line distance on a sphere.

## Questions judges may ask

**Is this the shortest route?** Not guaranteed. It is a good, fast suggestion.
Trying every order grows too quickly: 10 bins already have 3.6 million orders.

**Does it follow roads?** No. It uses straight lines. A road routing service such as
OSRM could be added later.

**What if a bin fills up?** The data refreshes every 10 seconds and the route is
worked out again.

**Are the sensors real?** No. Fill levels are simulated by the backend.

**What about truck capacity or traffic?** Not included yet. These are next steps.
