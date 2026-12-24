"""Run against a new, disposable local postgres database with psycopg 3."""
import os
import sys
from pathlib import Path
from uuid import uuid4

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from studio_migrate import migrate

if os.environ.get("PGHOST") != "127.0.0.1":
    raise SystemExit("Use a disposable loopback PostgreSQL instance")

with psycopg.connect(autocommit=True) as db:
    db.execute("CREATE ROLE service_role")
    db.execute("CREATE ROLE customer")
    db.execute("CREATE TABLE hd_pilot_runs (id text PRIMARY KEY, original_code text)")
    db.execute("INSERT INTO hd_pilot_runs VALUES ('legacy-paid','original')")
    migrate(db)
    migrate(db)
    migrate(db, rollback=True)
    assert db.execute("SELECT original_code FROM hd_pilot_runs").fetchone() == ("original",)
    migrate(db)
    a, b, one, two = [uuid4() for _ in range(4)]
    db.execute("INSERT INTO hd_studio.restaurant VALUES (%s, %s), (%s, %s)", (a,'{"price":25}',b,'{"price":45}'))
    sql = "SELECT hd_studio.save_draft(%s,%s,%s,%s)"
    db.execute("SET ROLE service_role")
    assert db.execute(sql, (a,one,0,'{}')).fetchone() == (1,)
    assert db.execute(sql, (b,two,0,'{}')).fetchone() == (1,)
    assert db.execute(sql, (a,one,1,'{"title":"Taco"}')).fetchone() == (2,)
    db.execute("SELECT hd_studio.confirm_draft(%s,%s,2,%s)", (a,one,uuid4()))
    assert db.execute("SELECT restaurant_confirmed FROM hd_studio.read_draft(%s,%s)", (a,one)).fetchone() == (True,)
    assert db.execute("SELECT * FROM hd_studio.read_draft(%s,%s)", (b,one)).fetchall() == []
    for scope in (a,b):
        try:
            db.execute(sql, (scope,one,1 if scope==a else 2,'{}'))
        except psycopg.errors.RaiseException as error:
            assert error.diag.message_primary == "This Drop changed. Reload."
        else:
            raise AssertionError("unauthorized or stale edit accepted")
    db.execute("RESET ROLE")
    db.execute("UPDATE hd_studio.restaurant SET defaults='{}'")
    assert db.execute("SELECT terms->>'price' FROM hd_studio.drop_version ORDER BY 1").fetchall() == [('25',),('25',),('45',)]
    db.execute("SET ROLE customer")
    try:
        db.execute(sql,(a,one,2,'{}'))
    except psycopg.errors.InsufficientPrivilege:
        pass
    else:
        raise AssertionError("customer could write")
    db.execute("RESET ROLE")
    assert db.execute("SELECT count(*) FROM hd_studio.customer_order").fetchone() == (0,)
    try:
        migrate(db, rollback=True)
    except psycopg.errors.RaiseException:
        pass
    else:
        raise AssertionError("populated rollback discarded records")
print("Migration, idempotence, rollback, legacy row, isolated versions and role checks passed.")
