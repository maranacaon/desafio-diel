ALTER TABLE usuarios ADD COLUMN senha_hash TEXT;

CREATE TABLE sessoes (
  token_hash TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em TIMESTAMPTZ NOT NULL
);

CREATE INDEX sessoes_usuario_idx ON sessoes (usuario_id);
