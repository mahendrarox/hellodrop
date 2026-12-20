// #319 synthetic isolated fixture. No hosted credentials or database URLs.
export const setupReservationFixture = `
insert into hd_inventory.areas(slug,name,time_zone) values('north','North','America/Chicago');
insert into hd_inventory.cuisines(slug,label) values('food','Food');
insert into hd_inventory.restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
 select a.id,c.id,'seller','Synthetic seller','Synthetic address','active',now() from hd_inventory.areas a cross join hd_inventory.cuisines c;
insert into hd_inventory.drops(restaurant_id,slug,dish_key,status)
 select id,d.slug,d.slug,'active' from hd_inventory.restaurants cross join (values('family-tray'),('second-tray')) d(slug);
insert into hd_inventory.drop_runs(drop_id,run_number,name,description,includes,allergens,price_cents,quantity,
 opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url)
 select id,1,'Family Biryani','Chicken and rice.',array['1 tray'],array['milk'],2500,
 case when slug='family-tray' then 5 else 25 end,clock_timestamp()+interval '12 seconds',now()+interval '1 day',
 now()+interval '2 days',now()+interval '3 days','Pickup',30,'clip.mp4','poster.jpg' from hd_inventory.drops;
update hd_inventory.drop_runs set max_units_per_phone=2 where quantity=25;
create role test_restaurant login; create role test_founder login;
create role test_checkout login; create role test_worker login;
grant usage on schema hd_inventory to test_restaurant,test_founder,test_checkout,test_worker;
grant execute on function hd_inventory.confirm_offer(uuid,uuid) to test_restaurant;
grant execute on function hd_inventory.authorize_offer(uuid,uuid) to test_founder;
grant execute on function hd_inventory.reserve_test_hold(uuid,text,text,uuid,int) to test_checkout;
grant execute on function hd_inventory.attach_test_session(uuid,text,text),hd_inventory.release_expired_test_session(uuid,text),hd_inventory.test_recovery_candidates() to test_worker;
insert into hd_inventory.approval_principals(login_oid,login_name,principal_id,decision_role,restaurant_id,valid_until)
 select l.oid,l.rolname,gen_random_uuid(),v.kind,case when v.kind='restaurant' then r.id end,now()+interval '1 day'
 from (values ('test_restaurant','restaurant'),('test_founder','founder')) v(login,kind)
 join pg_roles l on l.rolname=v.login cross join hd_inventory.restaurants r;
`;
