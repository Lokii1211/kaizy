import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("saved addresses use authenticated, owner-scoped server requests instead of shared device cache",()=>{
 const route=read("src/app/api/saved-addresses/route.ts"),page=read("src/app/saved-addresses/page.tsx");
 assert.equal((route.match(/getUserFromRequest\(req.cookies\)/g)||[]).length,4);
 assert.match(route,/\.update\(values\)\.eq\("id",b.id\)\.eq\("user_id",user.sub\)/);
 assert.match(route,/\.delete\(\)\.eq\("id",id\)\.eq\("user_id",user.sub\)/);
 assert.match(route,/\.insert\(\{\.\.\.values,user_id:user.sub\}\)/);
 assert.doesNotMatch(page,/localStorage/);
});
test("founder settings link is gated by server-confirmed access",()=>{
 const page=read("src/app/settings/page.tsx");
 assert.match(page,/request\("\/api\/admin\/access","GET"\)/);
 assert.match(page,/\{admin&&<article/);
 assert.doesNotMatch(page,/Verify & Save UPI|Payment & Escrow Notifications|WhatsApp: Job Alerts/);
});
test("email change normalizes login and verifies current password",()=>{
 const route=read("src/app/api/auth/me/route.ts");
 assert.match(route,/normalizeEmail\(email\)/);
 assert.match(route,/verifyPassword\(body.currentPassword,current.password_hash\)/);
 assert.match(route,/profile-email:/);
});
test("default address uses server-only atomic function and owned row lock",()=>{
 const sql=read("supabase/migrations/024_atomic_default_address.sql");
 assert.match(sql,/security invoker/);
 assert.match(sql,/id=p_address and user_id=p_user for update/);
 assert.match(sql,/from public,anon,authenticated/);
 assert.match(sql,/where user_id=p_user/);
 assert.match(read("src/app/api/saved-addresses/route.ts"),/p_user:user.sub,p_address:id/);
 assert.match(read("src/app/booking/page.tsx"),/savedAddresses.find\(a=>a.id===carriedAddress\)/);
});
test("notifications fail closed and use canonical job acceptance",()=>{
 assert.match(read("src/app/api/notifications/route.ts"),/status:503/);
 assert.match(read("src/app/api/notifications/route.ts"),/status:401/);
 assert.doesNotMatch(read("src/app/notifications/page.tsx"),/postgres_changes|payoutAmount \|\| 350|secondsLeft \|\| 45/);
 assert.match(read("src/app/api/dispatch/accept/route.ts"),/api\/jobs\/accept/);
 assert.match(read("src/app/api/alerts/decline/route.ts"),/api\/workers\/alerts/);
});
