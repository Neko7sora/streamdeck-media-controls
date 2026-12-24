import sharp,{type OverlayOptions} from "sharp";

type TimeRow={label?:string;value:string};

export async function playbackTimeImage(rows:TimeRow[],percent?:number):Promise<string> {
  const overlays:OverlayOptions[]=rows.flatMap(({label,value},index)=>{
    const top=rows.length===2?8+index*58:35;
    return [
      ...(label?[{input:Buffer.from(label.split(",")[1]!,"base64"),left:8,top}]:[]),
      {input:Buffer.from(value.split(",")[1]!,"base64"),left:8,top:top+(label?16:8)}
    ];
  });
  if(percent!==undefined) {
    const bar=(width:number,background:string):OverlayOptions=>({input:{create:{width,height:8,channels:4,background}},left:8,top:128});
    const filled=Math.round(128*percent/100);
    overlays.push(bar(128,"#4b5264"));
    if(filled) overlays.push(bar(filled,"#72d9e4"));
  }
  const image=sharp({create:{width:144,height:144,channels:4,background:"#101018"}});
  if(overlays.length) image.composite(overlays);
  const png=await image.png({compressionLevel:1}).toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}
