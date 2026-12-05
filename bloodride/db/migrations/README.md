# Migrations

One rule: **a migration that has been applied anywhere is never edited again.** Change your mind with
the next number, not by rewriting history. Five people share this database.

```
0001_schema_version.sql     what exists, and since when
0002_add_whatever.sql       your change
```

Every migration ends by recording itself:

```sql
INSERT INTO schema_version (version) VALUES ('0002_add_whatever');
```

`SELECT * FROM schema_version ORDER BY version;` answers "what is this database?" without asking
anyone. Write it so it is safe to run on a database that already has the baseline (add a column, add a
table, replace a function). `db/build.sh` applies them in numeric order to an empty database; a live
database is migrated by running the new files by hand, which is why they must be small.
