const characters=new Intl.Segmenter(undefined,{granularity:'grapheme'})
const shoutDuration=5000
const avatars = require('./avatars.json')
const http = require('node:http')
const fs = require('node:fs')
const {randomUUID, randomInt} = require('node:crypto')
const {Server} = require('socket.io')

function createGame(key) {
  if (!key) throw Error('Set HOST_KEY before starting')
  const files = new Map(['index.html','app.js','style.css','language.js'].map((file,i)=>[
    i ? '/'+file : '/', [['text/html','text/javascript','text/css','text/javascript'][i],fs.readFileSync(__dirname+'/public/'+file)]
  ]))
  for(const name of ['animals','guests','court','night','council']){
    files.set('/'+name+'.webp',['image/webp',fs.readFileSync(__dirname+'/public/'+name+'.webp')])
  }
  const server = http.createServer((req,res)=>{
    if(req.url==='/health') return res.end('ok')
    const file=files.get(req.url)
    if(!file) return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':file[0]==='image/webp'?file[0]:file[0]+'; charset=utf-8','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'"})
    res.end(file[1])
  })
  const io=new Server(server,{maxHttpBufferSize:4096})
  let language='en'
  let players=[], phase='Lobby', turn=0, history=[], messages=[], winner=''
  const living=()=>players.filter(p=>!p.out)
  const spies=()=>living().filter(p=>p.role==='Traitor')
  const online=p=>Boolean(p.socket?.connected)
  function send(s){
    const me=players.find(p=>p.socket===s)
    const secret=me && spies().includes(me) && !winner
    const visible=phase==='Council' || (phase==='Night' && secret)
    s.emit('state',{
      language,phase,turn,winner,history,host:!!s.data.host,me:me?.id,
      ...(secret ? {messages} : {}),
      players:players.map(p=>({
        id:p.id,avatar:p.avatar,name:p.name,online:online(p),out:p.out,
        role:p===me || p.out || winner || (secret && p.role==='Traitor') ? p.role : undefined,
        vote:visible ? p.vote : undefined
      }))
    })
  }
  function broadcast(privateOnly=false){
    if(privateOnly) {
      for(const p of spies()) if(online(p)) send(p.socket)
    } else for(const s of io.sockets.sockets.values()) send(s)
  }
  function advance(next){
    phase=next
    turn++
    for(const p of players) p.vote=null
    broadcast()
  }
  function exclude(target){
    const ballot=phase==='Council' ? living().filter(p=>p.vote).map(p=>[p.name,players.find(q=>q.id===p.vote).name]) : []
    history.unshift({phase,name:target.name,role:target.role,ballot})
    target.out=true
    if(!spies().length) winner='Loyalists'
    else if(living().length===2) winner='Traitors'
    advance(winner?'Finished':phase==='Night'?'Council':'Night')
  }
  io.on('connection',s=>{
    const fail=msg=>s.emit('notice',msg)
    s.emit('avatars',avatars)
    s.on('avatar',(id,reply)=>{
      if(typeof reply!=='function') return
      const me=players.find(p=>p.socket===s)
      if(!me) return reply('Join the game first.')
      if(!Number.isInteger(id) || id<0 || id>=avatars.length) return reply('Unknown avatar.')
      if(id===me.avatar) return reply(null)
      if(players.some(p=>p.avatar===id)) return reply('Someone just took that avatar. Choose another.')
      me.avatar=id
      broadcast()
      reply(null)
    })
    const returning=players.find(p=>p.token===s.handshake.auth?.token)
    if(returning){
      const old=returning.socket
      returning.socket=s
      old?.disconnect()
      broadcast()
    } else send(s)
    // Replay only the unexpired part to a newly connected browser.
    for(const p of players){
      const remaining=p.shoutUntil-Date.now()
      if(remaining>0) s.emit('shout',p.id,p.shout,remaining)
    }
    s.on('shout',(value,reply)=>{
      if(typeof reply!=='function') return
      const me=players.find(p=>p.socket===s)
      if(!me || (me.out && !winner)) return reply('Only active players can shout during a game.')
      const text=typeof value==='string' && value.trim().normalize('NFC')
      if(!text || text.length>512 || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(text)
        || !/[^\p{C}\p{M}\s]/u.test(text) || Array.from(characters.segment(text)).length>25)
        return reply('Use 1–25 visible characters.')
      if(me.shoutUntil>Date.now()) return reply('Wait for your bubble to disappear.')
      me.shout=text
      const until=Date.now()+shoutDuration
      me.shoutUntil=until
      setTimeout(()=>{
        if(me.shoutUntil===until){
          delete me.shout
          delete me.shoutUntil
        }
      },shoutDuration).unref()
      io.emit('shout',me.id,text,shoutDuration)
      reply(null)
    })
    let attempts=0, lastChat=0
    s.on('language',value=>{
      if(!s.data.host || !['en','sv'].includes(value) || language===value) return
      language=value
      broadcast()
    })
    s.on('host',value=>{
      if(++attempts>5 || value!==key) return fail('Check the host key. Reload after five attempts.')
      s.data.host=true
      send(s)
    })
    s.on('join',value=>{
      if(phase!=='Lobby'||players.some(p=>p.socket===s)) return fail('Joining is closed.')
      const name=typeof value==='string' && value.trim().normalize('NFKC')
      if(!name || name.length>20 || /[\p{C}]/u.test(name)) return fail('Use 1–20 printable characters.')
      if(players.some(p=>p.name.toLowerCase()===name.toLowerCase())) return fail('That name is taken.')
      if(players.length>=30) return fail('Lobby full.')
      const token=randomUUID()
      const available=avatars.map((_,i)=>i).filter(i=>!players.some(p=>p.avatar===i))
      players.push({name,avatar:available[randomInt(available.length)],token,id:randomUUID(),socket:s,out:false})
      s.emit('token',token)
      broadcast()
    })
    s.on('start',()=>{
      if(!s.data.host || phase!=='Lobby') return
      players=players.filter(online)
      if(players.length<4) return fail('Connect at least four players.')
      const pool=[...players]
      for(const p of players) p.role='Loyalist'
      for(let i=0;i<2;i++) pool.splice(randomInt(pool.length),1)[0].role='Traitor'
      advance('Night')
    })
    s.on('reset',version=>{
      if(!s.data.host || version!==turn) return
      players=players.filter(online)
      for(const p of players) Object.assign(p,{out:false,role:undefined,shout:undefined,shoutUntil:0})
      messages=[]
      history=[]
      winner=''
      advance('Lobby')
    })
    s.on('leave',()=>{
      if(phase!=='Lobby') return
      players=players.filter(p=>p.socket!==s)
      broadcast()
    })
    s.on('chat',(version,value)=>{
      const me=spies().find(p=>p.socket===s)
      if(!me || winner || version!==turn || typeof value!=='string' || !value.trim() || value.length>300) return
      if(Date.now()-lastChat<300) return fail('Wait a moment between messages.')
      lastChat=Date.now()
      messages.push({name:me.name,text:value.trim()})
      messages=messages.slice(-80)
      broadcast(true)
    })
    s.on('vote',(version,id)=>{
      if(version!==turn || !['Council','Night'].includes(phase)) return
      const night=phase==='Night'
      const voters=night?spies():living()
      const me=voters.find(p=>p.socket===s)
      const target=living().find(p=>p.id===id)
      if(!me || !target || target===me || (night && target.role==='Traitor')) return
      me.vote=me.vote===id?null:id
      if(voters.filter(p=>p.vote===id).length>voters.length/2) exclude(target)
      else broadcast(night)
    })
    s.on('disconnect',()=>{
      const p=players.find(p=>p.socket===s)
      if(p){p.socket=null;broadcast()}
    })
  })
  return {server,io}
}
if(require.main===module) createGame(process.env.HOST_KEY).server.listen(process.env.PORT||3000)
module.exports=createGame
