// Server-only, read-only choice screen. The destination is the existing
// signed offer path, not a new visit or an alternate attribution mechanism.
type Item={path:string;name:string;opens:number;closes:number};
const pathPattern=/^\/[a-z][a-z0-9-]*\/studio\/drop-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-[1-9]\d{0,8}\?hdsrc=[a-f0-9]{64}$/;
function escapeHtml(value:string){
  return value.replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]!));
}
export function creatorListPage(items:readonly Item[]){
  if(items.length<2||items.some(item=>!pathPattern.test(item.path)))return;
  const rows=items.map(item=>'<li><a href="'+escapeHtml(item.path)+'">'+escapeHtml(item.name)+'</a></li>').join("");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta name="robots" content="noindex,nofollow"><title>Choose a Drop | HelloDrop</title>'+
    '<style>*{box-sizing:border-box}body{margin:0;background:#111;color:#fff;font:16px/1.5 system-ui,sans-serif}'+
    'main{max-width:430px;margin:auto;padding:24px 16px;overflow-wrap:anywhere}h1{font-size:26px;line-height:1.2}'+
    'ul{padding:0;list-style:none}li{margin:12px 0}a{display:flex;align-items:center;min-height:44px;max-width:100%;'+
    'padding:12px;color:#fff;border:1px solid #777;border-radius:12px;text-decoration:none;overflow-wrap:anywhere}'+
    'a:focus-visible{outline:3px solid white;outline-offset:3px}small{color:#ddd}</style></head>'+
    '<body><main><small>Private staging practice</small><h1>Choose a Drop</h1>'+
    '<p>Select an offer to see its current availability and pickup details.</p><ul>'+rows+
    '</ul><a href="/">Browse other Drops</a></main></body></html>';
}
