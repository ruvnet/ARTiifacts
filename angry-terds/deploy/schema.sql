-- The Daily board of terds.ruv.io (D1 database "angry-terds-daily", bound to the Worker as DB). See daily.js.
-- One row is one device's best game of one day's stage under one set of rules, as the game's own replay code.
CREATE TABLE IF NOT EXISTS daily (
  day   INTEGER NOT NULL,   -- days since 1 January 2026 on the player's calendar, read from the code
  sim   TEXT    NOT NULL,   -- fingerprint of the physics and stages of the build that made the run
  who   TEXT    NOT NULL,   -- 20 hex digits: a hash of the random key the device made. No name, no address.
  score INTEGER NOT NULL,   -- what the code claims. Every copy of the game replays the code before it shows the row.
  code  TEXT    NOT NULL,   -- the replay code ("ATR1..."): the day, the score and every throw
  run   TEXT    NOT NULL,   -- 32 hex digits: a hash of the throws alone, whatever score and stars the code claims
  at    INTEGER NOT NULL,   -- seconds since 1970 when the row was last bettered
  PRIMARY KEY (day, sim, who)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS daily_top ON daily (day, sim, score DESC, at);
-- the same throws are on a board once: whoever copies a row's game and posts it as theirs is refused
CREATE UNIQUE INDEX IF NOT EXISTS daily_run ON daily (day, sim, run);
-- how many rows a board holds, kept beside the rows so that the cap costs one read and not a count of thousands
CREATE TABLE IF NOT EXISTS boards (
  day INTEGER NOT NULL, sim TEXT NOT NULL, n INTEGER NOT NULL,
  PRIMARY KEY (day, sim)
) WITHOUT ROWID;
