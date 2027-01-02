// #535 RD-05. Read-only projection of saved revisions, never a restaurant merge.
export type ListStatus="Live"|"Waiting for approval"|"Approved"|"Draft"|"Ended"|"Status unavailable";
export type StudioListRow={
  id:string; revision:number; name:string; restaurant:string; address:string; city:string;
  date:string; start:string; end:string; price:string; stock:string;
  status:string; remaining:number|null;
};
export type DisplayRow=StudioListRow & {groupStatus:ListStatus};
export type RestaurantGroup={key:string;restaurant:string;address:string;city:string;rows:DisplayRow[]};

const normalized=(s:string)=>s.trim().normalize("NFC").toLowerCase().replace(/\s+/g," ");
const order:ListStatus[]=["Live","Waiting for approval","Approved","Draft","Ended","Status unavailable"];

export function groupStatus(status:string):ListStatus{
  switch(status){
    case "Open": case "All claimed": case "Scheduled":return "Live";
    case "In review":return "Waiting for approval";
    case "Approved":return "Approved";
    case "Draft":return "Draft";
    case "Stopped":case "Closed":case "Expired":return "Ended";
    default:return "Status unavailable";
  }
}

function locationKey(row:StudioListRow){
  // Until RD-01 provides a confirmed location ID, only group an exact
  // complete saved name/address/city tuple. Never join on name alone.
  const parts=[row.restaurant,row.address,row.city].map(normalized);
  return parts.every(Boolean)?JSON.stringify(parts):JSON.stringify(["unresolved",row.id]);
}

export function studioList(rows:readonly StudioListRow[],search=""):RestaurantGroup[]{
  const groups=new Map<string,RestaurantGroup>();
  const query=normalized(search);
  for(const row of rows){
    if(query&&!normalized(row.restaurant).includes(query)&&!normalized(row.name).includes(query))continue;
    const key=locationKey(row);
    let group=groups.get(key);
    if(!group){
      group={key,restaurant:row.restaurant,address:row.address,city:row.city,rows:[]};
      groups.set(key,group);
    }
    group.rows.push({...row,groupStatus:groupStatus(row.status)});
  }
  const time=(row:DisplayRow)=>/^\d{4}-\d{2}-\d{2}$/.test(row.date)&&/^\d{2}:\d{2}$/.test(row.start)?row.date+"T"+row.start:"~";
  for(const group of groups.values())group.rows.sort((a,b)=>order.indexOf(a.groupStatus)-order.indexOf(b.groupStatus)||time(a).localeCompare(time(b))||a.id.localeCompare(b.id));
  return [...groups.values()].sort((a,b)=>normalized(a.restaurant).localeCompare(normalized(b.restaurant))||a.key.localeCompare(b.key));
}
