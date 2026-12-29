import {brandRed} from "../brand";
import {NextResponse} from "next/server";
import {privateHeaders,type Role} from "./access";
import {artwork,outlinePath} from "../../app/brand-art";

// The only interpolated destination comes from the strict route allow-list.
export function loginPage(role:Role,next:string,problem=false,logout=false){
  const title={customer:"Customer",restaurant:"Restaurant pickup",studio:"Studio",maya:"Creator · Maya",leo:"Creator · Leo"}[role];
  const html=`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HelloDrop · Private staging</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#faf8f6;color:#211b17;font:16px system-ui,sans-serif}
main{margin:0 auto;max-width:416px;padding:clamp(32px,12vh,110px) 24px 48px}
svg{width:84px;display:block;margin-bottom:32px}p{line-height:1.5;color:#665e59}
h1{font-size:30px;letter-spacing:-1px;margin:6px 0 24px}small{font-weight:650;color:#765f52}
label{font-weight:600}input,button{display:block;width:100%;border-radius:14px;padding:15px;font:inherit}
input{margin:8px 0 16px;background:white;border:1px solid #bdb4ae}button{color:white;background:${brandRed};border:none;font-weight:700;cursor:pointer}
[role=alert]{color:#442a13}[role=alert]:not(:empty)::before{content:"⚠ "}footer{margin-top:32px;font-size:14px;color:#665e59}
</style></head><body><main>
<svg viewBox="0 0 105 100" role="img" aria-label="HelloDrop"><g transform="translate(-8 -2) scale(.125)">
<image href="${artwork.src}" width="${artwork.width}" height="${artwork.height}" style="clip-path:path('${outlinePath}')"/></g></svg>
<small>Private staging</small><h1>${logout?"Sign out of staging?":title}</h1>
<form action="/access" method="post">
${logout?'<input type="hidden" name="action" value="logout"><p>Clear all staging sign-ins for this site in this browser.</p><button>Sign out</button>':
`<input type="hidden" name="next" value="${next.replaceAll("&","&amp;")}">
<label>Staging password<input type="password" autocomplete="current-password" name="password" required maxlength="100" autocapitalize="none" spellcheck="false"></label>
${problem?'<p role="alert">Check the password for this page and try again.</p>':""}
<button>Sign in</button><p>Stay signed in for 30 days on this device.</p>`}
</form><footer>Test environment · No real payments</footer></main></body></html>`;
  return new NextResponse(html,{status:problem?401:200,headers:{...privateHeaders,
    "Content-Type":"text/html; charset=utf-8","X-Content-Type-Options":"nosniff",
    "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}
