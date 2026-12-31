import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartColumn, Clock } from "lucide-react";
import { PriorityLegend } from "../components/Labels.jsx";
import { Empty } from "../components/States.jsx";
import { PRIORITY_COLOURS, formatTime } from "../services/format.js";
import { useData } from "../services/DataContext.jsx";
import { t, tv, tp } from "../i18n/index.js";

const TEAL = "var(--teal)";
const text = { fill: TEAL, fontSize: 14 };
const hover = { fill: "var(--mint)" }; // behind the bar under the mouse

// A small bar chart that counts dustbins in each group.
function CountChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={data.length * 52}>
      <BarChart data={data} layout="vertical" margin={{ right: 36 }}>
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis type="category" dataKey="name" width={140} axisLine={false} tickLine={false} tick={text} />
        <Tooltip cursor={hover} itemStyle={{ color: TEAL }} />
        <Bar dataKey="count" name={t("dustbins")} barSize={22} minPointSize={2} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          <LabelList dataKey="count" position="right" fill={TEAL} fontWeight={600} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export default function Analytics() {
  const { bins, stats, settings, collections } = useData();

  const fillData = [...bins]
    .sort((a, b) => b.fillPercentage - a.fillPercentage)
    .map((bin) => ({ ...bin, fill: PRIORITY_COLOURS[bin.priority] }));

  const priorityData = [
    { name: tv("High"), count: stats.highPriority, fill: PRIORITY_COLOURS.High },
    { name: tv("Medium"), count: stats.mediumPriority, fill: PRIORITY_COLOURS.Medium },
    { name: tv("Low"), count: stats.lowPriority, fill: PRIORITY_COLOURS.Low },
  ];
  const statusData = settings.allStatuses.map((status) => ({
    name: tv(status),
    count: bins.filter((bin) => bin.status === status).length,
    fill: TEAL,
  }));

  return (
    <>
      <header className="page-header">
        <h1>{t("analytics")}</h1>
        <p className="muted">{t("liveNote")}</p>
      </header>

      <section className="panel">
        <div className="panel-header">
          <h2>{t("fillEach")}</h2>
          <PriorityLegend thresholds={settings.priorityThresholds} />
        </div>
        {bins.length === 0 ? <Empty Icon={ChartColumn} text={t("noneToShow")} /> : (
          <div className="chart-scroll">
            <div style={{ minWidth: bins.length * 40 }}>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={fillData} margin={{ top: 22, left: -8, right: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis dataKey="id" tickLine={false} axisLine={{ stroke: "var(--edge)" }} tick={{ ...text, fontSize: 13 }} interval={0} />
                  <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} unit="%" axisLine={false} tickLine={false} tick={text} />
                  <Tooltip
                    cursor={hover}
                    labelFormatter={(id, items) => `${id}, ${tp(items[0]?.payload.location ?? "")}`}
                    formatter={(value, name, item) => [`${value}% (${tv(item.payload.priority)})`, t("fillLevel")]}
                    itemStyle={{ color: TEAL }}
                  />
                  <Bar dataKey="fillPercentage" maxBarSize={28} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    <LabelList dataKey="fillPercentage" position="top" fill={TEAL} fontSize={13} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>

      <div className="two-columns">
        <section className="panel">
          <h2>{t("byPriority")}</h2>
          <CountChart data={priorityData} />
        </section>
        <section className="panel">
          <h2>{t("byStatus")}</h2>
          <CountChart data={statusData} />
        </section>
      </div>

      <section className="panel">
        <h2>{t("collections")}</h2>
        <dl className="figures">
          <div><dt>{t("averageNow")}</dt><dd>{stats.averageFill}%</dd></div>
          <div><dt>{t("recorded")}</dt><dd>{collections.totalCollections}</dd></div>
          <div>
            <dt>{t("averageCollected")}</dt>
            <dd>{collections.averageFillAtCollection === null ? t("noneYet") : `${collections.averageFillAtCollection}%`}</dd>
          </div>
        </dl>
        {collections.recent.length === 0 ? (
          <Empty Icon={Clock} text={t("noHistory")} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t("bin")}</th><th>{t("location")}</th><th>{t("fillLevel")}</th><th>{t("collectedAt")}</th></tr></thead>
              <tbody>
                {collections.recent.map((item, index) => (
                  <tr key={index}>
                    <td>{item.binId}</td><td>{tp(item.location)}</td>
                    <td className="number">{item.fillPercentage}%</td><td>{formatTime(item.collectedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
