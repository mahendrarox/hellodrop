-- Rollback removes only the new read function. No consent, order, receipt or member rows are changed.
SET LOCAL lock_timeout='3s';
DROP FUNCTION hd_studio.paid_alert_member(uuid,integer,uuid,text);
