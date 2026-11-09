ALTER TABLE temperatura_externa ADD COLUMN uf CHAR(2);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM temperatura_externa t
    LEFT JOIN (
      SELECT cidade, min(uf) AS uf
      FROM lojas
      GROUP BY cidade
      HAVING count(DISTINCT uf) = 1
    ) l ON l.cidade = t.cidade
    WHERE t.uf IS NULL AND l.uf IS NULL
  ) THEN
    RAISE EXCEPTION 'Não foi possível determinar a UF de todas as temperaturas externas existentes.';
  END IF;
END;
$$;

UPDATE temperatura_externa t
SET uf = l.uf
FROM (
  SELECT cidade, min(uf) AS uf
  FROM lojas
  GROUP BY cidade
  HAVING count(DISTINCT uf) = 1
) l
WHERE t.cidade = l.cidade AND t.uf IS NULL;

ALTER TABLE temperatura_externa ALTER COLUMN uf SET NOT NULL;
ALTER TABLE temperatura_externa DROP CONSTRAINT temperatura_externa_pkey;
ALTER TABLE temperatura_externa ADD PRIMARY KEY (cidade, uf, ts);
