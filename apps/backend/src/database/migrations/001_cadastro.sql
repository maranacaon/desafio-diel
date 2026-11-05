CREATE TABLE clientes (
  id        TEXT PRIMARY KEY,
  nome      TEXT NOT NULL,
  segmento  TEXT NOT NULL
);

CREATE TABLE lojas (
  id                     TEXT PRIMARY KEY,
  cliente_id             TEXT NOT NULL REFERENCES clientes (id),
  nome                   TEXT NOT NULL,
  tipo                   TEXT NOT NULL,
  cidade                 TEXT NOT NULL,
  uf                     CHAR(2) NOT NULL,
  latitude               DOUBLE PRECISION NOT NULL,
  longitude              DOUBLE PRECISION NOT NULL,
  fuso_horario           TEXT NOT NULL,
  horario_funcionamento  JSONB NOT NULL
);
CREATE INDEX lojas_cliente_idx ON lojas (cliente_id);

CREATE TABLE ambientes (
  id                     TEXT PRIMARY KEY,
  loja_id                TEXT NOT NULL REFERENCES lojas (id),
  nome                   TEXT NOT NULL,
  conforto_min_c         NUMERIC(4, 1) NOT NULL,
  conforto_max_c         NUMERIC(4, 1) NOT NULL,
  horario_funcionamento  JSONB NOT NULL,
  CHECK (conforto_min_c < conforto_max_c)
);
CREATE INDEX ambientes_loja_idx ON ambientes (loja_id);

-- Um dispositivo monitora um ambiente; o vínculo é separado para permitir troca de hardware.
CREATE TABLE dispositivos (
  dev_id       TEXT PRIMARY KEY,
  ambiente_id  TEXT NOT NULL UNIQUE REFERENCES ambientes (id)
);

CREATE TABLE usuarios (
  id          TEXT PRIMARY KEY,
  nome        TEXT NOT NULL,
  email       TEXT NOT NULL UNIQUE,
  perfil      TEXT NOT NULL CHECK (perfil IN ('admin_diel', 'gestor_cliente', 'gerente_loja')),
  cliente_id  TEXT REFERENCES clientes (id),
  CHECK ((perfil = 'admin_diel') = (cliente_id IS NULL))
);

-- Escopo de lojas dos gerentes (N:N).
CREATE TABLE usuario_lojas (
  usuario_id  TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
  loja_id     TEXT NOT NULL REFERENCES lojas (id),
  PRIMARY KEY (usuario_id, loja_id)
);
