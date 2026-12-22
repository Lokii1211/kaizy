// Approximate city centres for browsing only. Never use for service dispatch.
export const cities = [
  {name:"Chennai",ta:"சென்னை",lat:13.0827,lng:80.2707},
  {name:"Coimbatore",ta:"கோயம்புத்தூர்",lat:11.0168,lng:76.9558},
  {name:"Madurai",ta:"மதுரை",lat:9.9252,lng:78.1198},
  {name:"Tiruchirappalli",ta:"திருச்சிராப்பள்ளி",lat:10.7905,lng:78.7047},
  {name:"Salem",ta:"சேலம்",lat:11.6643,lng:78.146},
  {name:"Tiruppur",ta:"திருப்பூர்",lat:11.1085,lng:77.3411}
];
export const tamilTrades:Record<string,string> = {
  electrician:"மின்சார வேலை",plumber:"குழாய் வேலை",mechanic:"மெக்கானிக்",ac_repair:"ஏசி பழுது",
  carpenter:"தச்சர்",painter:"பெயிண்டர்",mason:"கொத்தனார்",locksmith:"பூட்டு பழுது"
};
export function savedCity() {
  try {return cities.find(c=>c.name===sessionStorage.getItem("kaizy_browse_city"));} catch {return undefined;}
}
export function currentPosition(){
  return new Promise<{lat:number;lng:number}>((resolve,reject)=>{
    if(!navigator.geolocation) return reject(new Error("Location unavailable"));
    navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude}),reject,
      {timeout:10000,enableHighAccuracy:true});
  });
}
export async function browsePosition(){
  return savedCity() ?? currentPosition().catch(()=>null);
}
