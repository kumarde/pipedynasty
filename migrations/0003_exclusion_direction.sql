-- Exclusions can now be one-way. A row means "a_id can't give to b_id"; when mutual = 1 it also
-- means "b_id can't give to a_id", and the pair is stored with a_id < b_id.
-- Existing rows were all two-way, so they default to mutual = 1.
ALTER TABLE exclusions ADD COLUMN mutual INTEGER NOT NULL DEFAULT 1;
