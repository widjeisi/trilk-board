import {bufferUnits} from "@/lib/ink-buffer";
import {requireBoardAccess} from "@/lib/board-access";
import { env } from "cloudflare:workers";
import { DEFAULT_BOARD_TITLE, seedItems } from "@/lib/board";
export async function POST(request:Request) {
 const denied=await requireBoardAccess(request,env);if(denied)return denied;
  if(request.headers.get("origin")&&request.headers.get("origin")!==new URL(request.url).origin)return Response.json({error:"Недопустимый источник"},{status:403});
  const language = request.headers.get("X-Trilk-Language") === "en" ? "en" : "ru";
  const id=crypto.randomUUID().replaceAll("-","");const now=Date.now(); const db=env.DB!;
  await db.batch([
    db.prepare("INSERT INTO rooms(id,title,created,revision) VALUES(?,?,?,1)").bind(id,language === "en" ? "New board" : DEFAULT_BOARD_TITLE,now),
    ...seedItems(language).map(item=>db.prepare("INSERT INTO items(room,id,kind,payload,points,created,version) VALUES(?,?,?,?,?,?,1)").bind(id,item.id,item.kind,JSON.stringify(item),bufferUnits(item),now)),
  ]);
  return Response.json({id},{status:201,headers:{"Cache-Control":"no-store"}});
}
