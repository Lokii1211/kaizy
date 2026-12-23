begin;
set local role service_role;
do $$
declare h uuid; w uuid; j uuid; a uuid; b uuid; result jsonb; urgent uuid; second_alert uuid; skill text:='qa_'||substr(gen_random_uuid()::text,1,8);
begin
 insert into public.users(phone,user_type,is_active) values ('qa'||substr(gen_random_uuid()::text,1,8),'hirer',true) returning id into h;
 insert into public.users(phone,user_type,is_active) values ('qa'||substr(gen_random_uuid()::text,1,8),'worker',true) returning id into w;
 insert into public.worker_profiles(id,trade_primary,is_online,is_available,latitude,longitude) values(w,skill,true,true,13.08,80.27);
 if not exists(select 1 from public.get_nearby_workers(13.08,80.27,skill,15) where id=w) then raise exception 'discovery'; end if;
 insert into public.jobs(hirer_id,trade,job_type,urgency,status,scheduled_for,latitude,longitude,expires_at)
 values(h,skill,'scheduled','normal','searching',((now() at time zone 'Asia/Kolkata')::date+1+time '18:00') at time zone 'Asia/Kolkata',13.08,80.27,now()+interval '45 seconds') returning id into j;
 insert into public.dispatch_sessions(job_id,trade,status) values(j::text,skill,'searching');
 insert into public.job_alerts(job_id,worker_id,status,payout_amount,expires_at) values(j,w,'pending',350,now()+interval '45 seconds') returning id into a;
 result:=public.accept_job_atomic(a,w);
 b:=(result->>'booking_id')::uuid;
 if b is null or (public.accept_job_atomic(a,w)->>'success') is distinct from 'false' then raise exception 'accept';end if;
 begin
   insert into public.bookings(hirer_id,worker_id,status,scheduled_for) values(h,w,'accepted',(select scheduled_for from public.bookings where id=b)+interval '1 hour');
   raise exception 'double booking';
 exception when exclusion_violation then null; end;
 if (select extract(hour from scheduled_for at time zone 'Asia/Kolkata') from public.bookings where id=b) is distinct from 18 then raise exception 'IST appointment'; end if;
 update public.users set name='QA customer' where id=h;
 insert into public.saved_locations(user_id,label,address,latitude,longitude) values(h,'Home','QA only',13.08,80.27);
 insert into public.messages(booking_id,sender_id,message_type,content,is_read) values(b,h,'text','Evening visit?',false),(b,w,'text','Confirmed',false);
 if (select count(*) from public.messages where booking_id=b)<>2 then raise exception 'chat';end if;
 if public.kaizy_request_closure(h,'fixture')<>'busy' then raise exception 'active job';end if;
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
 insert into public.reviews(booking_id,reviewer_id,worker_id,rating,comment,is_visible) values(b,h,w,5,'rollback only',false);
 insert into public.hirer_reviews(booking_id,reviewer_id,hirer_id,rating,comment) values(b,w,h,3,'rollback only');
 insert into public.jobs(hirer_id,trade,job_type,urgency,status,latitude,longitude,expires_at)
 values(h,skill,'sos','emergency','searching',13.08,80.27,now()+interval '45 seconds') returning id into urgent;
 insert into public.job_alerts(job_id,worker_id,status,payout_amount,expires_at) values(urgent,w,'pending',350,now()+interval '45 seconds') returning id into second_alert;
 insert into public.notifications(user_id,type,title,body,data) values(w,'JOB_ALERT','SOS','QA','{}');
 result:=public.accept_job_atomic(second_alert,w);
 if (result->>'success') is distinct from 'true' then raise exception 'SOS';end if;
 update public.bookings set status='cancelled' where job_id=urgent;
 if public.kaizy_request_closure(w,'fixture')<>'pending_review' or public.kaizy_request_closure(h,'fixture')<>'pending_review' then raise exception 'closure';end if;
 if exists(select 1 from public.users where id in (h,w) and is_active) or exists(select 1 from public.worker_profiles where id=w and is_online) then raise exception 'deactivation';end if;
 if (select count(*) from public.deletion_requests where user_id in (h,w))<>2 then raise exception 'queue';end if;
end $$;
select true as isolated_booking_pass;
rollback;
