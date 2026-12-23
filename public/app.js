const $=id=>document.getElementById(id)
const socket=io({auth:cb=>cb({token:sessionStorage.seat})})
$('language').onchange=()=>emit('language',$('language').value)
let turn, timer
function notice(msg){
  $('error').textContent=t(msg)
  clearTimeout(timer)
  timer=setTimeout(()=>$('error').textContent='',4500)
}
socket.on('notice',notice)
socket.on('token',token=>sessionStorage.seat=token)
socket.on('connect',()=>$('network').textContent=t('● Live'))
socket.on('disconnect',reason=>{
  $('network').textContent=reason==='io server disconnect'?t('Seat moved to another tab'):t('Reconnecting…')
  $('wardrobe').close()
  clearShouts()
  $('shout').hidden=true
  $('board').replaceChildren()
  $('private').hidden=true
})
function emit(event,...args){
  if(socket.connected) socket.emit(event,...args)
  else notice(t('Wait for a connection.'))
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
  if(confirm(t('Clear roles, chat and results and return connected players to the lobby?'))) emit('reset',version)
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
    button.dataset.animal=name
    add(button,'span',t(name))
    button.onclick=()=>{
      if(!socket.connected) return wardrobe.close()
      socket.timeout(5000).emit('avatar',id,(err,message)=>{
        if(err||message){
          $('maskInfo').textContent=t(message)||t('Connection interrupted. Try again.')
        }else wardrobe.close()
      })
    }
    choices.push(button)
  })
})
const maskHint='Select a portrait to wear it. Dimmed avatars are taken.'
$('changeMask').onclick=()=>{
  $('maskInfo').textContent=t(maskHint)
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
    button.title=owner?t('Worn by ')+owner.name:button.textContent
  })
}
// Bubbles live independently of votes and private messages that rebuild the board.
const bubbles=new Map()
const cards=new Map()
const characters=new Intl.Segmenter(undefined,{granularity:'grapheme'})
let myId
function updateComposer(){
  const count=Array.from(characters.segment($('say').value.trim())).length
  $('length').textContent=count+' / 25'
  $('length').classList.toggle('over',count>25)
  $('speak').disabled=!count || count>25 || bubbles.has(myId)
  $('speak').textContent=bubbles.has(myId)?t('Showing…'):t('Shout')
}
$('say').oninput=updateComposer
$('shout').onsubmit=e=>{
  e.preventDefault()
  const draft=$('say').value
  if(!socket.connected || $('speak').disabled) return
  socket.timeout(5000).emit('shout',draft,(err,msg)=>{
    if(err||msg) return notice(msg||t('Connection interrupted.'))
    if($('say').value===draft) $('say').value=''
    updateComposer()
  })
}
function clearShouts(){
  for(const item of bubbles.values()) clearTimeout(item.timer)
  bubbles.clear()
  cards.clear()
  $('say').value=''
}
socket.on('shout',(id,text,ms)=>{
  const card=cards.get(id)
  if(!card) return
  const old=bubbles.get(id)
  if(old){clearTimeout(old.timer);old.node.remove()}
  const node=add(card,'span',text,'bubble')
  node.dir='auto'
  const timer=setTimeout(()=>{
    node.remove()
    bubbles.delete(id)
    updateComposer()
  },ms)
  bubbles.set(id,{node,timer})
  updateComposer()
})
let seen, closeTimer
function reveal(state){
  const dialog=$('reveal')
  if(!state.history.length) dialog.close()
  const fresh=seen!==undefined && state.history.length>seen
  if(fresh || dialog.open){
    const event=state.history[0]
    $('sentence').textContent=t(event.phase)+t(' · Excluded')
    $('who').textContent=event.name+t(' was a')
    $('verdict').textContent=t(event.role)
    dialog.className=event.role
  }
  if(fresh){
    const player=state.players.find(p=>p.name===state.history[0].name)
    portrait($('portrait'),player.avatar)
    if(dialog.open) dialog.close()
    dialog.showModal()
    clearTimeout(closeTimer)
    closeTimer=setTimeout(()=>dialog.close(),3200)
  }
  seen=state.history.length
}
socket.on('state',state=>{
  const {players,host,phase,winner,history,messages}=state
  if(language!==state.language){
    setLanguage(state.language)
    $('network').textContent=t('● Live')
    $('maskInfo').textContent=t(maskHint)
    $('error').textContent=''
    choices.forEach(button=>button.lastElementChild.textContent=t(button.dataset.animal))
  }
  $('language').value=state.language
  if(turn!==state.turn) $('error').textContent=''
  if(phase==='Lobby' && turn!==state.turn) clearShouts()
  turn=state.turn
  const me=players.find(p=>p.id===state.me)
  updateMasks(me,players)
  const active=players.filter(p=>!p.out)
  const lobby=phase==='Lobby', night=phase==='Night', council=phase==='Council'
  const alive=me&&!me.out
  myId=me?.id
  $('shout').hidden=!me || (me.out&&!winner)
  if($('shout').hidden) $('say').value=''
  updateComposer()
  const online=players.filter(p=>p.online).length
  document.body.classList.toggle('night',night||lobby)
  document.body.classList.toggle('secret',!!messages)
  $('seat').textContent=me?.role?t('Your role'):t('Your seat')
  $('crest').textContent=messages?'⚔':'✦'
  $('board').className=players.length>20?'dense':players.length>15?'compact':''
  reveal(state)
  const needed=Math.floor(active.length/2)+1
  const partner=active.find(p=>p!==me&&p.role==='Traitor')
  $('controls').hidden=!host
  $('access').hidden=host
  $('start').hidden=!lobby
  $('start').disabled=online<4
  $('reset').textContent=lobby?t('Clear offline'):t('Reset')
  $('step').textContent=lobby?t('01 / Lobby'):winner?t('Game over'):t('Round ')+(1+Math.floor(history.length/2))+'  /  '+(night?t('02 · Night'):t('03 · Council'))
  $('title').textContent=winner?t(winner+' win'):lobby?t('Gather your team'):night?(messages?t('Choose a Loyalist'):t('The traitors are choosing')):t('Who do you suspect?')
  $('hint').textContent=winner?t('All roles revealed. The Game Master can reset for another game.'):
    lobby?t('Join with your name. The Game Master starts when everyone is here. Minimum 4 players.'):
    night?(messages?(partner?t('Agree on the same target. Only you two can see your choices.'):t('You are the last traitor. One click excludes your target.')):t('Watch the board for the reveal. Council voting opens next.')):
    t('Votes are public. Change your pick or click again to withdraw. A majority ends voting immediately.')
  $('join').hidden=!!me||!lobby
  $('leave').hidden=!me||!lobby
  $('role').textContent=me?me.name+(me.role?' · '+t(me.role):''):lobby?t('Take a seat'):t('Spectator')
  $('role').className=me?.role||''
  $('status').textContent=me?.out?t('Excluded · watching only'):me&&!lobby&&!winner?t('Your vote · ')+(players.find(p=>p.id===me.vote)?.name||'—'):''
  $('count').textContent=lobby?online+(language==='sv'&&online===1?' ansluten':t(' connected')):active.length+t(' remaining')
  $('threshold').textContent=council?needed+t(' votes to exclude'):winner?t('Final roles'):lobby?t('2 secret traitors'):(2-history.filter(h=>h.role==='Traitor').length)+t(' traitor(s) left')
  const board=$('board')
  cards.clear()
  board.replaceChildren()
  if(!players.length) add(board,'p',t('Waiting for the first player…'))
  for(const p of players){
    const votes=players.filter(v=>v.vote===p.id)
    const b=add(board,'button','',p.out?'out':p.id===me?.vote?'chosen':'')
    b.disabled=!alive||p.out||p===me||!(council||(night&&messages&&!p.role))
    b.onclick=()=>emit('vote',state.turn,p.id)
    portrait(add(b,'span',''),p.avatar)
    const body=add(b,'span','','playerInfo')
    cards.set(p.id,body)
    const bubble=bubbles.get(p.id)
    if(bubble) body.append(bubble.node)
    if(p.id===me?.vote) add(b,'span','✓','seal')
    add(body,'b',p.name+(p===me?t(' · You'):''))
    const detail=add(body,'div',[!p.online&&t('Offline'),p.out&&t('Out'),t(p.role),lobby&&p.online&&t('Ready'),votes.length&&'← '+votes.map(v=>v.name).join(', ')].filter(Boolean).join(' · ')||'—',p.role||'')
    if(detail.textContent===t('Ready')||detail.textContent==='—') detail.className='placeholder'
  }
  $('private').hidden=!messages||!partner
  $('log').replaceChildren()
  if(messages&&partner){
    $('partner').textContent=t('With ')+partner.name
    for(const m of messages) add($('log'),'p',m.name+' › '+m.text)
    $('log').scrollTop=$('log').scrollHeight
  }else $('chat').reset()
  $('rules').hidden=!lobby
  $('history').hidden=lobby
  const list=$('events')
  const expanded=Array.from(list.querySelectorAll('details[open]'),el=>el.dataset.person)
  list.replaceChildren()
  if(!history.length) add(list,'p',t('No exclusions yet.'))
  for(const h of history){
    const item=add(list,h.ballot.length?'details':'div','','event')
    item.dataset.person=h.name
    if(expanded.includes(h.name)) item.open=true
    add(item,h.ballot.length?'summary':'b',t(h.phase)+' · '+h.name+' — '+t(h.role),h.role)
    for(const [from,to] of h.ballot) add(item,'div',from+' → '+to)
  }
})

