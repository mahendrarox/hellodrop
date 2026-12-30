// Audit source plus production bundles. Comma-separated, modern space
// delimited, percentage and alpha forms all map to the same byte triple.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {createHash} from "node:crypto";

// Original Dec 30 files, including their transparent margins and metadata.
const assets = {
  "public/hellodrop.svg": "8488051f82b04f21aa01a58bc9e255c94aaa245b82ea16d5121fe40d2388f3dd",
  "app/icon.svg": "ca74593aac9958a17b5cca0a070e6f4f3f5e89bf897922f576116b4f285a9edc",
  "public/feed-preview/hellodrop.png": "caa8b5abcd56ab23226756c544ae28a1639fe9348a89d6d881db5dde30739303",
  "public/feed-preview/hellodrop-bubble.png": "28d59186cecf7e8063e436c7b3d124c1c956257f9a911f2c249e137b53c84669",
  "app/apple-icon.png": "1dc60a9c47e2ee84419904abb7951ad4f3307eafb38dfa728d4991cfb3382fbc"
};
export function checkBrandFiles(){
  for(const [path,hash] of Object.entries(assets)){
    if(createHash("sha256").update(fs.readFileSync(path)).digest("hex")!==hash)
      throw Error("Unexpected brand asset "+path);
  }
}
import {fileURLToPath} from "node:url";

const palette=JSON.parse(fs.readFileSync(new URL("../lib/brand.json",import.meta.url),"utf8"));
const approved=parseInt(palette.red.slice(1),16);
const retired=new Set([16333349,15020573,14686253,14692639,13899791,15541526,14747136]);
const rgb=(r,g,b)=>(r<<16)|(g<<8)|b;
export function violations(text,source=false){
  const errors=[];
  const check=(value,token)=>{
    const r=value>>16,g=(value>>8)&255,b=value&255;
    if(retired.has(value)||source&&(value===approved||r>=160&&g<80&&b<85))errors.push(token);
  };
  for(const m of text.matchAll(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-f])/gi)){
    const hex=m[1].length<=4?m[1].replace(/./g,"$&$&"):m[1];
    check(parseInt(hex.slice(0,6),16),m[0]);
  }
  for(const m of text.matchAll(/\brgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?=\s|[,/)])/gi)){
    const ch=m.slice(1).map(x=>Math.round(parseFloat(x)*(x.endsWith("%")?2.55:1)));
    check(rgb(...ch),m[0]);
  }
  return errors;
}

async function checkImage(file,logo){
  const {data,info}=await sharp(file).removeAlpha().raw().toBuffer({resolveWithObject:true});
  let match=0,obsolete=0;
  for(let i=0;i<data.length;i+=3){
    const value=rgb(data[i],data[i+1],data[i+2]);
    if(value===approved)match++;
    if(retired.has(value))obsolete++;
  }
  if(obsolete||logo&&match<info.width*info.height*.18)throw Error("Inspect brand pixels in "+file);
  console.log(file,match,"brand pixels,",obsolete,"retired pixels");
}

export async function inspect(built){
  checkBrandFiles();
  let checked=0;
  function walk(dir,source){
    if(!fs.existsSync(dir))throw Error("Missing "+dir);
    for(const item of fs.readdirSync(dir,{withFileTypes:true})){
      const file=path.join(dir,item.name);
      if(item.isDirectory()){walk(file,source);continue;}
      if(!/\.(?:[cm]?[jt]sx?|css|svg|html|json|rsc|body|webmanifest)$/i.test(file))continue;
      const text=fs.readFileSync(file,"utf8");
      const hits=violations(text,source&&file!=="lib/brand.json"&&!Object.hasOwn(assets,file));
      if(hits.length)throw Error("Use the shared palette in "+file+" ("+hits[0]+")");
      checked++;
    }
  }
  for(const folder of ["app","lib","public","scripts"])walk(folder,true);
  if(built)for(const folder of [".next/server",".next/static"])walk(folder,false);
  console.log(checked,"source and bundle files checked");
  for(const f of Object.keys(assets))await checkImage(f,true);
  for(const dir of ["public/feed-preview","public/p1a-fixtures"])
    for(const file of fs.readdirSync(dir))if(/-og\.jpg$/.test(file))await checkImage(path.join(dir,file),false);
}
if(process.argv[1]===fileURLToPath(import.meta.url))await inspect(process.argv.includes("--built"));
