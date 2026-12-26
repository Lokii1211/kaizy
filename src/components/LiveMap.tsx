"use client";
import {useEffect,useRef,useState} from "react";
import type {Map as LeafletMap,Marker,Polyline} from "leaflet";
import "leaflet/dist/leaflet.css";
type Point={lat:number;lng:number};
type Props={center:Point;workerPos?:Point|null;userPos?:Point|null;workerIcon?:string;zoom?:number;className?:string;isDark?:boolean};
export default function LiveMap({center,workerPos,userPos,zoom=14,className="",isDark=false}:Props){
 const element=useRef<HTMLDivElement>(null),map=useRef<LeafletMap|null>(null),worker=useRef<Marker|null>(null),destination=useRef<Marker|null>(null),line=useRef<Polyline|null>(null),leaf=useRef<typeof import("leaflet")|null>(null);
 const [ready,setReady]=useState(false),[error,setError]=useState(false);
 useEffect(()=>{
  let alive=true;const container=element.current;if(!container)return;
  (async()=>{
   const L=await import("leaflet");if(!alive||!element.current)return;
   leaf.current=L;
   const m=L.map(container,{center:[center.lat,center.lng],zoom,zoomControl:true});map.current=m;
   L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(m);
   setReady(true);
  })().catch(()=>{if(alive)setError(true);});
  return()=>{alive=false;map.current?.remove();map.current=null;worker.current=null;destination.current=null;line.current=null;};
 // map lifecycle; position changes are handled below
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 useEffect(()=>{
  const L=leaf.current,m=map.current;if(!ready||!L||!m)return;
  const makeIcon=(kind:"worker"|"destination")=>L.divIcon({className:"kaizy-map-pin "+kind,html:kind==="worker"?"🔧":"📍",iconSize:[36,36],iconAnchor:[18,18]});
  const hadWorker=!!worker.current;
  if(userPos){if(destination.current)destination.current.setLatLng([userPos.lat,userPos.lng]);else destination.current=L.marker([userPos.lat,userPos.lng],{icon:makeIcon("destination")}).addTo(m);}
  else{destination.current?.remove();destination.current=null;}
  if(workerPos){if(worker.current)worker.current.setLatLng([workerPos.lat,workerPos.lng]);else worker.current=L.marker([workerPos.lat,workerPos.lng],{icon:makeIcon("worker")}).addTo(m);}
  else{worker.current?.remove();worker.current=null;}
  if(workerPos&&userPos){
   const points:[number,number][]=[[workerPos.lat,workerPos.lng],[userPos.lat,userPos.lng]];
   if(line.current)line.current.setLatLngs(points);else line.current=L.polyline(points,{color:"#f56a14",weight:3,dashArray:"6 6"}).addTo(m);
   if(!hadWorker)m.fitBounds(points,{padding:[34,34],maxZoom:15});
  }else{line.current?.remove();line.current=null;if(hadWorker||(!workerPos&&userPos))m.setView([center.lat,center.lng],zoom);}
 },[ready,workerPos?.lat,workerPos?.lng,userPos?.lat,userPos?.lng,center.lat,center.lng,zoom]);
 return <div className={"relative "+className}><div ref={element} className={"w-full h-full "+(isDark?"kaizy-map-dark":"")} style={{zIndex:1}} aria-label="Service location map"/>{error&&<p role="alert" className="absolute inset-0 p-4 z-10 bg-white text-black">Map could not load. Use the service address instead.</p>}</div>;
}
