// Локальная диагностика Trilk для Node 24. Запуск: node tests/collaboration.mjs
// Миграции и обработчики приложения работают только с SQLite в памяти и заглушкой R2.
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = resolve(fileURLToPath(new URL('../', import.meta.url)))
const local = file => pathToFileURL(join(root, file)).href
const moduleFrom = source => ({url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true})
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'cloudflare:workers') return moduleFrom('export const env = globalThis.testEnv')
    if (spec === 'react') return moduleFrom('export const {useRef,useState,useEffect,useMemo} = globalThis.testHooks;export const useLayoutEffect=useEffect')
    if (spec.startsWith('@/')) return {url: local(spec.slice(2) + '.ts'), shortCircuit: true}
    if (spec.startsWith('.') && !/\.[a-z]+$/i.test(spec)) return next(spec + '.ts', ctx)
    return next(spec, ctx)
  },
})
globalThis.fetch = () => { throw Error('Сеть отключена в диагностике') }
const sql = new DatabaseSync(':memory:')
for (const name of readdirSync(join(root, 'drizzle')).filter(n => n.endsWith('.sql')).sort()) {
  sql.exec(readFileSync(join(root, 'drizzle', name), 'utf8'))
}
const DB = {
  prepare(query) {
    const stmt = sql.prepare(query)
    return {
      bind(...values) {
        return {
          first: async () => stmt.get(...values),
          all: async () => ({results:stmt.all(...values)}),
          run: async () => stmt.run(...values),
          execute: () => ({results: stmt.all(...values)}),
        }
      },
    }
  },
  async batch(commands) {
    sql.exec('BEGIN')
    try {
      const results = commands.map(command => command.execute())
      sql.exec('COMMIT')
      return results
    } catch (e) {
      sql.exec('ROLLBACK')
      throw e
    }
  },
}
const files = new Map()
globalThis.testEnv = {
  DB,
  BUCKET: {put: async (key, bytes) => files.set(key, bytes), delete: async keys => [keys].flat().forEach(key=>files.delete(key))},
  BOARD_PASSWORD_HASH: 'v1:100000:' + '0'.repeat(32) + ':' + '0'.repeat(64),
  BOARD_SESSION_SECRET: crypto.randomUUID(),
}
const {createBoardSession} = await import(local('lib/board-access.ts'))
const cookie = 'trilk-access=' + await createBoardSession(testEnv)
const board = await import(local('app/api/board/[id]/route.ts'))
const assets = await import(local('app/api/board/[id]/assets/route.ts'))
const {makeGeometry, resolveGeometry} = await import(local('lib/geometry.ts'))
function newRoom() {
  const id = crypto.randomUUID().replaceAll('-', '')
  sql.prepare("INSERT INTO rooms(id,title,created) VALUES(?, 'Тест', ?)").run(id, Date.now())
  return id
}
async function post(id, data, route = board) {
  const request = new Request('http://localhost/api/board/' + id + (route === assets ? '/assets' : ''), {
    method:'POST', headers: {cookie, 'Content-Type': route === assets ? 'image/png' : 'application/json'},
    body: route === assets ? data : JSON.stringify(data),
  })
  return route.POST(request, {params: Promise.resolve({id})})
}
async function send(id, data) {
  const response = await post(id, data)
  const result = await response.json()
  assert.ok(response.ok, JSON.stringify(result))
  return result
}
const note = (id, text) => ({id, kind:'note', x:0, y:0, color:'#fff6d9', size:17, text, commit:crypto.randomUUID()})
const put = item => ({op:'put', item})
const sync = (id, cursor = -1) => send(id, {op:'sync', client:'test', protocol:2, heartbeat:false, cursor})
const live = result => result.items.filter(item => !item.deleted)
let failed = 0
function check(test, pass, detail) {
  if (!pass) failed++
  console.log(pass ? 'OK' : 'НАРУШЕНО', '·', test, '·', detail)
}

