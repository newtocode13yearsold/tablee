-- Avis Google : on garde seulement l'identifiant Google du resto (permis par Google)
-- et le compte des appels du jour, pour ne jamais dépasser la part gratuite.
CREATE TABLE IF NOT EXISTS gplace (
  rid TEXT PRIMARY KEY,       -- identifiant OpenStreetMap
  place TEXT NOT NULL,        -- identifiant Google, '' si introuvable
  checked INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gusage (
  day TEXT PRIMARY KEY,       -- AAAA-MM-JJ
  n INTEGER NOT NULL
);
