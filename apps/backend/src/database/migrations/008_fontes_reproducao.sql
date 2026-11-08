ALTER TABLE reproducoes
  ADD COLUMN fonte_id UUID REFERENCES reproducoes(id),
  ADD COLUMN arquivo_hash TEXT,
  ADD COLUMN versao_processamento INTEGER,
  ADD COLUMN materializada_ate BIGINT NOT NULL DEFAULT 0;

ALTER TABLE reproducoes ADD CONSTRAINT reproducao_fonte_identidade CHECK (
  (arquivo_hash IS NULL AND versao_processamento IS NULL) OR
  (arquivo_hash IS NOT NULL AND versao_processamento IS NOT NULL AND fonte_id IS NOT NULL AND fonte_id = id)
);

CREATE UNIQUE INDEX reproducoes_arquivo_identidade
  ON reproducoes (arquivo_hash, versao_processamento)
  WHERE arquivo_hash IS NOT NULL;
