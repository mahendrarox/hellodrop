SET LOCAL lock_timeout='3s';
LOCK TABLE hd_studio.test_run,hd_studio.review_offer IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM hd_studio.review_offer) OR EXISTS(SELECT FROM hd_studio.test_run WHERE catalog)
 THEN RAISE EXCEPTION 'Preserve decisions and orders'; END IF;
END $$;
DROP FUNCTION hd_studio.publication_list(),hd_studio.review_media(uuid,integer,text);
DROP FUNCTION hd_studio.checkout_target(text);
DROP TRIGGER match_catalog_orders ON hd_studio.test_run;
DROP FUNCTION hd_studio.bind_catalog_orders();
DROP TABLE hd_studio.active_pickup;
DROP TABLE hd_studio.catalog_identity;
DROP FUNCTION hd_studio.market_versions(),hd_studio.stop_sales(uuid,integer),hd_studio.publish_review(uuid,integer,uuid),
 hd_studio.accept_review(uuid,integer,uuid),hd_studio.review_queue(),hd_studio.request_review(uuid,integer),
 hd_studio.review_terms(uuid,integer);
DROP TABLE hd_studio.review_offer;
DROP INDEX hd_studio.test_run_one_current;
ALTER TABLE hd_studio.test_run DROP COLUMN catalog;
CREATE UNIQUE INDEX test_run_one_current ON hd_studio.test_run(singleton) WHERE singleton;
