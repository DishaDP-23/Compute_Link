import unittest
from engine import Config, POLICIES, simulate


class TestSimulation(unittest.TestCase):
    def check_schedule(self, spans):
        spans = sorted(spans)
        for previous, current in zip(spans, spans[1:]):
            self.assertLessEqual(previous[1], current[0])

    def test_resources(self):
        for scheduler in ['FCFS', 'Priority', 'SJF', 'Round robin']:
            for policy in POLICIES:
                r = simulate(Config(scheduler=scheduler), policy)
                self.assertEqual(len(r['jobs']), 120)
                self.assertEqual(max(j['end'] for j in r['jobs']), r['total'])
                for j in r['jobs']:
                    self.assertAlmostEqual(j['compute'], sum(b-a for a,b,w,i in r['slices'] if i == j['id']))
                for w in r['util']:
                    self.check_schedule([s for s in r['slices'] if s[2] == w])
                for link in r['links']:
                    self.check_schedule(link['spans'])

    def test_single(self):
        r = simulate(Config(topology='Star', tasks=1, cpus=1, gpus=0), POLICIES[0])
        j = r['jobs'][0]
        self.assertEqual(r['total'], j['mb']*8 + 5 + j['compute'])

    def test_recovery(self):
        r = simulate(Config(outage=True, routing='Latency'), POLICIES[0])
        for j in r['jobs']:
            self.assertEqual(j['path'][1], 'B' if 800 <= j['submitted'] < 1600 else 'A')

    def test_seed(self):
        self.assertEqual(simulate(Config(), POLICIES[3]), simulate(Config(), POLICIES[3]))
