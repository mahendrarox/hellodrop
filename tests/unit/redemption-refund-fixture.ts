// #321 disposable fixture. Distinct authenticated DB login per cashier/admin,
// no broad table access. Only native/local tests use these synthetic roles.
import {setupReservationFixture} from "./reservation-fixture";
export const setupRedemptionFixture=setupReservationFixture.replace("('second-tray')","('second-tray'),('pickup-tray'),('closure-tray'),('noshow-tray')")
  .replace("else 25 end","else 60 end").replace("12 seconds","18 seconds")+ `
create role test_cashier login; create role test_outside_cashier login; create role test_refund_admin login;
grant usage on schema hd_inventory to test_cashier,test_outside_cashier,test_refund_admin;
insert into hd_inventory.cuisines(slug,label) values('other','Other');
insert into hd_inventory.restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
 select a.id,c.id,'other','Other seller','Other address','active',now() from hd_inventory.areas a cross join hd_inventory.cuisines c where c.slug='other';
insert into hd_inventory.cashier_principals(login_oid,login_name,principal_id,role,restaurant_id,valid_until)
 select r.oid,r.rolname,gen_random_uuid(),v.kind,case when v.kind='cashier' then s.id end,now()+interval '2 days'
 from (values('test_cashier','cashier','seller'),('test_outside_cashier','cashier','other'),('test_refund_admin','admin','seller')) v(login_name,kind,slug)
 join pg_catalog.pg_roles r on r.rolname=v.login_name join hd_inventory.restaurants s on s.slug=v.slug;
grant execute on function hd_inventory.redeem_test_pass(text,uuid,timestamptz),hd_inventory.cannot_fulfil_test_pass(text,text),
 hd_inventory.issue_test_pickup_list(uuid),hd_inventory.test_pickup_list_status(uuid),hd_inventory.close_test_restaurant(uuid,uuid) to test_cashier,test_outside_cashier;
grant execute on function hd_inventory.cancel_test_run(uuid),hd_inventory.close_test_restaurant(uuid,uuid),hd_inventory.admin_refund_test_claim(uuid,text,boolean),
 hd_inventory.admin_find_test_claims(text),hd_inventory.admin_test_incidents(text,uuid),hd_inventory.admin_resolve_test_incident(text,text),
 hd_inventory.admin_open_test_incident(uuid,text) to test_refund_admin;
grant execute on function hd_inventory.enqueue_test_payment(jsonb),hd_inventory.process_test_payment(text),
 hd_inventory.lease_test_refund(),hd_inventory.finish_test_refund(text,uuid,jsonb),hd_inventory.defer_test_refund(text,uuid),
 hd_inventory.expire_test_no_shows(uuid) to test_worker;
`;
