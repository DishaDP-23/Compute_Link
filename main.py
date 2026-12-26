import json
import sqlite3
from pathlib import Path
from contextlib import closing
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from engine import Config, POLICIES, simulate

root = Path(__file__).resolve().parent
app = FastAPI(title='ComputeLink')


def database():
    db = sqlite3.connect(root/'runs.sqlite')
    db.execute('CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, stamp DEFAULT CURRENT_TIMESTAMP, config TEXT, best TEXT)')
    return db


@app.get('/history')
def history():
    with closing(database()) as db:
        return [dict(id=i, stamp=t, config=json.loads(c), best=b)
                for i,t,c,b in db.execute('SELECT * FROM runs ORDER BY id DESC LIMIT 20')]


@app.post('/simulate')
def run(config: Config):
    results = [simulate(config, p) for p in POLICIES]
    winner = min(results, key=lambda r:r['total'])
    with closing(database()) as db, db:
        db.execute('INSERT INTO runs(config,best) VALUES (?,?)',
                   (config.model_dump_json(), winner['policy']))
    return results


app.mount('/', StaticFiles(directory=root/'web', html=True), name='web')
