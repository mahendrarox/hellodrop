"use client";
import { useState } from "react";
export function DropShare({url,title}:{url:string;title:string}) {
  const [status,setStatus]=useState<"copied"|"manual"|null>(null);
  async function share() {
    setStatus(null);
    if (navigator.share) {
      try { await navigator.share({title,url}); return; }
      catch (e) { if (e instanceof DOMException && e.name==="AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); setStatus("copied"); }
    catch { setStatus("manual"); }
  }
  return <div className="hd-share">
    <button type="button" onClick={share} aria-label="Share this Drop"><svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.7 10.5 6.6-4m-6.6 7 6.6 4"/></svg></button>
    {status && <div className="hd-share-status" role="status">{status==="copied"?"Drop link copied.":<label>Copy this Drop link<input aria-label="Drop link" readOnly value={url} onFocus={e=>e.currentTarget.select()}/></label>}</div>}
  </div>;
}
