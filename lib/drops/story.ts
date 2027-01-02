export function validStory(value:unknown):value is string{
  return typeof value==="string"&&value.length<=600&&Array.from(value).length<=300&&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
}
export function vagueContents(contents:string){
  return contents.split(/\r?\n/).some(item=>/^(?:chef['’]?s special|dessert|side dish|appetizer|special)$/i.test(item.trim()));
}
export function perPerson(cents:number,serves:number){
  if(Number.isSafeInteger(cents)&&cents>0&&Number.isSafeInteger(serves)&&serves>=2)
    return Math.ceil(cents/(100*serves));
}
