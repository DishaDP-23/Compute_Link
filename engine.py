"""Virtual time is in milliseconds. Each worker has one execution slot."""
import random
from typing import Literal
import networkx as nx
import simpy
from pydantic import BaseModel, Field

POLICIES = ['Round robin', 'Least loaded', 'Weighted', 'Communication aware']


class Config(BaseModel):
    cpus: int = Field(4, ge=1, le=8)
    gpus: int = Field(2, ge=0, le=4)
    tasks: int = Field(120, ge=1, le=1000)
    bandwidth: int = Field(1000, ge=10, le=10000)
    latency: float = Field(5, ge=0, le=100)
    seed: int = Field(42, ge=0, le=99999)
    scheduler: Literal['FCFS', 'SJF', 'Priority', 'Round robin'] = 'FCFS'
    routing: Literal['Latency', 'Transfer time'] = 'Transfer time'
    topology: Literal['Dual fabric', 'Star'] = 'Dual fabric'
    outage: bool = False


def simulate(c, policy):
    env = simpy.Environment()
    rng = random.Random(c.seed)
    graph = nx.Graph()
    workers = [f'CPU {i+1}' for i in range(c.cpus)] + [f'GPU {i+1}' for i in range(c.gpus)]
    load = dict.fromkeys(workers, 0)
    busy = load.copy()
    queues = {w: simpy.PriorityResource(env) for w in workers}
    weighted = workers + [w for w in workers if w.startswith('G')] * 2
    links, jobs, slices = [], [], []

    def connect(a, b, factor, delay):
        link = dict(a=a, b=b, rate=c.bandwidth*factor, delay=c.latency*delay, spans=[])
        links.append(link)
        graph.add_edge(a, b, link=link, lock=simpy.Resource(env))

    dual = c.topology == 'Dual fabric'
    if dual:
        connect('Source', 'A', 1, 1)
        connect('Source', 'B', 2, 2)
    for i, w in enumerate(workers):
        if dual:
            connect('A', w, 1 if i%2 else .5, 1)
            connect('B', w, 1 if i%2 else 2, 2)
        else:
            connect('Source', w, 1, 1)

    # Disallow new routes through A during the middle third of submissions.
    down = [c.tasks*20/3, c.tasks*40/3] if dual and c.outage else []

    def submit(i):
        size = rng.randint(1, 12)
        work = rng.randint(40, 350)
        parallel = rng.random() < .65
        priority = rng.randint(1, 5)
        def cost(w):
            return work if w.startswith('C') else work/4 if parallel else work*1.5

        def transfer(link):
            return size*8000/link['rate']

        def weight(a, b, edge):
            if down and down[0] <= env.now < down[1] and 'A' in (a,b):
                return None
            link = edge['link']
            return link['delay'] + (transfer(link) if c.routing == 'Transfer time' else 0)

        paths = nx.single_source_dijkstra_path(graph, 'Source', weight=weight)
        def edges(w):
            return [graph[a][b] for a,b in zip(paths[w], paths[w][1:])]

        def estimate(w):
            network = sum(e['link']['delay'] + transfer(e['link'])*(1+e['lock'].count+
                          len(e['lock'].queue)) for e in edges(w))
            return max(load[w], network) + cost(w)

        if policy == POLICIES[0]:
            w = workers[i%len(workers)]
        elif policy == POLICIES[1]:
            w = min(workers, key=load.get)
        elif policy == POLICIES[2]:
            w = weighted[i%len(weighted)]
        else:
            w = min(workers, key=estimate)

        remaining = cost(w)
        load[w] += remaining
        job = dict(id=i+1, worker=w, path=paths[w], mb=size, priority=priority,
                   parallel=parallel, submitted=env.now, compute=remaining)
        jobs.append(job)
        for edge in edges(w):
            link = edge['link']
            with edge['lock'].request() as req:
                yield req
                start = env.now
                yield env.timeout(transfer(link))
                link['spans'].append([start, env.now, i+1])
            yield env.timeout(link['delay'])
        job['ready'] = env.now
        rank = {'SJF': remaining, 'Priority': priority}.get(c.scheduler, 0)
        while remaining > 0:
            with queues[w].request(priority=rank) as req:
                yield req
                start = env.now
                duration = min(50, remaining) if c.scheduler == 'Round robin' else remaining
                yield env.timeout(duration)
                slices.append([start, env.now, w, i+1])
                busy[w] += duration
                remaining -= duration
                load[w] -= duration
        job['end'] = env.now

    def arrivals():
        for i in range(c.tasks):
            if i:
                yield env.timeout(20)
            env.process(submit(i))

    env.process(arrivals())
    env.run()
    total = env.now
    util = {w: 100*t/total for w,t in busy.items()}
    for link in links:
        link['util'] = 100*sum(b-a for a,b,_ in link['spans'])/total
    pressure = {**util, **{l['a']+' → '+l['b']:l['util'] for l in links}}
    return dict(policy=policy, total=total, throughput=c.tasks*1000/total,
                utilization=sum(util.values())/len(workers), util=util,
                delay=sum(j['ready']-j['submitted'] for j in jobs)/c.tasks,
                hottest=max(pressure, key=pressure.get), peak=max(pressure.values()),
                jobs=jobs, links=links, slices=slices, down=down)