// Контрольный пример. Обычные операции сравниваются с защищённым вариантом batch.
{
  const id = newRoom()
  const first = {op:'batch', operationId:'op-1', upserts:[{...note('t', 'A'), kind:'text'}],
    removeIds:[], expected:[{id:'t', exists:false}]}
  await send(id, first)
  const before = (await sync(id)).room.revision
  await send(id, first)
  const after = (await sync(id)).room.revision
  const conflict = await post(id, {...first, operationId:'op-2'})
  check('Повтор batch и конфликт версий', before === after && conflict.status === 409,
    'ревизии ' + before + ' и ' + after + ', HTTP ' + conflict.status)
}
{
  const id = newRoom()
  const a = put(note('t', 'A'))
  await send(id, a)
  await send(id, put(note('t', 'Б')))
  await post(id, a) // после потери первого ответа
  const saved = live(await sync(id))[0]?.text
  check('Повтор старого put сохраняет новую правку Б', saved === 'Б', 'текст после повтора «' + saved + '»')
}
{
  const id = newRoom()
  await send(id, put(note('old', 'До очистки')))
  const clear = {op:'clear', operationId:crypto.randomUUID(), expectedRevision:(await sync(id)).room.revision}
  await send(id, clear)
  await send(id, put(note('new', 'После очистки')))
  await post(id, clear)
  const items = live(await sync(id))
  check('Повтор clear сохраняет новый стикер', items.some(i => i.id === 'new'), 'осталось объектов ' + items.length)
}
{
  const id = newRoom()
  const parent = makeGeometry('line', [10,10], [50,70])
  const child = makeGeometry('parallel', [20,10], [20,10])
  child.geometry.source = {itemId:parent.id, edge:0}
  await send(id, put(parent))
  await send(id, put(child))
  const old = new Map(live(await sync(id)).map(i => [i.id,i]))
  assert.ok(resolveGeometry(old.get(child.id), old))
  // Приостановка между двумя отдельными запросами клиента.
  await send(id, {op:'delete', itemId:parent.id})
  const map = new Map(live(await sync(id)).map(i => [i.id,i]))
  const dangling = map.has(child.id) && !resolveGeometry(map.get(child.id), map)
  check('Удаление прямой сохраняет целостность построения', !dangling,
    dangling ? 'параллельная осталась в БД, построить её нельзя' : 'нет оборванной связи')
}
{
  const id = newRoom()
  const insert = sql.prepare("INSERT INTO items(room,id,kind,payload,created,version) VALUES(?,?,'note',?,1,1)")
  for (let n=0; n<799; n++) insert.run(id, 'n'+n, JSON.stringify(note('n'+n, 'A')))
  sql.prepare('UPDATE rooms SET revision=1 WHERE id=?').run(id)
  await send(id, put(note('restored', 'A')))
  await send(id, {op:'delete', itemId:'restored'})
  await send(id, put(note('next', 'Б')))
  const result = await post(id, put(note('restored', 'A')))
  const count = live(await sync(id)).length
  check('Восстановление соблюдает лимит 800', count <= 800, 'HTTP ' + result.status + ', активных объектов ' + count)
}
{
  const id=newRoom()
  const insert=sql.prepare("INSERT INTO items(room,id,kind,payload,created,points,version) VALUES(?,?,'stroke',?,?,1,1)")
  const tiny=n=>({...note('s'+n,''),kind:'stroke',points:[[0,0,.5]],created:n+1})
  for(let n=0;n<799;n++)insert.run(id,'s'+n,JSON.stringify(tiny(n)),n+1)
  await send(id,put(note('keep','Стикер')))
  const before=await sync(id)
  await send(id,put(tiny(799)))
  const delta=await send(id,{op:'sync',protocol:3,client:'test',cursor:before.room.revision})
  assert.equal(delta.items.length,2)
  assert.deepEqual(delta.items.find(i=>i.id==='s0'),{id:'s0',deleted:1,version:delta.room.revision})
  assert.ok(delta.items.some(i=>i.id==='s799'&&!i.deleted))
  const after=live(await sync(id))
  assert.equal(after.length,800)
  assert.ok(after.some(i=>i.id==='keep'))
  console.log('OK · При 800 объектах удалён первый штрих, новый штрих и стикер сохранены')
}

{
  const id = newRoom()
  const limit = 128 * 1024 * 1024
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const insert = sql.prepare("INSERT INTO assets(room,id,mime,width,height,bytes,created) VALUES(?,?,'image/png',1,1,?,1)")
  for (let n=0; n<16; n++) insert.run(id, 'image'+n, limit/16 - (n===0 ? 1 : 0))
  const result = await post(id, png, assets)
  const bytes = sql.prepare('SELECT SUM(bytes) AS total FROM assets WHERE room=?').get(id).total
  check('Загрузка соблюдает лимит 128 МиБ', bytes <= limit, 'HTTP ' + result.status + ', превышение в байтах ' + Math.max(0,bytes-limit))
  const race=newRoom()
  for(let i=0;i<199;i++) insert.run(race,'old'+i,1)
  const uploads=await Promise.all([post(race,png,assets),post(race,png,assets)])
  assert.deepEqual(uploads.map(r=>r.status).sort(),[201,409])
  const unavailable=newRoom(), bucket=testEnv.BUCKET
  const oldPut=bucket.put
  try {
    bucket.put=async()=>{throw Error('Тестовый сбой записи')}
    assert.equal((await post(unavailable,png,assets)).status,503)
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM assets WHERE room=?').get(unavailable).n,0)
  } finally {bucket.put=oldPut}
  console.log('OK · Последнее место для файла и отмена резерва после сбоя R2')
}
{
  const id = newRoom()
  await send(id, put({...note('line', ''), kind:'stroke',
    points:Array.from({length:10000}, (_,i) => [i, i%21, 0.5])}))
  const before = await sync(id)
  await send(id, {op:'clear', operationId:crypto.randomUUID(), expectedRevision:before.room.revision})
  const delta = await sync(id, before.room.revision)
  const full = await sync(id)
  const size = value => Buffer.byteLength(JSON.stringify(value.items))
  const points = full.items.reduce((sum,i) => sum + (i.points?.length || 0), 0)
  check('После очистки синхронизация не пересылает точки удалённых штрихов',
    !points && !delta.items.some(i => i.points?.length),
    'байт JSON в items до очистки / дельта / снимок ' + [size(before),size(delta),size(full)].join(' / '))
}

