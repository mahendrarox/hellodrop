// #296 RD-03, #344 RD-02. Synthetic offers only. This model has no path
// to a restaurant, a publish ticket, a customer, an order or a payment.
import {draft,estimate,PlannerError,type Board,type Run} from "./planner";

type Input=Record<string,unknown>;
export type Practice={runs:Run[]; history:{id:string;at:string;event:string;version:string;request?:string}[]};
export const emptyPractice=():Practice=>({runs:[],history:[]});
export function projectBoard(data:Practice,now:string):Board{
  return {restaurant:"Saffron Table",area:"Prosper",role:"admin",active:true,now,
    rate:15,creator:150,runs:data.runs};
}
const invalid=(message:string):never=>{throw new PlannerError(message)};
const stale=()=>invalid("This Drop changed. Cancel your edit and refresh before trying again.");
export function applyPractice(previous:Practice,op:string,input:Input,now:string):Practice{
  if(!input||typeof input!=="object"||Array.isArray(input))return invalid("Invalid request.");
  const old=previous.runs.find(r=>r.id===input.id);
  if(op==="save"&&typeof input.request==="string"&&previous.history.some(h=>h.request===input.request))
    return previous; // A retry can never apply the mutation twice.
  if(input.id!==undefined&&(!old||input.version!==old.version||input.revision!==old.revision))return stale();
  if(op!=="remove"&&old&&(old.cancelled||Date.parse(old.opens)<=Date.parse(now)&&old.approved))
    return invalid("This rehearsal has already opened.");
  const revision=crypto.randomUUID();
  let next:Run;
  if(op==="save"){
    if(typeof input.request!=="string"||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(input.request))
      return invalid("Invalid save identifier.");
    // draft() validates ISO timestamps on the database path. An opaque token
    // protects this independent board against same-millisecond edits.
    const d=draft(old?{...input,revision:now}:input);
    if(Date.parse(d.opens)<=Date.parse(now))return invalid("Opening must be in the future.");
    if(!old&&previous.runs.length>=25)return invalid("25 practice Drops saved. Remove a sample before adding another.");
    const {name,description,includes,allergens,price,quantity,processing,prep,opens,closes,start,end,media}=d;
    const terms={name,description,includes,allergens,price,processing,prep,opens,closes,start,end,
      poster:"/p1a-fixtures/"+media+".webp",video:"/p1a-fixtures/"+media+"-motion.webm"};
    if(old&&(old.name!==name||old.poster!==terms.poster||old.processing!==processing))return invalid("Create a new sample for this change.");
    const same=old&&quantity<=old.quantity&&Object.entries(terms).every(([k,v])=>JSON.stringify(old[k as keyof Run])===JSON.stringify(v));
    next={...terms,quantity,id:old?.id??input.request,slug:old?.slug??"practice-"+input.request,
      version:same?old.version:crypto.randomUUID(),revision,confirmed:same?old.confirmed:false,
      approved:same?old.approved:false,cancelled:false};
  }else{
    if(!old||Object.keys(input).some(k=>!["id","revision","version","expected","note"].includes(k)))return stale();
    if(op==="remove"){
      return {runs:previous.runs.filter(r=>r.id!==old.id),history:[...previous.history,
        {id:old.id,version:old.version,event:op,at:now}].slice(-500)};
    }
    if(Date.parse(old.opens)<=Date.parse(now)||old.approved)return invalid("Review a future draft.");
    if(op==="simulate"&&!old.confirmed){
      next={...old,confirmed:true,revision};
    }else if(op==="decide"&&old.confirmed){
      const board=projectBoard(previous,now);
      const net=estimate(board.rate,old.price,board.creator!,old.processing!);
      if(input.expected!==net)return invalid("Review the current contribution.");
      if(net<0)return invalid("This test order loses money. Raise the price before scheduling.");
      next={...old,approved:true,revision};
    }else return invalid("Simulate restaurant confirmation first.");
  }
  return {runs:[next,...previous.runs.filter(r=>r.id!==next.id)],history:[...previous.history,
    {id:next.id,version:next.version,event:op,at:now,...(op==="save"?{request:input.request as string}:{})}].slice(-500)};
}
