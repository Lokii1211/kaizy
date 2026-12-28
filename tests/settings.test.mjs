import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("saved addresses use authenticated, owner-scoped server requests instead of shared device cache",()=>{
 const route=read("src/app/api/saved-addresses/route.ts"),page=read("src/app/saved-addresses/page.tsx");
 assert.equal((route.match(/getUserFromRequest\(req.cookies\)/g)||[]).length,3);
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