{
  const id = newRoom()
  const at = Date.now() - 15000
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const {id:assetId} = await (await post(id,png,assets)).json()
  const line = makeGeometry('line',[10,10],[100,120])
  const parallel = makeGeometry('parallel',[90,50],[90,50])
  parallel.geometry.source = {itemId:line.id,edge:0}
  const objects = [
    {...note('text','Я'.repeat(849)+'🎨'),kind:'text'},
    {...note('image','Фото'),kind:'image',w:50,h:50,assetId},
    line, parallel, note('visible','В'.repeat(2000))
  ].map((item,i)=>({...item,created:at+i}))
  for (const item of objects) await send(id,put(item))
  const before = await sync(id)
  const shrink={op:'settings',limit:2000,previous:40000,operationId:crypto.randomUUID()}
  await send(id,shrink)
  assert.equal((await send(id,shrink)).duplicate,true)
  const delta=await sync(id,before.room.revision)
  assert.equal(delta.room.reserve_units,1000)
  assert.equal(delta.items.length,4)
  assert.ok(delta.items.every(i=>i.deleted===1 && !i.text && !i.geometry && !i.assetId))
  assert.deepEqual(live(await sync(id)).map(i=>i.id),['visible'])
  assert.equal((await post(id,put(note('text','stale')))).status,409)
  await send(id,{op:'delete',itemId:'visible'})
  assert.equal(live(await sync(id)).length,0)
  await send(id,{op:'settings',limit:2000})
  assert.equal(live(await sync(id)).length,0)
  sql.prepare("UPDATE assets SET orphaned_at=1 WHERE room=?").run(id)
  await post(id,png,assets)
  assert.ok(files.has(id+'/'+assetId))
  await send(id,{op:'settings',limit:3000})
  const restored = await sync(id)
  assert.equal(restored.room.reserve_units,0)
  const map=new Map(live(restored).map(i=>[i.id,i]))
  assert.equal(map.size,4)
  assert.equal(map.get('image').assetId,assetId)
  assert.equal(map.get('text').text,objects[0].text)
  assert.ok(resolveGeometry(map.get(parallel.id),map))
  await send(id,put(note('next','А'.repeat(3000))))
  const latest=await sync(id)
  assert.equal(latest.room.reserve_units,1000)
  await send(id,{op:'clear',operationId:crypto.randomUUID(),expectedRevision:latest.room.revision})
  await send(id,{op:'settings',limit:40000})
  const empty=await sync(id)
  assert.equal(empty.room.reserve_units,0)
  assert.equal(live(empty).length,0)
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM items WHERE room=? AND payload!='{}'").get(id).n,0)
  console.log('OK · Скрытый резерв, защита изображения, возврат связанных фигур, очистка')
}
{
  const id=newRoom()
  await send(id,{op:'settings',limit:2000})
  for (let n=0;n<6;n++) await send(id,put({...note('n'+n,'x'.repeat(1000)),created:100+n}))
  const result=await sync(id)
  assert.equal(result.room.reserve_units,3000)
  assert.deepEqual(live(result).map(i=>i.id),['n4','n5'])
  const first=sql.prepare("SELECT * FROM items WHERE room=? AND id='n0'").get(id)
  assert.deepEqual([first.deleted,first.payload,first.points],[1,'{}',0])
  await send(id,{op:'settings',limit:3000})
  assert.deepEqual(live(await sync(id)).map(i=>i.id),['n3','n4','n5'])
  await send(id,{op:'settings',limit:10000})
  assert.deepEqual(live(await sync(id)).map(i=>i.id),['n1','n2','n3','n4','n5'])
  console.log('OK · Ровно 3000 единиц, самая старая запись очищена, частичное восстановление')
}

