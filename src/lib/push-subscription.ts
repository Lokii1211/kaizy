// Shared server-side validation for stored and incoming browser subscriptions.
export type BrowserSubscription = {endpoint:string;keys:{p256dh:string;auth:string}};
export function parseBrowserSubscription(value:unknown):BrowserSubscription|null {
  if(!value || typeof value!=="object") return null;
  const v=value as Partial<BrowserSubscription>;
  if(typeof v.endpoint!=="string" || v.endpoint.length>2048) return null;
  let endpoint:URL;
  try{endpoint=new URL(v.endpoint);}catch{return null;}
  if(endpoint.protocol!=="https:" || endpoint.port || endpoint.username || endpoint.password || endpoint.hash ||
    !/^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(endpoint.hostname))return null;
  const {p256dh,auth}=v.keys??{};
  if(typeof p256dh!=="string"||typeof auth!=="string"||!/^[A-Za-z0-9_-]{87}=?$/.test(p256dh)||!/^[A-Za-z0-9_-]{22}(==)?$/.test(auth))return null;
  return {endpoint:endpoint.href,keys:{p256dh,auth}};
}
