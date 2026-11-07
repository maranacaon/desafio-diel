CREATE TABLE reproducoes (
  id UUID PRIMARY KEY,
  iniciada_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE reproducao_atual (
  unico BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (unico),
  reproducao_id UUID NOT NULL REFERENCES reproducoes(id)
);

CREATE TABLE reproducao_lotes (
  reproducao_id UUID NOT NULL REFERENCES reproducoes(id),
  sequencia BIGINT NOT NULL CHECK (sequencia > 0),
  referencia TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (reproducao_id, sequencia)
);

CREATE TABLE reproducao_pacotes (
  reproducao_id UUID NOT NULL REFERENCES reproducoes(id),
  sequencia BIGINT NOT NULL,
  dev_id TEXT NOT NULL,
  packet_ts TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (reproducao_id, sequencia)
);

CREATE INDEX reproducao_pacotes_consulta
  ON reproducao_pacotes (reproducao_id, dev_id, packet_ts DESC, sequencia);

CREATE TABLE reproducao_leituras (
  reproducao_id UUID NOT NULL REFERENCES reproducoes(id),
  dev_id TEXT NOT NULL,
  ts TIMESTAMPTZ NOT NULL,
  sequencia BIGINT NOT NULL,
  temperatura REAL NOT NULL,
  PRIMARY KEY (reproducao_id, dev_id, ts, sequencia)
);
