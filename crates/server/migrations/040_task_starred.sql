-- A task kept in sight, starred (docs/design.md#星标).
ALTER TABLE tasks ADD COLUMN starred INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0, 1));
