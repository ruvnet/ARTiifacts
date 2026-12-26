-- The Daily board of terds.ruv.io (D1 database "angry-terds-daily", bound to the Worker as DB). See daily.js.
-- One row is one device's best game of one day's stage under one set of rules, as the game's own replay code.
CREATE TABLE IF NOT EXISTS daily (
  day   INTEGER NOT NULL,   -- days since 1 January 2026 on the player's calendar, read from the code
  sim   TEXT    NOT NULL,   -- fingerprint of the physics and stages of the build that made the run
  who   TEXT    NOT NULL,   -- 20 hex digits: a hash of the random key the device made. No name, no address.
  score INTEGER NOT NULL,   -- what the code claims. Every copy of the game replays the code before it shows the row.
  code  TEXT    NOT NULL,   -- the replay code ("ATR1..."): the day, the score and every throw
  at    INTEGER NOT NULL,   -- seconds since 1970 when the row was last bettered
  PRIMARY KEY (day, sim, who)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS daily_top ON daily (day, sim, score DESC, at);
-- the same throws are on a board once: whoever copies a row's code and posts it as theirs is refused
CREATE UNIQUE INDEX IF NOT EXISTS daily_code ON daily (day, sim, code);
