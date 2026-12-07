-- The shape of the API a user's own provider takes: Chat Completions, or Responses.
ALTER TABLE ai_settings ADD COLUMN format TEXT NOT NULL DEFAULT 'chat' CHECK (format IN ('chat', 'responses'));
