import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlow, Background } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from "recharts";

const defaults = {
  cpus: 4,
  gpus: 2,
  tasks: 120,
  bandwidth: 1000,
  latency: 5,
  seed: 42,
  scheduler: "FCFS",
  routing: "Transfer time",
  topology: "Dual fabric",
  outage: false,
};
const fields = [
  ["cpus", "CPU nodes", 1, 8],
  ["gpus", "GPU nodes", 0, 4],
  ["tasks", "Tasks", 1, 1000],
  ["seed", "Seed", 0, 99999],
  ["bandwidth", "Link base · Mbps", 10, 10000],
  ["latency", "Latency · ms", 0, 100],
  ["scheduler", "Local scheduler", ["FCFS", "SJF", "Priority", "Round robin"]],
  ["topology", "Topology", ["Dual fabric", "Star"]],
  ["routing", "Route by", ["Transfer time", "Latency"]],
];
const fmt = (n) => n.toFixed(1);
function Fabric({ r, t }) {
  const workers = Object.keys(r.util),
    dual = r.links[0].b === "A";
  const down = r.down[0] <= t && t < r.down[1];
  const nodes = [];
  function add(id, name, x, y, color, active = false) {
    nodes.push({
      id,
      position: { x, y },
      sourcePosition: "right",
      targetPosition: "left",
      type:
        id === "Source" ? "input" : workers.includes(id) ? "output" : "default",
      data: { label: name },
      style: {
        background: active ? color + "30" : "#101e30",
        color,
        border: "1px solid " + color,
        width: 135,
        fontWeight: 600,
        fontSize: 14,
        borderRadius: 8,
        padding: 11,
        boxShadow: active ? "0 0 20px " + color + "33" : "none",
      },
    });
  }
  add("Source", "Task source", 0, 0, "#f3f6ff");
  if (dual) {
    add(
      "A",
      down ? "A · offline" : "Switch A",
      235,
      -83,
      down ? "#ff8276" : "#75adff",
    );
    add("B", "Switch B", 235, 83, "#75adff");
  }
  workers.forEach((w, i) => {
    let active = r.slices.find(([a, b, k]) => k === w && a <= t && t < b);
    add(
      w,
      w + "   ·   " + (active ? "#" + active[3] : Math.round(r.util[w]) + "%"),
      500,
      (i - (workers.length - 1) / 2) * 59,
      w.startsWith("G") ? "#c09aff" : "#53e4cf",
      !!active,
    );
  });
  const edges = r.links.map(({ a, b, spans, rate }) => {
    let active = spans.some(([s, e]) => s <= t && t < e);
    return {
      id: a + b,
      source: a,
      target: b,
      animated: active,
      style: {
        stroke: active ? "#52ead6" : "#38526e",
        strokeWidth: active ? 3 : 1.6,
      },
      label: b.length === 1 ? rate + " Mbps" : "",
      labelBgStyle: { fill: "#0b1625" },
      labelStyle: { fill: "#a4bdd3" },
    };
  });
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      fitView
      fitViewOptions={{ padding: 0.14 }}
      minZoom={0.15}
      nodesDraggable={false}
      nodesConnectable={false}
      zoomOnScroll={false}
    >
      <Background color="#304661" gap={18} />
    </ReactFlow>
  );
}
function exportCSV(r) {
  const rows = [
    [
      "task",
      "node",
      "route",
      "input_MB",
      "priority",
      "parallel",
      "submitted_ms",
      "ready_ms",
      "compute_ms",
      "finished_ms",
    ],
    ...r.jobs.map((j) => [
      j.id,
      j.worker,
      j.path.join(" > "),
      j.mb,
      j.priority,
      j.parallel,
      j.submitted,
      j.ready,
      j.compute,
      j.end,
    ]),
  ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([rows.map((row) => row.join(",")).join("\n")], {
      type: "text/csv",
    }),
  );
  a.download = "ComputeLink-" + r.policy + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function App() {
  const [c, set] = useState(defaults),
    [runs, save] = useState([]),
    [idx, pick] = useState(3),
    [time, seek] = useState(0.25),
    [playing, play] = useState(false),
    [history, list] = useState([]),
    [loading, busy] = useState(false),
    [error, warn] = useState(""),
    [version, bump] = useState(0),
    [used, record] = useState(defaults);
  async function run(config) {
    busy(true);
    warn("");
    play(false);
    try {
      const response = await fetch("/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      if (!response.ok)
        throw Error("Simulation failed. Check inputs and the server terminal.");
      save(await response.json());
      record(config);
      bump((v) => v + 1);
      seek(0);
      play(true);
      list(await (await fetch("/history")).json());
    } catch (e) {
      warn(e.message);
    } finally {
      busy(false);
    }
  }
  useEffect(() => {
    run(defaults);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => seek((v) => Math.min(1, v + 0.005)), 100);
    return () => clearInterval(id);
  }, [playing]);
  useEffect(() => {
    if (time >= 1) play(false);
  }, [time]);
  const r = runs[idx],
    t = r?.total * time;
  const chart = React.useMemo(
    () =>
      r
        ? Array.from({ length: 81 }, (_, i) => {
            let at = (r.total * i) / 80;
            return {
              seconds: +(at / 1000).toFixed(3),
              completed: r.jobs.filter((j) => j.end <= at).length,
            };
          })
        : [],
    [r],
  );
  return (
    <>
      <header className="flex items-center gap-3">
        <svg
          width="34"
          height="34"
          viewBox="0 0 34 34"
          fill="none"
          strokeWidth="4"
        >
          <path stroke="#59e8d2" d="M23 5H10L3 17l7 12h13" />
          <path stroke="#8aabff" d="M13 11h13l4 6-4 6H13" />
        </svg>
        ComputeLink <small className="ml-auto">●　LOCAL SIMULATOR</small>
      </header>
      <main>
        <aside>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(c);
            }}
          >
            <div className="flex justify-between items-center">
              <h2>Configuration</h2>
              <button type="button" onClick={() => set(defaults)}>
                Reset
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 my-5">
              {fields.map(([key, label, a, b]) => (
                <label key={key} className={b ? "" : "col-span-2"}>
                  {label}
                  {b ? (
                    <input
                      required
                      type="number"
                      step={key === "latency" ? "any" : 1}
                      min={a}
                      max={b}
                      value={c[key]}
                      onChange={(e) =>
                        set({
                          ...c,
                          [key]: e.target.value === "" ? "" : +e.target.value,
                        })
                      }
                    />
                  ) : (
                    <select
                      value={c[key]}
                      onChange={(e) => set({ ...c, [key]: e.target.value })}
                    >
                      {a.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  )}
                </label>
              ))}
            </div>
            {c.topology === "Dual fabric" && (
              <label>
                <input
                  type="checkbox"
                  checked={c.outage}
                  onChange={(e) => set({ ...c, outage: e.target.checked })}
                />{" "}
                Simulate switch A outage
              </label>
            )}
            <button className="primary" disabled={loading}>
              {loading ? "Computing…" : "▶　Run simulation"}
            </button>
            {error && <p role="alert">{error}</p>}
          </form>
          <details>
            <summary>Run history · {history.length}</summary>
            {history.map((h) => (
              <button
                key={h.id}
                disabled={loading}
                onClick={() => {
                  set(h.config);
                  run(h.config);
                }}
              >
                ↻ #{h.id} · {h.config.tasks} tasks · {h.config.scheduler}
              </button>
            ))}
          </details>
        </aside>
        {r && (
          <article>
            <div className="flex flex-wrap justify-between items-center gap-2">
              <div>
                <small>SIMULATION LAB　/　{used.scheduler.toUpperCase()}</small>
                <h1>{r.policy}</h1>
              </div>
              <button onClick={() => exportCSV(r)}>↓　Export tasks CSV</button>
            </div>
            <div className="metrics">
              {[
                ["Makespan", fmt(r.total / 1000), "s"],
                ["Throughput", fmt(r.throughput), "tasks/s"],
                ["Worker usage", fmt(r.utilization), "%"],
                ["Mean transfer", fmt(r.delay), "ms"],
              ].map(([l, v, u]) => (
                <section key={l}>
                  {l}
                  <div>
                    {v} <span>{u}</span>
                  </div>
                </section>
              ))}
            </div>
            <section>
              <div className="flex justify-between flex-wrap items-center p-4">
                <h2>Network replay</h2>
                <span>
                  {" "}
                  <b>● CPU</b>　<i>● GPU</i>　
                  {r.jobs.filter((j) => j.end <= t).length} / {used.tasks} done
                </span>
              </div>
              <div
                className="map"
                style={{
                  height: Math.max(300, Object.keys(r.util).length * 47),
                }}
              >
                <Fabric key={version + "-" + idx} r={r} t={t} />
              </div>
              <div className="flex items-center gap-4 p-4">
                <button
                  onClick={() => {
                    if (time >= 1) seek(0);
                    play(!playing);
                  }}
                >
                  {playing ? "Pause" : time >= 1 ? "Replay" : "Play"}
                </button>
                <input
                  aria-label="Replay position"
                  type="range"
                  min="0"
                  max="1"
                  step=".001"
                  value={time}
                  onChange={(e) => {
                    play(false);
                    seek(+e.target.value);
                  }}
                />
                <span className="whitespace-nowrap">
                  {fmt(t / 1000)} / {fmt(r.total / 1000)} s
                </span>
              </div>
            </section>
            <section className="p-4 mt-4 overflow-auto">
              <h2>Allocation comparison</h2>
              <p>Select a row to inspect its replay and metrics.</p>
              <table>
                <thead>
                  <tr>
                    {[
                      "Policy",
                      "Time (s)",
                      "Tasks/s",
                      "Usage",
                      "Transfer (ms)",
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {runs.map((x, i) => (
                    <tr
                      key={i}
                      className={idx === i ? "selected" : ""}
                      onClick={() => {
                        pick(i);
                        seek(0);
                        play(true);
                      }}
                    >
                      <td>
                        <button>{x.policy}</button>
                      </td>
                      <td>
                        {fmt(x.total / 1000)}{" "}
                        {x.total === Math.min(...runs.map((q) => q.total)) && (
                          <b>★</b>
                        )}
                      </td>
                      <td>{fmt(x.throughput)}</td>
                      <td>{fmt(x.utilization)}%</td>
                      <td>{fmt(x.delay)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>
                ★ Shortest makespan　·　Busiest resource for {r.policy} 　
                <b>
                  {r.hottest} ({fmt(r.peak)}%)
                </b>
              </p>
            </section>
            <section className="p-4 mt-4">
              <h2>Tasks completed over time</h2>
              <p>Simulation time in seconds</p>
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={chart}>
                  <XAxis
                    dataKey="seconds"
                    type="number"
                    domain={[0, "dataMax"]}
                  />
                  <YAxis width={40} />
                  <Tooltip contentStyle={{ background: "#102438" }} />
                  <Area
                    dataKey="completed"
                    type="stepAfter"
                    stroke="#52e3cb"
                    fill="#209f97"
                    isAnimationActive={false}
                  />
                  <ReferenceLine x={t / 1000} stroke="#fff" />
                </AreaChart>
              </ResponsiveContainer>
            </section>
          </article>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
