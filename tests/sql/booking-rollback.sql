begin;
set local role service_role;
do $$
declare h uuid; w uuid; j uuid; a uuid; b uuid; result jsonb; skill text:='qa_'||substr(gen_random_uuid()::text,1,8);
begin
 insert into public.users(phone,user_type,is_active) values ('qa'||substr(gen_random_uuid()::text,1,8),'hirer',true) returning id into h;
 insert into public.users(phone,user_type,is_active) values ('qa'||substr(gen_random_uuid()::text,1,8),'worker',true) returning id into w;
 insert into public.worker_profiles(id,trade_primary,is_online,is_available,latitude,longitude) values(w,skill,true,true,13.08,80.27);
 if not exists(select 1 from public.get_nearby_workers(13.08,80.27,skill,15) where id=w) then raise exception 'discovery'; end if;
 insert into public.jobs(hirer_id,trade,job_type,urgency,status,scheduled_for,latitude,longitude,expires_at)
 values(h,skill,'scheduled','normal','searching',now()+interval '1 day',13.08,80.27,now()+interval '45 seconds') returning id into j;
 insert into public.dispatch_sessions(job_id,trade,status) values(j::text,skill,'searching');
 insert into public.job_alerts(job_id,worker_id,status,payout_amount,expires_at) values(j,w,'pending',350,now()+interval '45 seconds') returning id into a;
 result:=public.accept_job_atomic(a,w);
 b:=(result->>'booking_id')::uuid;
 if b is null or (public.accept_job_atomic(a,w)->>'success') is distinct from 'false' then raise exception 'accept';end if;
 begin
   insert into public.bookings(hirer_id,worker_id,status,scheduled_for) values(h,w,'accepted',now()+interval '25 hours');
   raise exception 'double booking';
 exception when exclusion_violation then null; end;
 insert into public.tracking_sessions(booking_id,worker_id,status,worker_lat,worker_lng,dest_lat,dest_lng,otp)
 select id,w,'en_route',13.09,80.28,13.08,80.27,otp from public.bookings where id=b;
 update public.bookings set status='en_route',departed_at=now() where id=b;
 update public.bookings set status='arrived',arrived_at=now() where id=b;
 update public.bookings set status='quote_sent',worker_diagnosis='fixture',worker_quote=300,parts_cost=50,quote_sent_at=now() where id=b;
 update public.bookings set status='arrived',total_amount=350,quote_approved_at=now() where id=b;
 update public.tracking_sessions set status='working' where booking_id=b;
 update public.bookings set status='in_progress',started_at=now() where id=b;
 update public.bookings set status='completed',completed_at=now() where id=b;
 update public.bookings set checkout_mode='test',payment_status='order_created',razorpay_order_id='fixture-'||b::text where id=b;
 update public.bookings set payment_status='captured',razorpay_payment_id='fixture-'||b::text where id=b and payment_status='order_created';
 if not found then raise exception 'checkout';end if;
 insert into public.reviews(booking_id,reviewer_id,worker_id,rating,comment,is_visible) values(b,h,w,5,'rollback only',true);
end $$;
select true as isolated_booking_pass;
rollback;
