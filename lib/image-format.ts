export const MAX_IMAGE_BYTES=8*1024*1024;
type RasterInfo={mime:'image/png'|'image/jpeg'|'image/webp';width:number;height:number};
const ascii=(b:Uint8Array,start:number,length:number)=>String.fromCharCode(...b.subarray(start,start+length));
export function inspectRaster(buffer:ArrayBuffer,checkSize=true):RasterInfo{
 const b=new Uint8Array(buffer),v=new DataView(buffer);let width=0,height=0,mime:RasterInfo['mime']='image/png';
 if(b.length>=24&&b[0]===137&&ascii(b,1,3)==='PNG'&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10&&ascii(b,12,4)==='IHDR'){width=v.getUint32(16);height=v.getUint32(20);}
 else if(b.length>=12&&ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP'){
  mime='image/webp';const kind=ascii(b,12,4);
  if(kind==='VP8X'&&b.length>=30){width=1+b[24]+(b[25]<<8)+(b[26]<<16);height=1+b[27]+(b[28]<<8)+(b[29]<<16);}
  else if(kind==='VP8 '&&b.length>=30&&b[23]===157&&b[24]===1&&b[25]===42){width=v.getUint16(26,true)&16383;height=v.getUint16(28,true)&16383;}
  else if(kind==='VP8L'&&b.length>=25&&b[20]===47){const bits=v.getUint32(21,true);width=1+(bits&16383);height=1+((bits>>>14)&16383);}
 }else if(b.length>4&&b[0]===255&&b[1]===216){
  mime='image/jpeg';let at=2;
  while(at+3<b.length){if(b[at++]!==255)break;while(at<b.length&&b[at]===255)at++;if(at+2>=b.length)break;const marker=b[at++];if(marker===217||marker===218)break;if(marker===1||marker>=208&&marker<=215)continue;const length=v.getUint16(at);if(length<2||at+length>b.length)break;
   if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=7){height=v.getUint16(at+3);width=v.getUint16(at+5);break;}at+=length;
  }
 }
 if(!width||!height)throw Error('Выберите изображение PNG, JPEG или WebP');
 if(checkSize&&(width>12000||height>12000||width*height>40000000))throw Error('Слишком большое разрешение изображения');
 return {mime,width,height};
}
export const imageUrl=(room:string,asset:string)=>`/api/board/${room}/assets/${asset}`;
export async function readImageBody(stream:ReadableStream<Uint8Array>|null){
 if(!stream)throw Error('Пустое изображение');const reader=stream.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_IMAGE_BYTES){await reader.cancel();throw Error('Изображение должно быть не больше 8 МБ');}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}return bytes.buffer;
}
