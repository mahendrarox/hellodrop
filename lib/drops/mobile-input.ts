// Formatting is local. The existing test-number policy remains authoritative on the server.
export function mobileInput(raw:string,extended=true){
  const trimmed=raw.trim(),digits=trimmed.replace(/[() .-]/g,"").replace(/^\+?1(?=\d{10}$)/,"");
  if(!trimmed)return {value:"",hint:"",complete:false};
  if(!/^\d{1,10}$/.test(digits))return {value:raw,hint:"Check this number",complete:false};
  const value=[digits.slice(0,3),digits.slice(3,6),digits.slice(6)].filter(Boolean).join("-");
  const missing=10-digits.length,complete=missing===0&&
    (extended?/^(202|214|972)55501\d\d$/:/^20255501\d\d$/).test(digits);
  const hint=missing?missing===1?"1 more digit needed":missing+" more digits needed":complete?"Number looks good":"Check this number";
  return {value,hint,complete};
}
