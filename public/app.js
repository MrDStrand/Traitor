const $=id=>document.getElementById(id)
const socket=io({auth:cb=>cb({token:sessionStorage.seat})})
let turn, timer
function notice(msg){
  $('error').textContent=msg
  clearTimeout(timer)
  timer=setTimeout(()=>$('error').textContent='',4500)
}
socket.on('notice',notice)
socket.on('token',token=>sessionStorage.seat=token)
socket.on('connect',()=>$('network').textContent='● Live')
socket.on('disconnect',reason=>{
  $('network').textContent=reason==='io server disconnect'?'Seat moved to another tab':'Reconnecting…'
  $('wardrobe').close()
  $('board').replaceChildren()
  $('private').hidden=true
})
function emit(event,...args){
  if(socket.connected) socket.emit(event,...args)
  else notice('Wait for a connection.')
}
for(const [id,event] of [['auth','host'],['join','join'],['chat','chat']]){
  $(id).onsubmit=e=>{
    e.preventDefault()
    const field=$(id).querySelector('input')
    if(event==='chat') emit(event,turn,field.value)
    else emit(event,field.value)
    field.value=''
  }
}
$('start').onclick=()=>emit('start')
$('leave').onclick=()=>emit('leave')
$('reset').onclick=()=>{
  const version=turn
  if(confirm('Clear roles, chat and results and return connected players to the lobby?')) emit('reset',version)
}
function add(parent,tag,text,cls=''){
  const node=document.createElement(tag)
  node.textContent=text
  node.className=cls
  parent.append(node)
  return node
}
function portrait(node,id){
  const offset=id>=30?id-30:id
  node.className='avatar'+(id>=30?' court':id>=25?' guest':'')
  node.style.backgroundPosition=(offset%5)*25+'% '+(Math.floor(offset/5)%5)*25+'%'
}
const wardrobe=$('wardrobe')
const choices=[]
socket.on('avatars',names=>{
  $('masks').replaceChildren()
  choices.length=0
  names.forEach((name,id)=>{
    const button=add($('masks'),'button','')
    portrait(add(button,'span',''),id)
    add(button,'span',name)
    button.onclick=()=>{
      if(!socket.connected) return wardrobe.close()
      socket.timeout(5000).emit('avatar',id,(err,message)=>{
        if(err||message){
          $('maskInfo').textContent=message||'Connection interrupted. Try again.'
        }else wardrobe.close()
      })
    }
    choices.push(button)
  })
})
const maskHint='Select a portrait to wear it. Dimmed masks are taken.'
$('changeMask').onclick=()=>{
  $('maskInfo').textContent=maskHint
  wardrobe.showModal()
  $('masks').querySelector('[aria-pressed=true]')?.focus()
}
function updateMasks(me,players){
  $('changeMask').hidden=!me
  if(!me) return wardrobe.close()
  portrait($('currentMask'),me.avatar)
  const owners=new Map(players.map(p=>[p.avatar,p]))
  choices.forEach((button,id)=>{
    const owner=owners.get(id)
    button.disabled=!!owner && owner!==me
    button.setAttribute('aria-pressed',String(owner===me))
    button.title=owner?'Worn by '+owner.name:button.textContent
  })
}
let seen, closeTimer
function reveal(state){
  const dialog=$('reveal')
  if(!state.history.length) dialog.close()
  if(seen!==undefined && state.history.length>seen){
    const event=state.history[0]
    const player=state.players.find(p=>p.name===event.name)
    $('sentence').textContent=event.phase+' · Excluded'
    portrait($('portrait'),player.avatar)
    $('who').textContent=event.name+' was a'
    $('verdict').textContent=event.role
    dialog.className=event.role
    if(dialog.open) dialog.close()
    dialog.showModal()
    clearTimeout(closeTimer)
    closeTimer=setTimeout(()=>dialog.close(),3200)
  }
  seen=state.history.length
}
socket.on('state',state=>{
  const {players,host,phase,winner,history,messages}=state
  if(turn!==state.turn) $('error').textContent=''
  turn=state.turn
  const me=players.find(p=>p.id===state.me)
  updateMasks(me,players)
  const active=players.filter(p=>!p.out)
  const lobby=phase==='Lobby', night=phase==='Night', council=phase==='Council'
  const alive=me&&!me.out
  const online=players.filter(p=>p.online).length
  document.body.classList.toggle('night',night||lobby)
  document.body.classList.toggle('secret',!!messages)
  $('seat').textContent=me?.role?'Your role':'Your seat'
  $('crest').textContent=messages?'⚔':'✦'
  $('board').className=players.length>20?'dense':players.length>15?'compact':''
  reveal(state)
  const needed=Math.floor(active.length/2)+1
  const partner=active.find(p=>p!==me&&p.role==='Traitor')
  $('controls').hidden=!host
  $('access').hidden=host
  $('start').hidden=!lobby
  $('start').disabled=online<4
  $('reset').textContent=lobby?'Clear offline':'Reset'
  $('step').textContent=lobby?'01 / Lobby':winner?'Game over':'Round '+(1+Math.floor(history.length/2))+'  /  '+(night?'02 · Night':'03 · Council')
  $('title').textContent=winner?winner+' win':lobby?'Gather your team':night?(messages?'Choose a Loyalist':'The traitors are choosing'):'Who do you suspect?'
  $('hint').textContent=winner?'All roles revealed. The Game Master can reset for another game.':
    lobby?'Join with your name. The Game Master starts when everyone is here. Minimum 4 players.':
    night?(messages?(partner?'Agree on the same target. Only you two can see your choices.':'You are the last traitor. One click excludes your target.'):'Watch the board for the reveal. Council voting opens next.'):
    'Votes are public. Change your pick or click again to withdraw. A majority ends voting immediately.'
  $('join').hidden=!!me||!lobby
  $('leave').hidden=!me||!lobby
  $('role').textContent=me?me.name+(me.role?' · '+me.role:''):lobby?'Take a seat':'Spectator'
  $('role').className=me?.role||''
  $('status').textContent=me?.out?'Excluded · watching only':me&&!lobby&&!winner?'Your vote · '+(players.find(p=>p.id===me.vote)?.name||'—'):''
  $('count').textContent=lobby?online+' connected':active.length+' remaining'
  $('threshold').textContent=council?needed+' votes to exclude':winner?'Final roles':lobby?'2 secret traitors':(2-history.filter(h=>h.role==='Traitor').length)+' traitor(s) left'
  const board=$('board')
  board.replaceChildren()
  if(!players.length) add(board,'p','Waiting for the first player…')
  for(const p of players){
    const votes=players.filter(v=>v.vote===p.id)
    const b=add(board,'button','',p.out?'out':p.id===me?.vote?'chosen':'')
    b.disabled=!alive||p.out||p===me||!(council||(night&&messages&&!p.role))
    b.onclick=()=>emit('vote',state.turn,p.id)
    portrait(add(b,'span',''),p.avatar)
    const body=add(b,'span','')
    if(p.id===me?.vote) add(b,'span','✓','seal')
    add(body,'b',p.name+(p===me?' · You':''))
    add(body,'div',[!p.online&&'Offline',p.out&&'Out',p.role,lobby&&p.online&&'Ready',votes.length&&'← '+votes.map(v=>v.name).join(', ')].filter(Boolean).join(' · ')||'—',p.role||'')
  }
  $('private').hidden=!messages||!partner
  $('log').replaceChildren()
  if(messages&&partner){
    $('partner').textContent='With '+partner.name
    for(const m of messages) add($('log'),'p',m.name+' › '+m.text)
    $('log').scrollTop=$('log').scrollHeight
  }else $('chat').reset()
  $('rules').hidden=!lobby
  $('history').hidden=lobby
  const list=$('events')
  const expanded=Array.from(list.querySelectorAll('details[open]'),el=>el.dataset.person)
  list.replaceChildren()
  if(!history.length) add(list,'p','No exclusions yet.')
  for(const h of history){
    const item=add(list,h.ballot.length?'details':'div','','event')
    item.dataset.person=h.name
    if(expanded.includes(h.name)) item.open=true
    add(item,h.ballot.length?'summary':'b',h.phase+' · '+h.name+' — '+h.role,h.role)
    for(const [from,to] of h.ballot) add(item,'div',from+' → '+to)
  }
})

