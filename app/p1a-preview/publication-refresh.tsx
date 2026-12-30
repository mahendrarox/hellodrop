"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";

// Refresh the catalog without interrupting an open checkout or live swipe.
export function PublicationRefresh(){
 const router=useRouter();
 useEffect(()=>{
   function refresh(){
     if(document.visibilityState==="visible"&&!document.querySelector("dialog[open],.market-track[data-moving],.hd-join:focus-within,.hd-join[data-editing]"))router.refresh();
   }
   const timer=setInterval(refresh,30000);
   document.addEventListener("visibilitychange",refresh);
   return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
 },[router]);
 return null;
}
