#!/bin/sh
# Prepara o banco: migrations, cadastro, telemetria (só na primeira vez) e clima externo.
set -eu

run() { node -r ts-node/register "$1"; }

run src/database/migrate.ts
run src/database/seed-cadastro.ts

has_replay=$(node -e "
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.query('SELECT 1 FROM reproducao_atual')
  .then((r) => console.log(r.rowCount))
  .finally(() => pool.end());
")

if [ "$has_replay" = "0" ]; then
  run src/telemetry/ingest-cli.ts
else
  echo "telemetria já ingerida; para reproduzir de novo: docker compose run --rm setup node -r ts-node/register src/telemetry/ingest-cli.ts"
fi

# A Open-Meteo exige internet; sem ela o dashboard funciona sem a linha externa.
run src/weather/weather-cli.ts || echo "aviso: temperatura externa não carregada"
