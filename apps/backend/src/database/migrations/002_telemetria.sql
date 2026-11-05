CREATE EXTENSION IF NOT EXISTS timescaledb;

-- Dado cru: um registro por pacote, exatamente como chegou. Sem FK para dispositivos,
-- pois a rede envia pacotes de dispositivos não cadastrados (ex.: IOT099).
-- A chave (dev_id, packet_ts, payload_hash) torna a reingestão idempotente e ainda
-- preserva pacotes com mesmo timestamp e conteúdo diferente para análise posterior.
CREATE TABLE telemetria_bruta (
  packet_ts      TIMESTAMPTZ NOT NULL,
  dev_id         TEXT NOT NULL,
  payload_hash   TEXT NOT NULL,
  gmt            SMALLINT NOT NULL,
  sampling_time  SMALLINT NOT NULL,
  temperaturas   REAL[] NOT NULL,
  saved_data     BOOLEAN NOT NULL DEFAULT FALSE,
  seq            BIGINT NOT NULL,
  ingested_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (dev_id, packet_ts, payload_hash)
);

SELECT create_hypertable('telemetria_bruta', 'packet_ts', chunk_time_interval => INTERVAL '1 day');

ALTER TABLE telemetria_bruta SET (
  timescaledb.compress,
  timescaledb.compress_segmentby = 'dev_id',
  timescaledb.compress_orderby = 'packet_ts DESC'
);
SELECT add_compression_policy('telemetria_bruta', INTERVAL '7 days');

-- Série tratada: uma amostra por (dispositivo, instante), já sem duplicatas e espúrios.
CREATE TABLE leituras_tratadas (
  ts           TIMESTAMPTZ NOT NULL,
  dev_id       TEXT NOT NULL,
  temperatura  REAL NOT NULL,
  PRIMARY KEY (dev_id, ts)
);

SELECT create_hypertable('leituras_tratadas', 'ts', chunk_time_interval => INTERVAL '7 days');

-- Temperatura externa horária por cidade (Open-Meteo).
CREATE TABLE temperatura_externa (
  ts           TIMESTAMPTZ NOT NULL,
  cidade       TEXT NOT NULL,
  temperatura  REAL NOT NULL,
  PRIMARY KEY (cidade, ts)
);
