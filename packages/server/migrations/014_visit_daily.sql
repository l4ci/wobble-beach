-- Permanent daily totals of the visit tables. `day` is a UTC day as YYYY-MM-DD; a day has totals once its `visits` row exists.
-- Generic (metric, key) rows: a later metric needs no migration.
CREATE TABLE visit_daily (
 day text NOT NULL CHECK(day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 metric text NOT NULL,
 key text NOT NULL,
 value bigint NOT NULL,
 PRIMARY KEY(day, metric, key)
);
