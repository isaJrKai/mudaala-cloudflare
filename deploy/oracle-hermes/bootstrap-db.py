"""Apply tracked migrations and provision least-privilege Hermes DB logins."""
from __future__ import annotations

import os
from pathlib import Path

import psycopg
from psycopg import sql


def required(name: str) -> str:
    value = os.environ.get(name, "")
    if len(value) < 32:
        raise RuntimeError(f"{name} must contain at least 32 characters")
    return value


database_url = os.environ["DATABASE_URL"]
app_password = required("HERMES_APP_DB_PASSWORD")
worker_password = required("HERMES_WORKER_DB_PASSWORD")
migrations_dir = Path("/migrations")

with psycopg.connect(database_url, autocommit=True) as conn:
    conn.execute("CREATE SCHEMA IF NOT EXISTS intelligence")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS intelligence.migrations (
            name TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )

    for migration in sorted(migrations_dir.glob("*.sql")):
        if conn.execute(
            "SELECT 1 FROM intelligence.migrations WHERE name = %s",
            (migration.name,),
        ).fetchone():
            print(f"skip: {migration.name}")
            continue
        with conn.transaction():
            conn.execute(migration.read_text(encoding="utf-8"), prepare=False)
            conn.execute(
                "INSERT INTO intelligence.migrations (name) VALUES (%s)",
                (migration.name,),
            )
        print(f"applied: {migration.name}")

    # These login users inherit only the reviewed roles created by migrations.
    for role_name, password in (
        ("hermes_app", app_password),
        ("hermes_worker", worker_password),
    ):
        exists = conn.execute(
            "SELECT 1 FROM pg_roles WHERE rolname = %s",
            (role_name,),
        ).fetchone()
        statement = (
            sql.SQL("ALTER ROLE {} WITH LOGIN PASSWORD {}").format(
                sql.Identifier(role_name), sql.Literal(password)
            )
            if exists
            else sql.SQL("CREATE ROLE {} LOGIN PASSWORD {}").format(
                sql.Identifier(role_name), sql.Literal(password)
            )
        )
        conn.execute(statement)

    conn.execute("GRANT intelligence_app TO hermes_app")
    conn.execute("GRANT intelligence_worker TO hermes_worker")
    conn.execute("GRANT intelligence_admin TO hermes_worker")

    missing = conn.execute(
        """
        SELECT object_name
        FROM (VALUES
            ('intelligence.hermes_tasks'),
            ('intelligence.hermes_nonces'),
            ('intelligence.hermes_audit'),
            ('intelligence.hermes_receipts'),
            ('intelligence.migrations')
        ) AS required(object_name)
        WHERE to_regclass(object_name) IS NULL
        """
    ).fetchall()
    if missing:
        raise RuntimeError("Hermes migrations incomplete; required objects are missing")

print("Hermes database bootstrap complete; runtime roles are least-privilege.")
