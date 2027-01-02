// Formatting is local. The existing test-number policy remains authoritative on the server.
export function mobileInput(raw:string,extended=true){
  const trimmed=raw.trim(), compact=trimmed.replace(/[() .-]/g,"");
  if(!trimmed)return {value:"",hint:"",complete:false};
  if(compact==="+")return {value:raw,hint:"",complete:false};
  const country=/^\+?1/.test(compact);
  const digits=country?compact.replace(/^\+?1/,""):compact;
  if(!/^\d{0,10}$/.test(digits)||(!country&&!digits))return {value:raw,hint:"Check this number",complete:false};
  const grouped=[digits.slice(0,3),digits.slice(3,6),digits.slice(6)].filter(Boolean).join("-");
  const missing=10-digits.length,complete=missing===0&&
    (extended?/^(202|214|972)55501\d\d$/:/^20255501\d\d$/).test(digits);
  // Keep a partially entered country code visible until all ten local digits arrive.
  const prefix=country&&missing?(compact.startsWith("+")?"+1":"1"):"";
  const value=prefix+(prefix&&grouped?" ":"")+grouped;
  const hint=missing?missing===1?"1 more digit needed":missing+" more digits needed":complete?"Number looks good":"Check this number";
  return {value,hint,complete};
}

/** Preserve the edit position by digit ordinal, not by the length of the
 * formatted string. Reinserted separators must not send the caret to the end. */
export function editMobileInput(field:HTMLInputElement,extended=true,inputType=""){
  const raw=field.value, next=mobileInput(raw,extended);
  if(raw!==next.value){
    const digitCount=(s:string)=>(s.match(/\d/g)??[]).length;
    const removed=Math.max(0,digitCount(raw)-digitCount(next.value));
    const ordinal=Math.max(0,digitCount(raw.slice(0,field.selectionStart??raw.length))-removed);
    let at=0,seen=0;
    while(at<next.value.length&&seen<ordinal){
      if(/\d/.test(next.value[at]))seen++;
      at++;
    }
    // Forward deletion over a restored separator should advance past it.
    if(inputType==="deleteContentForward"){
      while(at<next.value.length&&!/\d/.test(next.value[at]))at++;
    }
    field.value=next.value;
    field.setSelectionRange(at,at);
  }
  return next;
}
