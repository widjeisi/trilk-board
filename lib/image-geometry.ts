import type {BoardItem} from './board';
export function imageCorners(item:BoardItem){const w=item.w||1,h=item.h||1;return [[item.x,item.y],[item.x+w,item.y],[item.x+w,item.y+h],[item.x,item.y+h]] as [number,number][];}
export function resizeImage(item:BoardItem,corner:number,point:[number,number]):BoardItem{
 const w=item.w||1,h=item.h||1,anchor=imageCorners(item)[(corner+2)%4],sx=corner===0||corner===3?-1:1,sy=corner<2?-1:1;
 const scale=((point[0]-anchor[0])*sx*w+(point[1]-anchor[1])*sy*h)/(w*w+h*h),max=10000/Math.max(w,h),min=Math.min(max,Math.max(8/w,8/h)),s=Math.max(min,Math.min(max,scale));
 return {...item,x:sx<0?anchor[0]-w*s:anchor[0],y:sy<0?anchor[1]-h*s:anchor[1],w:w*s,h:h*s};
}
