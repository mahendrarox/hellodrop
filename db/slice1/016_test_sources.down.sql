-- Keep the historical evidence in test_run.
DROP TRIGGER keep_test_sources ON hd_studio.test_run;
DROP FUNCTION hd_studio.keep_test_sources();
