const reserved=new Set("studio alerts terms privacy pickup creators creator restaurants restaurant admin api drops drop checkout passes login logout access support help contact about www staging hellodrop home nearby confirm saved settings account orders".split(" "));

export function shortName(raw:string){
  if(!/^[a-zA-Z0-9]{3,20}$/.test(raw))return;
  const name=raw.toLowerCase();
  if(!reserved.has(name))return name;
}

export function practiceShare(raw:string){
  const name=shortName(raw);
  if(!name)return;
  const address="staging-site.hellodrop.ai/r/"+name;
  return {link:"https://"+address,caption:"Order at "+address+" or tap the link in my bio. I earn a little if you order with my link."};
}
