import {inspectRaster,MAX_IMAGE_BYTES} from './image-format.ts';
export function loadRasterImage(url:string):Promise<HTMLImageElement>{return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('Не удалось открыть изображение'));image.src=url;});}
export async function prepareImage(file:File):Promise<Blob>{
 if(file.size>32*1024*1024)throw Error('Файл слишком большой. Выберите изображение до 32 МБ');
 const bytes=await file.arrayBuffer(),info=inspectRaster(bytes,false);if(info.width*info.height>64000000)throw Error('Слишком большое разрешение изображения');
 const url=URL.createObjectURL(new Blob([bytes],{type:info.mime}));
 try{
  const image=await loadRasterImage(url),scale=Math.min(1,4096/image.naturalWidth,4096/image.naturalHeight,Math.sqrt(16000000/(image.naturalWidth*image.naturalHeight)));
  if(scale===1&&file.size<=MAX_IMAGE_BYTES&&image.naturalWidth===info.width&&image.naturalHeight===info.height)return new Blob([bytes],{type:info.mime});
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
  const encode=(mime:string,quality?:number)=>new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Не удалось подготовить изображение')),mime,quality));
  let blob=await encode(info.mime==='image/jpeg'?'image/jpeg':'image/png',.95);if(blob.size>MAX_IMAGE_BYTES)blob=await encode('image/webp',.95);if(blob.size>MAX_IMAGE_BYTES)throw Error('Изображение должно быть не больше 8 МБ');return blob;
 }finally{URL.revokeObjectURL(url);}
}
