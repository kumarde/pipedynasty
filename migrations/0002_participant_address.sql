-- Mailing address, as JSON ({line1, line2, city, region, postal, country}); NULL when not given.
-- Only the participant, their Santa and admins ever see it.
ALTER TABLE participants ADD COLUMN address TEXT;
