// Remove rejected paste controls before autosave. Preserve tabs, line breaks and Unicode.
const hidden=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
export function storyInput(value:string){
  return Array.from(value.replace(hidden,"").replace(/[\uD800-\uDFFF]/gu,"")).slice(0,300).join("");
}
export function validStory(value:unknown):value is string{
  return typeof value==="string"&&value.length<=600&&storyInput(value)===value;
}
export function vagueContents(contents:string){
  return contents.split(/[,;\r\n]/).some(item=>/^(?:chef['’]?s\s+special(?:\s+(?:appetizer|dessert)s?)?|desserts?|side dish(?:es)?|appetizers?|special)$/i.test(item.trim()
    .replace(/^[-•*]\s*/,"").replace(/^\d+\s*(?:x\s*)?/i,"")
    .replace(/\s*\(\d+\s*(?:pieces?|pcs?)\)$/i,"").trim()));
}
export function perPerson(cents:number,serves:number){
  if(Number.isSafeInteger(cents)&&cents>0&&Number.isSafeInteger(serves)&&serves>=2)
    return Math.ceil(cents/(100*serves));
}