// Детерминированная модель эффектов React только для сценария useBoard ниже.
// Здесь нет DOM, отрисовки или WebRTC. Реальный sync вызывает обработчик проекта в памяти.
const hooks = []
let index = 0, effects = []
globalThis.testHooks = {
  useMemo(fn) { return fn() },
  useRef(initial) { return hooks[index++] ??= {current:initial} },
  useState(initial) {
    const state = hooks[index++] ??= {value:typeof initial==='function'?initial():initial}
    return [state.value, next => {state.value = typeof next === 'function' ? next(state.value) : next}]
  },
  useEffect(fn, deps) {
    const entry = hooks[index++] ??= {}
    if (deps && entry.deps && deps.length === entry.deps.length && deps.every((v,n) => Object.is(v,entry.deps[n]))) return
    entry.deps = deps
    effects.push(() => { entry.cleanup?.(); entry.cleanup = fn() })
  },
}
const {useBoard: runController} = await import(local('app/use-board.ts'))
// Attach the surface before running effects, as React does when it commits DOM refs.
const surface = Object.assign(new EventTarget(), {
  matches: () => false,
  setPointerCapture() {},
  contains: target => target === surface,
})
function pointer(type, props) {
  const target = type === 'pointerup' ? window : surface
  target.dispatchEvent(Object.assign(new Event(type, {cancelable:true}), props))
}
function render() {
  index = 0
  const client = runController()
  client.surfaceRef.current = surface
  for (const effect of effects.splice(0)) effect()
  return client
}
{
  const id = newRoom()
  await send(id, put(note('t', 'А')))
  const timers = new Map(), cursors = []
  let serial = 0
  const noop = () => {}
  const globals = {
    document:new EventTarget(), window:Object.assign(new EventTarget(), {history:{replaceState:noop}}),
    location:{href:'http://localhost/?board='+id}, localStorage:{getItem:()=>null,setItem:noop},
    innerWidth:1200, innerHeight:800, requestAnimationFrame:()=>1, cancelAnimationFrame:noop,
    setTimeout(fn, ms) { timers.set(++serial, {fn, ms}); return serial },
    clearTimeout(n) { timers.delete(n) },
    async fetch(url, opts) {
      if(url==='/api/board/'+id+'/stroke'){
        const route=await import(local('app/api/board/[id]/stroke/route.ts'))
        const request=new Request('http://localhost'+url,{...opts,headers:{...opts.headers,cookie}})
        return route.POST(request,{params:Promise.resolve({id})})
      }
      assert.equal(url, '/api/board/'+id)
      if(opts.body instanceof ArrayBuffer){
        const request=new Request('http://localhost'+url,{...opts,headers:{...opts.headers,cookie}})
        return board.POST(request,{params:Promise.resolve({id})})
      }
      const body = JSON.parse(opts.body)
      if (body.op === 'sync') cursors.push(body.cursor)
      return post(id, body)
    },
  }
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, globalThis[key]]))
  Object.assign(globalThis, globals)
  async function waitForSync() {
    const deadline = performance.now() + 5000
    while (performance.now() < deadline) {
      await new Promise(resolve => setImmediate(resolve))
      if ([...timers.values()].some(t => t.fn.name === 'sync') && render().pendingCount === 0) return render()
    }
    throw Error('Синхронизация не завершилась')
  }
  async function poll() {
    const scheduled = [...timers.entries()].find(([,t]) => t.fn.name === 'sync')
    assert.ok(scheduled, 'Ожидался запланированный sync')
    timers.delete(scheduled[0])
    await scheduled[1].fn()
    return render()
  }
  try {
    render()
    await Promise.resolve()
    render()
    const initial = await waitForSync()
    assert.equal(initial.connected, true)
    assert.equal(initial.items[0]?.text, 'А')
    initial.setTool('select')
    let c = render()
    const event = {clientX:c.view.x+20*c.view.z, clientY:c.view.y+20*c.view.z, pointerId:1,
      pointerType:'mouse', button:0, buttons:1}
    pointer('pointerdown', event)
    assert.equal(render().chosen?.id, 't')
    await send(id, put(note('t', 'Б')))
    c = await poll()
    pointer('pointerup', {...event,buttons:0})
    c = await poll()
    const saved = live(await sync(id))[0].text
    assert.equal(saved, 'Б')
    check('После отпускания стикера клиент догоняет правку другого участника', c.items[0]?.text === saved,
      'клиент «' + c.items[0]?.text + '», сервер «' + saved + '», курсоры ' + cursors.join(' → '))

    // Возврат на вкладку вызывает полную синхронизацию, затем имитируем две правки.
    document.dispatchEvent(new Event('visibilitychange'))
    c = await waitForSync()
    assert.equal(c.items[0]?.text, 'Б')
    c.save({...c.items[0], text:'Моя правка'}, c.items[0])
    c = await waitForSync()
    assert.equal(live(await sync(id))[0].text, 'Моя правка')
    await send(id, put(note('t', 'Чужая правка')))
    c = await poll()
    assert.equal(c.items[0]?.text, 'Чужая правка')
    c.undo()
    await waitForSync()
    const afterUndo = live(await sync(id))[0]?.text
    check('Локальная отмена сохраняет более позднюю чужую правку', afterUndo === 'Чужая правка',
      'после отмены на сервере «' + afterUndo + '»')
    for (const text of ['правка 1','правка 2']) {
      c = render()
      c.save({...c.items[0], text}, c.items[0])
      c = await waitForSync()
    }
    for (const [method, text] of [['undo','правка 1'],['undo','Чужая правка'],['redo','правка 1'],['redo','правка 2']]) {
      c[method]()
      c = await waitForSync()
      assert.equal(live(await sync(id))[0].text, text)
    }
    c.remove(c.items[0])
    c = await waitForSync()
    assert.equal(live(await sync(id)).length, 0)
    c.undo()
    c = await waitForSync()
    assert.equal(live(await sync(id))[0].text, 'правка 2')
    c.prepareClear()
    c.clear()
    c = await waitForSync()
    assert.equal(c.ready, true)
    assert.equal(c.items.length, 0)
    assert.equal(c.canUndo, false)
    assert.equal((await sync(id)).room.generation, 1)
    console.log('OK · Отмена, повтор, восстановление и очистка через контроллер')
    assert.equal(c.limit,40000)
    const draw=id=>({...note(id,''),kind:'stroke',points:Array.from({length:1200},(_,n)=>[n,n%2,.5])})
    c.save(draw('old'))
    c=await waitForSync()
    c.save(draw('middle'))
    c=await waitForSync()
    assert.equal(c.items.length,2)
    c.settings(2000)
    assert.deepEqual(render().items.map(i=>i.id),['middle'],'Уменьшение лимита действует до ответа сервера')
    c=await waitForSync()
    c.save(draw('new'))
    assert.deepEqual(render().items.map(i=>i.id),['new'],'Переполнение сразу убирает старый штрих')
    c=await waitForSync()
    assert.deepEqual(live(await sync(id)).map(i=>i.id),['new'])
    assert.equal(c.reserveUnits,2400)
    c.settings(40000)
    c=await waitForSync()
    assert.deepEqual(c.items.map(i=>i.id).sort(),['middle','new','old'])
    assert.equal(c.reserveUnits,0)
    c.undo()
    c=await waitForSync()
    assert.deepEqual(c.items.map(i=>i.id).sort(),['middle','old'])
    assert.equal(c.canUndo,false)
    c.prepareClear()
    c.clear()
    c=await waitForSync()
    console.log('OK · Мгновенная очистка до ответа сервера, синхронизация и отсутствие восстановления в истории')

    // Use actual pointer handlers, then read back the result through the sync route.
    const gesture=(points,pointerType='pen')=>{
      const client=render(), view=client.view
      const e=([x,y])=>({...event,pointerType,clientX:view.x+x*view.z,clientY:view.y+y*view.z})
      pointer('pointerdown', e(points[0]))
      for(const p of points.slice(1))pointer('pointermove', e(p))
      pointer('pointerup', {...e(points.at(-1)),buttons:0})
    }
    c.save({...note('drag-me','test'),x:100,y:100,w:150,h:110})
    c=await waitForSync()
    c.setTool('select')
    gesture([[120,120],[140,145],[180,170]],'mouse')
    c=await waitForSync()
    assert.deepEqual([c.items[0].x,c.items[0].y],[160,150])
    assert.equal(sql.prepare('SELECT count(*) AS n FROM board_operations WHERE room=? AND motion IS NOT NULL').get(id).n,1)
    c.undo()
    c=await waitForSync()
    assert.deepEqual([c.items[0].x,c.items[0].y],[100,100])
    c.redo()
    c=await waitForSync()
    assert.deepEqual([c.items[0].x,c.items[0].y],[160,150])
    c.prepareClear()
    c.clear()
    c=await waitForSync()
    console.log('OK · Перемещение одного объекта, отмена и повтор без пересылки содержимого')
    const construct=async (type,points)=>{
      render().chooseGeometry(type)
      for(const p of points)gesture([p])
      const saved=await waitForSync()
      const item=saved.items.find(i=>i.geometry?.type===type)
      assert.ok(item,type+' — '+(saved.saveError||saved.toast))
      const stored=live(await sync(id)).find(i=>i.id===item.id)
      assert.equal(stored?.geometry?.type,type)
      return item
    }
    const polygon=await construct('polygon',[[10,10],[120,10],[140,130],[30,120],[11,10]])
    assert.equal(polygon.geometry.handles.length,4)
    await construct('star',[[200,150],[200,60]])
    await construct('dodecagon',[[420,110],[420,20]])
    const triangle=await construct('triangle',[[100,300],[320,300],[120,450]])
    const median=await construct('median',[[120,450]])
    assert.deepEqual(resolveGeometry(median,new Map([[triangle.id,triangle]])).vertices,[[120,450],[210,300]])
    const incircle=await construct('incircle',[[150,350]])
    assert.equal(incircle.geometry.parents[0].itemId,triangle.id)
    const circle=await construct('circle',[[550,320],[650,320]])
    await construct('tangent',[[550,220]])
    await construct('chord',[[650,320],[550,420]])
    render().remove(circle)
    c=await waitForSync()
    assert.ok(c.items.every(i=>!['tangent','chord','circle'].includes(i.geometry?.type)))
    c.undo()
    c=await waitForSync()
    assert.equal(c.items.filter(i=>['tangent','chord','circle'].includes(i.geometry?.type)).length,3)
    c.prepareClear()
    c.clear()
    c=await waitForSync()
    c.toggleAutoShapes();c.toggleCalligraphy()
    const corners=[[100,100],[340,100],[340,265],[100,265],[100,100]]
    const path=corners.slice(1).flatMap(([x,y],i)=>Array.from({length:31},(_,k)=>
      [corners[i][0]+(x-corners[i][0])*k/30,corners[i][1]+(y-corners[i][1])*k/30]))
    gesture(path)
    c=await waitForSync()
    assert.deepEqual(c.items.map(i=>i.geometry?.type),['rectangle'])
    c.undo()
    c=await waitForSync()
    assert.equal(c.items.length,1)
    assert.equal(c.items[0].kind,'stroke')
    assert.equal(c.items[0].calligraphy,true)
    c.redo()
    c=await waitForSync()
    assert.equal(c.items[0].geometry.type,'rectangle')
    console.log('OK · Перо, построения, зависимые фигуры, оба режима письма вместе и возврат исходной каллиграфии')
    c.prepareClear()
    c.clear(); c=await waitForSync()
    for(let k=0;k<3;k++){
      const item={...note('many'+k,''),kind:'stroke',size:3,points:Array.from({length:12000},(_,n)=>[Math.fround(450+118*Math.sin(.01*n)),Math.fround(234+100*Math.cos(.018*n)),.5])}
      await send(id,put(item))
    }
    c=await poll()
    c.setTool('select')
    gesture([[1,1],[610,380]],'mouse')
    c=render()
    assert.equal(c.selectedItems.length,3)
    assert.ok(JSON.stringify(c.selectedItems).length>1048576)
    c.removeSelected()
    c=await waitForSync()
    assert.equal(live(await sync(id)).length,0)
    assert.equal(c.canUndo,true)
    c.undo()
    c=await waitForSync()
    assert.equal(c.saveError,'')
    const recovered=live(await sync(id))
    assert.equal(recovered.length,3)
    assert.equal(recovered.reduce((sum,i)=>sum+i.points.length,0),36000)
    assert.equal(c.canRedo,true)
    c.redo()
    c=await waitForSync()
    assert.equal(live(await sync(id)).length,0)
    assert.equal(c.canUndo,true)
    c.undo()
    c=await waitForSync()
    assert.equal(c.items.length,3)
    console.log('OK · Атомарная отмена и повтор для 36 000 точек, свыше 1 МиБ JSON')
  } finally {
    for (const hook of hooks) hook.cleanup?.()
    Object.assign(globalThis, previous)
  }
}
{
  const id = newRoom()
  const batch = DB.batch
  const log = console.error
  try {
    DB.batch = async () => { throw Error('Искусственный временный сбой БД') }
    console.error = () => {}
    const response = await post(id, put(note('t', 'Текст')))
    check('Временная ошибка БД получает статус для повтора', response.status >= 500, 'HTTP ' + response.status)
  } finally {
    DB.batch = batch
    console.error = log
  }
}
{
  const id=newRoom(), a=note('a','первый'), b=note('b','второй')
  await send(id,put(a))
  await send(id,put(b))
  const move={op:'move',dx:50,dy:-10,generation:0,operationId:'move1',
    expected:[a,b].map(i=>({id:i.id,exists:true,commit:i.commit}))}
  const first=await send(id,move)
  assert.equal((await send(id,move)).revision,first.revision)
  assert.equal((await post(id,{...move,dx:90})).status,409)
  const after=await sync(id)
  assert.ok(after.items.every(i=>i.x===50 && i.y===-10 && i.commit==='move1' && i.version===3))
  const next={...move,operationId:'move2',expected:move.expected.map(e=>({...e,commit:'move1'}))}
  await send(id,put(note('b','правка')))
  assert.equal((await post(id,next)).status,409)
  assert.equal(live(await sync(id)).find(i=>i.id==='a').x,50)
  assert.equal((await post(id,{op:'clear'})).status,409)
  const clear={op:'clear',operationId:'clear',expectedRevision:after.room.revision}
  assert.equal((await post(id,clear)).status,409)
  await send(id,{...clear,expectedRevision:4})
  assert.equal((await post(id,{...put(note('c','отложено')),operationId:'new',generation:0,expected:[{id:'c',exists:false}]})).status,409)
  const latest=await send(id,{op:'sync',cursor:-1,protocol:3,client:'tester'})
  assert.equal(latest.items.length,0)
  assert.ok(latest.draftScope)
  sql.prepare('UPDATE items SET deleted_at=1 WHERE room=?').run(id)
  const old=await send(id,{op:'sync',cursor:2,protocol:3,client:'tester'})
  assert.ok(old.full)
  assert.equal(old.items.length,0)
  console.log('OK · Атомарное перемещение, устаревший курсор, версия очистки и отложенная запись')
}
{
  const id=newRoom()
  const start=note('t','старт')
  await send(id,put(start))
  const edit=text=>({...put(note('t',text)),operationId:crypto.randomUUID(),generation:0,
    expected:[{id:'t',exists:true,commit:start.commit}]})
  const results=await Promise.all([post(id,edit('А')),post(id,edit('Б'))])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  assert.equal((await sync(id)).room.revision,2)
  console.log('OK · Из двух правок одной версии принята только одна')
}
{
  const id=newRoom()
  const route=await import(local('app/api/board/[id]/stroke/route.ts'))
  const {encodeStroke}=await import(local('lib/stroke-codec.ts'))
  const {sendWrite}=await import(local('lib/board-outbox.ts'))
  const item={kind:'stroke',id:'ink',color:'#2d50ff',x:0,y:0,size:3,points:[[0,0,.5]],commit:'c1'}
  const originalFetch=globalThis.fetch
  let count=0
  globalThis.fetch=async (url,opts)=>{
    const request=new Request('http://localhost'+url,{...opts,headers:{...opts.headers,cookie}})
    const response=await route.POST(request,{params:Promise.resolve({id})})
    assert.equal(response.status,200)
    if(++count===1){
      await send(id,put({...item,commit:'c2',x:100}))
      throw Error('Ответ потерян после успешного сохранения')
    }
    return response
  }
  try {
    const write={body:{op:'put',operationId:'c1',generation:0,expected:[{id:'ink',exists:false}]},packed:encodeStroke(item),created:Date.now()}
    const result=await sendWrite(id,write,new AbortController().signal,()=>{})
    assert.equal(result.ok,true)
    assert.equal(count,2)
    assert.equal((await sync(id)).room.revision,2)
    assert.equal(live(await sync(id))[0].x,100)
    console.log('OK · Потеря ответа на бинарный запрос и безопасная повторная отправка')
  } finally {globalThis.fetch=originalFetch}
}
const {BOARD_WIRE,readSync,encodePacket,decodePacket}=await import(local('lib/board-wire.ts'))
const {BoardDocument}=await import(local('lib/board-document.ts'))
async function download(id,cursor=-1,extra={}){
  const request=new Request('http://localhost/api/board/'+id,{
    method:'POST',headers:{cookie,Accept:BOARD_WIRE,'Content-Type':'application/json'},
    body:JSON.stringify({op:'sync',client:'viewer',protocol:4,heartbeat:false,cursor,generation:0,...extra}),
  })
  const r=await board.POST(request,{params:Promise.resolve({id})})
  assert.ok(r.ok,String(r.status))
  const bytes=(await r.clone().arrayBuffer()).byteLength
  return {...await readSync(r),bytes}
}
{
 const id=newRoom()
 const doc=new BoardDocument(),items=new Map()
 const merge=(updates,full=false)=>doc.merge(items,updates,full,()=>true,()=>{})
 const strokes=Array.from({length:40},(_,i)=>({...note(crypto.randomUUID(),''),kind:'stroke',size:3,
    points:Array.from({length:1000},(_,n)=>[Math.fround(50*Math.sin(n/20)+i*10),Math.fround(Math.cos(n/20)*80+i),.5])}))
 for(const item of strokes)await send(id,put(item))
 const start=await download(id)
 assert.equal(start.items.length,40)
 assert.deepEqual(start.items,live(await sync(id)))
 merge(start.items,true)
 const cursor=start.room.revision
 const shift={op:'move',generation:0,operationId:crypto.randomUUID(),dx:25,dy:-10,
   expected:strokes.map(i=>({id:i.id,exists:true,commit:i.commit}))}
 const move=await send(id,shift)
 assert.equal((await send(id,shift)).duplicate,true)
 const delta=await download(id,cursor)
 const old=await send(id,{op:'sync',protocol:3,cursor,heartbeat:false,client:'legacy'})
 assert.equal(delta.items.length,0)
 assert.ok(delta.bytes<5000)
 const legacy=Buffer.byteLength(JSON.stringify(old))
 console.log('OK · 40 × 1000 точек. Первый снимок v4',start.bytes,'байт, сдвиг v3 / v4',legacy,'/',delta.bytes)
 const corrupted=structuredClone(delta.patch)
 corrupted.moves[0].ids.push('missing')
 assert.equal(doc.expand(corrupted,cursor,move.revision,0),null)
 assert.equal(doc.expand(delta.patch,cursor,move.revision,1),null)
 const moved=doc.expand(delta.patch,cursor,move.revision,0)
 merge(moved)
 assert.deepEqual([...items.values()],old.items)
 assert.equal(doc.expand(delta.patch,move.revision,move.revision,0),null)
 const single={...shift,operationId:crypto.randomUUID(),expected:[{...shift.expected[0],commit:shift.operationId}]}
 await send(id,single)
 const pair=await download(id,cursor)
 assert.equal(pair.patch.moves.length,2)
 merge(doc.expand((await download(id,move.revision)).patch,move.revision,pair.room.revision,0))
 assert.deepEqual([...items.values()],live(await sync(id)))
 assert.equal((await post(id,{...single,operationId:crypto.randomUUID()})).status,409)
 sql.prepare("UPDATE board_operations SET motion=NULL WHERE room=? AND id=?").run(id,shift.operationId)
 const fallback=await download(id,cursor)
 assert.equal(fallback.patch,undefined)
 assert.deepEqual(fallback.items,[...items.values()])
 const restored={op:'batch',operationId:crypto.randomUUID(),generation:0,restore:true,
   upserts:[{...strokes[0],id:'old'}],removeIds:[],expected:[{id:'old',exists:false}]}
 assert.equal((await post(id,restored)).status,409)
 assert.deepEqual(live(await sync(id)),[...items.values()])
 await send(id,{op:'clear',expectedRevision:pair.room.revision,operationId:crypto.randomUUID()})
 const after=await download(id,pair.room.revision)
 assert.equal(after.full,true)
 assert.deepEqual(live(after),[])
 assert.equal(after.room.generation,1)
 console.log('OK · Пропуск, повтор, конфликт, смена поколения и защита новых записей при отмене')
}
{
 const id=newRoom()
 const first=await download(id)
 const resumed=await download(id,-1,{draftTicket:first.ticket})
 assert.equal(resumed.previous,first.draftScope)
 assert.equal((await download(newRoom(),-1,{draftTicket:first.ticket})).previous,undefined)
 assert.equal((await download(id,-1,{draftTicket:first.ticket+'x'})).previous,undefined)
 const change={op:'settings',limit:50000,previous:40000,generation:0}
 await send(id,change)
 assert.equal((await post(id,{...change,limit:2000})).status,409)
 assert.equal((await sync(id)).room.ink_limit,50000)
 const old={op:'title',previous:'Тест',title:'Новое название'}
 await send(id,old)
 assert.equal((await post(id,{...old,title:'Неверное'})).status,409)
 for(const n of [2,5,20]){
   const base=(await sync(id)).room.revision
   const reads=Array.from({length:n-1},(_,i)=>download(id,base,{wait:true,client:'reader-'+i}))
   await new Promise(r=>setTimeout(r,5))
   const saved=await send(id,put(note('test'+n,'ok')))
   for(const data of await Promise.all(reads)){
     assert.equal(data.room.revision,saved.revision)
     assert.equal(data.items[0].id,'test'+n)
   }
 }
 console.log('OK · Ожидающие читатели в комнатах с 2, 5 и 20 участниками, повторный вход и защита настроек')
}
{
 const id=newRoom()
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
 const upload=async()=>{const r=await post(id,png,assets);assert.equal(r.status,201);return (await r.json()).id}
 const asset=await upload()
 const img={...note('photo','abc'),kind:'image',assetId:asset,w:60,h:60}
 await send(id,put(img))
 await send(id,{op:'delete',itemId:img.id})
 await upload()
 assert.ok(files.has(id+'/'+asset))
 await send(id,put({...img,commit:crypto.randomUUID()}))
 const orphaned=()=>sql.prepare('SELECT orphaned_at FROM assets WHERE room=? AND id=?').get(id,asset)
 assert.equal(orphaned().orphaned_at,null)
 await send(id,{op:'delete',itemId:img.id})
 assert.ok(orphaned().orphaned_at)
 sql.prepare('UPDATE assets SET orphaned_at=1 WHERE room=? AND id=?').run(id,asset)
 await upload()
 assert.equal(files.has(id+'/'+asset),false)
 assert.equal(orphaned(),undefined)
 console.log('OK · Удаление изображений, защита восстановленных и освобождение квоты через сутки')
}
{
 const items=[{kind:'stroke',points:[[.123456789,Math.PI,.5]]},{kind:'stroke',points:[[0,2,.7]]}]
 const packet=encodePacket({},'items',items)
 assert.deepEqual(decodePacket(packet,'items').items,items)
 assert.throws(()=>decodePacket(packet.slice(0,-1),'items'))
 assert.throws(()=>decodePacket(new ArrayBuffer(10),'items'))
}

sql.close()
console.log('Нарушений проверяемых свойств:', failed)
process.exitCode = failed ? 1 : 0
