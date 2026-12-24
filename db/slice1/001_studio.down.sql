-- Refuse to discard work. Restore a verified backup for a populated database.
DO $$ BEGIN
  IF EXISTS (SELECT FROM hd_studio.restaurant) THEN
    RAISE EXCEPTION 'Rollback would discard Studio records';
  END IF;
END $$;
DROP FUNCTION hd_studio.read_draft(uuid,uuid), hd_studio.confirm_draft(uuid,uuid,integer,uuid);
DROP FUNCTION hd_studio.save_draft(uuid,uuid,integer,jsonb);
DROP TABLE hd_studio.customer_order, hd_studio.restaurant_confirmation, hd_studio.drop_version, hd_studio.drop_draft, hd_studio.restaurant;
DROP SCHEMA hd_studio;
