-- Proposed rollback. Preserve a tested private backup before removing receipts.
SET LOCAL lock_timeout='3s';
DROP FUNCTION hd_studio.alert_join(uuid,text,text,text,text,text,text,text,text,text,boolean),
 hd_studio.alert_check(text),hd_studio.alert_limit(text,text);
DROP TABLE hd_studio.alert_browser,hd_studio.alert_receipt,hd_studio.alert_attempt;
DROP TABLE hd_studio.alert_member;
