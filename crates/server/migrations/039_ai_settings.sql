-- The model config this build keeps, one per user (docs/ai.md#模型配置). A database the build that
-- keeps several migrated has only ai_configs; this puts back the table this one reads, with the config
-- in use there. The columns are in the order 002, 015, 033 and 036 leave them, which anything copying
-- the table row by row goes by.
CREATE TABLE IF NOT EXISTS ai_settings (
    user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    base_url TEXT NOT NULL,
    model TEXT NOT NULL,
    thinking TEXT NOT NULL CHECK (thinking IN ('off', 'low', 'high')),
    api_key BLOB NOT NULL,
    updated_at INTEGER NOT NULL,
    vision INTEGER NOT NULL DEFAULT 0 CHECK (vision IN (0, 1)),
    sealed INTEGER NOT NULL DEFAULT 1 CHECK (sealed IN (0, 1)),
    format TEXT NOT NULL DEFAULT 'chat' CHECK (format IN ('chat', 'responses'))
) STRICT;
INSERT OR IGNORE INTO ai_settings (user_id, provider, base_url, model, thinking, api_key, updated_at, vision, sealed, format)
SELECT user_id, provider, base_url, model, thinking, api_key, updated_at, vision, sealed, format FROM ai_configs WHERE active;
