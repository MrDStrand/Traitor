const test=require('node:test')
const assert=require('node:assert/strict')
const client=require('socket.io-client').io
const create=require('./server')
const {once}=require('node:events')
const {randomUUID}=require('node:crypto')

test('Private night, split targets, public majority, final two and reset',{timeout:8000},async t=>{
  const key=randomUUID()
  const {server,io}=create(key)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const seats=[]
  t.after(()=>{for(const s of seats)s.close();io.close()})
  async function act(observer,s,event,...args){
    const next=once(observer,'state')
    s.emit(event,...args)
    return (await next)[0]
  }
  for(let i=0;i<6;i++){
    const s=client('http://127.0.0.1:'+server.address().port)
    seats.push(s)
    await once(s,'state')
    const state=await act(s,s,'join','P'+i)
    s.pid=state.me
  }
  const host=seats[5]
  await act(host,host,'host',key)
  const all=Promise.all(seats.map(s=>once(s,'state').then(([v])=>v)))
  seats[0].emit('start')
  host.emit('start')
  const states=await all
  const portraits=states[0].players.map(p=>p.avatar)
  assert.equal(new Set(portraits).size,seats.length)
  assert.ok(portraits.every(id=>Number.isInteger(id) && id>=0 && id<require('./avatars.json').length))
  for(const v of states) assert.deepEqual(v.players.map(p=>p.avatar),portraits)
  const traitors=seats.filter((_,i)=>states[i].messages)
  const loyal=seats.filter(s=>!traitors.includes(s))
  assert.equal(traitors.length,2)
  const [a,b]=traitors
  const [x,y,z,w]=loyal
  for(const s of loyal){
    const v=states[seats.indexOf(s)]
    assert.deepEqual(v.players.filter(p=>p.role).map(p=>p.role),['Loyalist'])
    assert.equal(v.host,s===host)
  }
  for(const value of [' ', 'x'.repeat(26), '🦊'.repeat(26), {id:x.pid,text:'fake'}, 'one\ntwo']){
    assert.match(await a.emitWithAck('shout',value),/1–25/)
  }
  const heard=once(x,'shout')
  const shout='🦊'.repeat(25)
  assert.equal(await a.emitWithAck('shout',shout),null)
  assert.deepEqual(await heard,[a.pid,shout,5000])
  assert.match(await a.emitWithAck('shout','again'),/Wait/)
  let leaks=0
  const count=()=>leaks++
  x.on('state',count)
  assert.equal((await act(a,a,'chat',1,'secret')).messages[0].text,'secret')
  x.emit('vote',1,y.pid)
  a.emit('vote',1,b.pid)
  await act(a,a,'vote',1,x.pid)
  assert.equal((await act(a,b,'vote',1,y.pid)).phase,'Night')
  assert.equal(leaks,0)
  x.off('state',count)
  const council=await act(a,b,'vote',1,x.pid)
  assert.equal(council.phase,'Council')
  assert.ok(council.players.every(p=>!p.vote))
  assert.match(await x.emitWithAck('shout','spoiler'),/active players/)
  x.emit('vote',2,y.pid)
  a.emit('vote',1,y.pid)
  await act(a,a,'vote',2,y.pid)
  const partial=await act(a,b,'vote',2,y.pid)
  assert.equal(partial.players.filter(p=>p.vote===y.pid).length,2)
  assert.equal((await act(a,w,'vote',2,y.pid)).history[0].ballot.length,3)
  await act(a,a,'vote',3,z.pid)
  await act(a,b,'vote',3,z.pid)
  await act(a,a,'vote',4,w.pid)
  const end=await act(a,b,'vote',4,w.pid)
  assert.equal(end.winner,'Traitors')
  assert.ok(end.players.every(p=>p.role))
  const reset=await act(a,host,'reset',end.turn)
  assert.equal(reset.phase,'Lobby')
  assert.deepEqual(reset.players.map(p=>p.avatar),portraits)
  assert.equal(await a.emitWithAck('shout','new match'),null)
  assert.ok(reset.players.every(p=>!p.role&&!p.out))
})

test('Avatar ownership, locked name, simultaneous requests and reconnect',{timeout:8000},async t=>{
  const {server,io}=create(randomUUID())
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const sockets=[]
  t.after(()=>{for(const s of sockets)s.close();io.close()})
  async function connect(token){
    const s=client('http://127.0.0.1:'+server.address().port,{auth:{token}})
    sockets.push(s)
    s.on('state',state=>s.view=state)
    await once(s,'state')
    return s
  }
  const a=await connect(), b=await connect()
  assert.match(await a.emitWithAck('shout','spectator'),/active players/)
  assert.match(await a.emitWithAck('avatar',0),/Join/)
  const token=once(a,'token')
  a.emit('join','Ada')
  await once(a,'state')
  const joined=once(b,'token')
  b.emit('join','Bo')
  await joined
  if(b.view.players.length<2) await once(b,'state')
  const original=b.view.players
  for(const id of [-1,55,1.1,'1',null,{name:'New',avatar:2}]){
    assert.match(await a.emitWithAck('avatar',id),/Unknown/)
  }
  assert.match(await a.emitWithAck('avatar',original[1].avatar),/took/)
  const pick=[54,53,52].find(id=>original.every(p=>p.avatar!==id))
  const result=await Promise.all([a,b].map(s=>s.emitWithAck('avatar',pick)))
  assert.equal(result.filter(v=>v===null).length,1)
  a.emit('join','New')
  await once(a,'notice')
  const again=await connect((await token)[0])
  assert.deepEqual(again.view.players.map(p=>p.name),['Ada','Bo'])
  assert.deepEqual(again.view.players.map(p=>p.avatar),original.map((p,i)=>result[i]===null?pick:p.avatar))
  assert.equal(again.view.me,original[0].id)
})

test('Only the host can switch languages for everyone, including later arrivals and resets',{timeout:5000}, async t=>{
  const key=randomUUID()
  const {server,io}=create(key)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const clients=[]
  t.after(()=>{for(const s of clients)s.close();io.close()})
  async function connect(){
    const s=client('http://127.0.0.1:'+server.address().port)
    clients.push(s)
    const [state]=await once(s,'state')
    return {s,state}
  }
  async function act(observer,s,event,...args){
    const next=once(observer,'state')
    s.emit(event,...args)
    return (await next)[0]
  }
  const {s:host,state}=await connect()
  assert.equal(state.language,'en')
  const {s:player}=await connect()
  player.emit('language','sv')
  const joined=await act(player,player,'join','Fox')
  assert.equal(joined.language,'en')
  assert.ok(joined.me)
  await act(host,host,'host',key)
  host.emit('language','de')
  const changed=await act(player,host,'language','sv')
  assert.deepEqual(changed,{...joined,language:'sv'})
  const late=await connect()
  assert.equal(late.state.language,'sv')
  const reset=await act(player,host,'reset',changed.turn)
  assert.equal(reset.language,'sv')
  assert.equal((await act(player,host,'language','en')).language,'en')
})
