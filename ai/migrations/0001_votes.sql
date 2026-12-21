-- Listes « on mange où ? » partagées entre amis, et leurs votes.
CREATE TABLE IF NOT EXISTS lists (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  ids TEXT NOT NULL,          -- JSON : identifiants OpenStreetMap des restos
  created INTEGER NOT NULL    -- secondes depuis 1970
);
CREATE TABLE IF NOT EXISTS votes (
  list TEXT NOT NULL,
  rid TEXT NOT NULL,
  voter TEXT NOT NULL,        -- nombre au hasard tiré par le navigateur, pas une personne
  name TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (list, rid, voter)
);
CREATE INDEX IF NOT EXISTS lists_created ON lists (created);
