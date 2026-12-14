CREATE TABLE admins (
  email TEXT PRIMARY KEY
);

CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  join_code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE participants (
  id INTEGER PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,                 -- lowercased
  wishlist TEXT NOT NULL DEFAULT '',   -- one item per line
  wishlist_notified_at INTEGER,        -- last time their Santa was texted about an update
  UNIQUE (event_id, email)
);

-- Pairs who must not draw each other (either direction). Stored with a_id < b_id.
CREATE TABLE exclusions (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  a_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  b_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, a_id, b_id)
);

-- An event is "drawn" exactly when it has rows here.
CREATE TABLE matches (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  giver_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  receiver_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, giver_id)
);

-- At most one live code per email; a new code replaces the old one.
CREATE TABLE otp_codes (
  email TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);
