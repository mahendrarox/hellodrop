-- #535: remove the read-only index; no history or records are changed.
SET LOCAL lock_timeout='3s';
DROP FUNCTION hd_studio.archived_index(uuid);
