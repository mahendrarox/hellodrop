"""Apply ordered Studio SQL files, or roll back the last empty migration.

Requires psycopg 3. Supply the connection through standard PostgreSQL environment
variables. A transaction and advisory lock serialize version checks and DDL.
"""
import argparse
import hashlib
from pathlib import Path

import psycopg

ROOT = Path(__file__).resolve().parents[1] / "db/slice1"


def migrate(conn, rollback=False):
    files = sorted(ROOT.glob("*.up.sql"))
    with conn.transaction():
        conn.execute("SELECT pg_advisory_xact_lock(425, 432)")
        conn.execute("""CREATE TABLE IF NOT EXISTS public.hd_schema_versions
                     (version text PRIMARY KEY, checksum text NOT NULL,
                      applied_at timestamptz NOT NULL DEFAULT now())""")
        applied = conn.execute("SELECT version,checksum FROM public.hd_schema_versions ORDER BY version").fetchall()
        manifest = [(f.name[:-7], hashlib.sha256(f.read_bytes()).hexdigest()) for f in files]
        if manifest[:len(applied)] != applied:
            raise ValueError("Migration history differs from ordered files")
        if rollback:
            if applied:
                version = applied[-1][0]
                conn.execute((ROOT / (version + ".down.sql")).read_text())
                conn.execute("DELETE FROM public.hd_schema_versions WHERE version=%s", (version,))
            return
        for version, checksum in manifest[len(applied):]:
            conn.execute((ROOT / (version + ".up.sql")).read_text())
            conn.execute("INSERT INTO public.hd_schema_versions(version,checksum) VALUES (%s,%s)", (version, checksum))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--rollback-last", action="store_true")
    args = parser.parse_args()
    with psycopg.connect() as connection:
        migrate(connection, args.rollback_last)
