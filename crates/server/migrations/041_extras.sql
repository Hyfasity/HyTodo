-- The things that are not tasks (docs/design/extras.md): the days counted down to or up from, habits
-- and their check-ins, focus sessions. One table, told apart by kind; each as the model has it, in
-- JSON, so that what an extra carries can grow without a migration of its own.
CREATE TABLE extras (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX extras_owner ON extras (owner_id, kind);
