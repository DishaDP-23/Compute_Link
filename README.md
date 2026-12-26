# ComputeLink
A local discrete-event simulation lab for comparing compute placement, scheduling and communication costs. All speeds and workloads are synthetic.

## Windows and VS Code
1. Install Python 3.12 (64-bit) with the Python launcher. Extract the ZIP to a writable folder, for example D:\Projects.
2. In VS Code choose File → Open Folder → ComputeLink. Open Terminal → New Terminal.
3. Run ` .\start.bat ` and wait for the server to start. The first setup needs internet for Python packages. The script creates a local .venv.
4. Open http://127.0.0.1:8000 in a browser. Keep the terminal open. Stop with Ctrl+C. If the port is busy, change 8000 in the launcher and URL. Opening web/index.html directly will not start the API.

Manual PowerShell alternative
```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m unittest -v
.\.venv\Scripts\python.exe -m uvicorn main:app
```

On macOS or Linux run these commands in the extracted directory
```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m unittest -v
python -m uvicorn main:app
```

## First experiment
The page runs a seeded comparison on opening. Click a policy row to replay that run. Bright links mark active transmissions. A worker shows its active task number or its full-run utilization. The slider scrubs simulated time. Summary cards always describe the whole run. Export tasks CSV saves the selected policy.

Keep seed 42 and select Latency routing with the dual fabric. Enable switch A outage and run again. At 0.8–1.6 simulated seconds for 120 tasks, new paths use B. Compare routes in the CSV. Try a lower bandwidth with Transfer time routing and see if the busiest resource changes. Reset restores the form. Run simulation applies edits. History reruns saved settings and shows the last 20 entries. Stop the server and remove runs.sqlite to clear history.

## How it works
- engine.py uses SimPy and NetworkX. Jobs arrive every 20 ms with 1–12 decimal MB, 40–350 ms CPU work and priority 1–5. Each has a 65% chance of being parallel. GPU time is CPU time divided by four for parallel work and multiplied by 1.5 otherwise. Each worker has one slot.
- Round robin rotates workers. Weighted gives each GPU three turns per CPU turn. Least loaded minimizes assigned unfinished compute, including transfers and the full current slice until completion. Communication aware minimizes max(outstanding work, estimated transfer) + compute. The network estimate counts queued and active transfers as equal to the incoming size. It is a heuristic.
- FCFS, shortest job first and priority (1 highest) select waiting jobs without preemption. Local round robin requeues after 50 ms. This differs from rotating worker assignments.
- Dijkstra minimizes propagation or propagation plus serialization. Each hop holds a FIFO link for 8000 × MB / Mbps milliseconds then adds propagation. Star has dedicated base links. A has base speed ingress and alternating half/base speed exits. B has double speed ingress and alternating double/base exits with twice the base latency per hop. Ties depend on graph order. Outage excludes A for new routes during the middle third of the submission window. Earlier routes drain normally. Star has no alternate switch.
- Makespan ends at last completion. Throughput equals jobs per simulated second. Usage averages worker busy fractions. Transfer includes queuing and propagation. The busiest resource is a possible bottleneck. The chart samples cumulative completions. Replay compresses time and can skip brief events.
- This model omits packet loss, output transfers, memory limits, context switch costs and physical processor measurements. It does not run GPU kernels.
- main.py serves the UI, API and local SQLite history. Visit /docs for API experiments. test_engine.py covers resource exclusion, work conservation, a hand-calculated job, recovery and reproducibility.

## Editing the dashboard
The built web directory is included. To edit src/main.jsx or src/style.css install Node.js 22 or 24, run `npm ci` then `npm run build` and refresh the browser. The UI uses React, React Flow, Tailwind CSS and Recharts. Keep the server local.
