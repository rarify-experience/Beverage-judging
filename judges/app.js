import {db,eventId,$,esc,rpc,unwrap,rows,requireUser,toolbar,attributes,guard,message,watch} from '/shared/app.js';
import {criteria} from './criteria.js';
import {createBookmarks} from './bookmarks.js';
let bookmarks;
let account,flights=[],flightWines=[],assignments=[],panels=[],submissions=[],waitingNotes=[],wineNotes=new Map(),wineNoteEdits=new Map(),wineNoteTimers=new Map(),wineNoteQueues=new Map(),drafts=new Map(),currentFlight=null,currentWine=null,openCriterion='sight',queue=Promise.resolve(),submitting=false;
let waitingMessageIndex=0,closedFlightsOpen=false;
const waitingNoteTimer=setInterval(()=>{if(waitingNotes.length>1&&$('#waiting-screen').classList.contains('active')){waitingMessageIndex=(waitingMessageIndex+1)%waitingNotes.length;renderWaitingMessage();}},8000);
window.addEventListener('pagehide',()=>clearInterval(waitingNoteTimer),{once:true});
const draftKey=(f,w)=>f+':'+w;
const storageKey=()=>`rarify-pending-drafts:${account.user.id}:${eventId}`;
function cache(){const pending=Object.fromEntries([...drafts].filter(([,d])=>d.dirty));try{localStorage.setItem(storageKey(),JSON.stringify(pending));}catch{message('Browser backup unavailable. Keep this screen open until drafts are saved.',true);}}
const isRecalled=f=>!!flights.find(x=>x.id===f)?.recalled_at;
const receipt=(f,w)=>submissions.find(s=>s.flight_id===f&&s.wine_id===w);
const flightItems=f=>flightWines.filter(w=>w.flight_id===f).sort((a,b)=>a.position-b.position);
const complete=s=>attributes.every(([id,,max])=>Number.isInteger(s?.[id])&&s[id]>=0&&s[id]<=max);
function scoresFor(f,w){const key=draftKey(f,w);if(!drafts.has(key))drafts.set(key,{scores:{},dirty:false});return drafts.get(key);}
function screen(name){for(const element of document.querySelectorAll('.screen'))element.classList.toggle('active',element.id===name+'-screen');syncRecallUI();}
async function refresh(){const [fs,ws,as,ps,ss,ds,notes,waiting]=await Promise.all([rows('flights'),rows('flight_wines'),rows('flight_panels'),rows('panels'),rows('score_submissions',q=>q.eq('judge_id',account.user.id).order('flight_id').order('wine_id')),rows('score_drafts',q=>q.eq('judge_id',account.user.id).order('flight_id').order('wine_id')),rows('judge_wine_notes',q=>q.eq('judge_id',account.user.id)),rows('waiting_screen_notes',q=>q.eq('active',true).order('sort_order').order('created_at'))]);await bookmarks.refresh();flights=fs.sort((a,b)=>a.number-b.number);flightWines=ws;assignments=as;panels=ps;submissions=ss;waitingNotes=waiting;waitingMessageIndex=waitingNotes.length?waitingMessageIndex%waitingNotes.length:0;for(const note of notes)wineNotes.set(note.wine_id,note.note);for(const [wineId] of wineNotes)if(!notes.some(note=>note.wine_id===wineId))wineNotes.delete(wineId);for(const d of ds){const key=draftKey(d.flight_id,d.wine_id);if(!drafts.has(key)||!drafts.get(key).dirty)drafts.set(key,{scores:Object.fromEntries(attributes.filter(([k])=>d[k]!==null).map(([k])=>[k,d[k]])),dirty:false});}for(const s of submissions)drafts.delete(draftKey(s.flight_id,s.wine_id));cache();renderWaiting();if(currentFlight)renderFlight();if(currentWine&&receipt(currentFlight,currentWine))renderWine();syncRecallUI();}
function renderWaitingMessage(){const box=$('#waiting-message'),text=$('#waiting-message-text');if(!waitingNotes.length){box.hidden=true;return;}box.hidden=false;text.textContent=waitingNotes[waitingMessageIndex]?.message||'';}
function judgeHomeFlights(){
  const judgePanelIds=new Set(panels.map(panel=>panel.id));
  const released=new Map();
  for(const assignment of assignments){
    if(!judgePanelIds.has(assignment.panel_id)||!assignment.released_at)continue;
    const time=Date.parse(assignment.released_at)||0;
    const previous=released.get(assignment.flight_id);
    if(previous===undefined||time<previous)released.set(assignment.flight_id,time);
  }
  const eligible=flights.filter(flight=>released.has(flight.id));
  const completed=flight=>{const wines=flightItems(flight.id);return wines.length>0&&wines.every(wine=>!!receipt(flight.id,wine.wine_id));};
  const paused=eligible.filter(flight=>isRecalled(flight.id));
  const active=eligible.filter(flight=>!isRecalled(flight.id)&&!completed(flight)).sort((a,b)=>released.get(a.id)-released.get(b.id)||a.number-b.number);
  const closed=eligible.filter(flight=>!isRecalled(flight.id)&&completed(flight)).sort((a,b)=>b.number-a.number);
  return {current:active[0]||null,closed,paused};
}
function openFlightFromHome(flightId){if(isRecalled(flightId)){renderWaiting();return;}currentFlight=flightId;currentWine=null;renderFlight();screen('flight');}
function renderWaiting(){
  renderWaitingMessage();
  $('#judge-name').textContent=account.profile.display_name;
  $('#panel-name').textContent=panels.map(panel=>'Panel '+panel.letter).join(' · ')||'Awaiting panel assignment';
  const {current,closed,paused}=judgeHomeFlights();
  const status=$('#waiting-status');
  const flightsBox=$('#waiting-flights');
  if(current){
    const wines=flightItems(current.id),submitted=wines.filter(wine=>receipt(current.id,wine.wine_id)).length;
    status.hidden=false;
    status.textContent='Your next flight is ready';
    flightsBox.innerHTML=`<button class="flight-choice" data-flight="${current.id}"><span class="flight-choice-copy"><span class="flight-choice-label">Current flight</span><strong>Flight ${esc(current.number)}</strong><small>${wines.length} wines · ${submitted} submitted</small></span><span class="flight-choice-arrow" aria-hidden="true">→</span></button>`;
  }else{
    status.hidden=true;
    flightsBox.innerHTML='<div class="awaiting-card"><strong>Awaiting next flight</strong><p>Your next flight will appear here when your moderator releases it.</p></div>';
  }
  if(paused.length){
    const pausedMarkup=paused.map(f=>`<div class="recall-home-card" role="status"><strong>Flight ${esc(f.number)} temporarily paused</strong><p>Your scoring progress is retained. Please wait for the flight to be released again.</p></div>`).join('');
    if(!current){flightsBox.innerHTML=pausedMarkup;status.hidden=true;}
    else flightsBox.insertAdjacentHTML('afterbegin',pausedMarkup);
  }
  flightsBox.querySelector('[data-flight]')?.addEventListener('click',event=>openFlightFromHome(event.currentTarget.dataset.flight));
  $('#closed-flight-count').textContent=String(closed.length);
  const toggle=$('#closed-flights-toggle'),list=$('#closed-flight-list');
  toggle.setAttribute('aria-expanded',String(closedFlightsOpen));
  list.hidden=!closedFlightsOpen;
  list.innerHTML=closed.map(flight=>{const wines=flightItems(flight.id),submitted=wines.filter(wine=>receipt(flight.id,wine.wine_id)).length;return `<button class="closed-flight-item" type="button" data-flight="${flight.id}"><span><strong>Flight ${esc(flight.number)}</strong><small>${wines.length} wines · ${submitted} submitted</small></span><span class="flight-choice-arrow" aria-hidden="true">→</span></button>`;}).join('')||'<p class="closed-flight-empty">Completed flights will appear here.</p>';
  list.querySelectorAll('[data-flight]').forEach(button=>button.addEventListener('click',event=>openFlightFromHome(event.currentTarget.dataset.flight)));
  toggle.onclick=()=>{closedFlightsOpen=!closedFlightsOpen;toggle.setAttribute('aria-expanded',String(closedFlightsOpen));list.hidden=!closedFlightsOpen;};
}
function renderFlight(){const f=flights.find(f=>f.id===currentFlight);if(!f)return;$('#flight-title').textContent=f.name;$('#flight-description').textContent=f.description;const wines=flightItems(f.id),n=wines.filter(w=>receipt(f.id,w.wine_id)).length;$('#progress-fill').style.width=(wines.length?n/wines.length*100:0)+'%';$('#progress-copy').textContent=`${n} of ${wines.length} wines submitted`;$('#wine-list').innerHTML=wines.map(w=>{const s=receipt(f.id,w.wine_id),draft=scoresFor(f.id,w.wine_id);return `<button class="wine-tile" data-wine="${w.wine_id}"><span class="list-number">${w.position}</span><span class="wine-main"><strong>Wine ${esc(w.blind_code)}</strong><span>${bookmarks.has(f.id,w.wine_id)?'★ Noteworthy · ':''}${s?'Submission confirmed':complete(draft.scores)?'Draft complete · ready to submit':Object.keys(draft.scores).length?'Draft in progress':'Not scored'}</span></span><span class="wine-state"><span class="score">${s?s.total+'/20':'›'}</span></span></button>`;}).join('');document.querySelectorAll('[data-wine]').forEach(b=>b.onclick=()=>{if(isRecalled(currentFlight)){syncRecallUI();return;}currentWine=b.dataset.wine;const draft=scoresFor(currentFlight,currentWine);openCriterion=attributes.find(([id])=>draft.scores[id]===undefined)?.[0]||'sight';renderWine();screen('wine');scrollAttributeIntoView(false);});}
function renderWine(){
  const wine=flightItems(currentFlight).find(w=>w.wine_id===currentWine);
  if(!wine)return;
  renderBookmark();
  const submitted=receipt(currentFlight,currentWine),draft=scoresFor(currentFlight,currentWine),scores=submitted||draft.scores;
  const flight=flights.find(f=>f.id===currentFlight);
  const panelIds=new Set(assignments.filter(a=>a.flight_id===currentFlight).map(a=>a.panel_id));
  const panelLabels=panels.filter(p=>panelIds.has(p.id)).map(p=>'Panel '+p.letter);
  $('#wine-focus-name').textContent='Wine '+wine.blind_code;
  $('#wine-focus-description').textContent=flight.description||flight.name;
  $('#wine-context').textContent=['Flight '+flight.number,...panelLabels].join(' · ');
  $('#wine-number').textContent=wine.position;
  $('#wine-name').textContent='Wine '+wine.blind_code;
  $('#wine-status').textContent=submitted?'Submitted · '+submitted.total+'/20':'Private draft';
  $('#draft-status').textContent=submitted?'Receipt: '+new Date(submitted.submitted_at).toLocaleString():draft.dirty?'Changes waiting to save':Object.keys(scores).length?'Draft saved · private to you':'Draft scores save to your account as you work.';
  const filled=criteria.filter(c=>Number.isInteger(scores[c.id])).length;
  $('#attribute-track').innerHTML=criteria.map(c=>`<span class="${Number.isInteger(scores[c.id])?'is-scored':''}"></span>`).join('');
  $('#attribute-track').setAttribute('aria-valuenow',String(filled));
  $('#attribute-progress-copy').textContent=filled+' / '+criteria.length;
  $('#wine-total').textContent=submitted?submitted.total:attributes.reduce((sum,[id])=>sum+(scores[id]??0),0);
  $('#wine-total-label').textContent=submitted||filled===criteria.length?'Wine total':'Draft total';
  $('#criteria-list').innerHTML=criteria.map((c,i)=>`<section class="criterion ${c.id===openCriterion?'open':''}"><button type="button" class="criterion-summary" data-criterion="${c.id}" aria-expanded="${c.id===openCriterion}" aria-controls="criterion-body-${c.id}"><span><span class="title">${esc(c.title)}</span>${c.subtitle?`<span class="subtitle">${esc(c.subtitle)}</span>`:''}</span><span class="criterion-right"><span class="criterion-score">${scores[c.id]??'—'} / ${c.max}</span><span class="criterion-chevron" aria-hidden="true"></span></span></button><div id="criterion-body-${c.id}" class="criterion-body" ${c.id===openCriterion?'':'hidden'}><div class="score-buttons" style="--score-count:${c.max+1}">${Array.from({length:c.max+1},(_,v)=>`<button type="button" class="score-btn ${scores[c.id]===v?'selected':''}" data-score="${v}" data-attribute="${c.id}" aria-pressed="${scores[c.id]===v}" aria-label="${esc(c.title)} score ${v}" ${submitted||submitting||isRecalled(currentFlight)?'disabled':''}>${v}</button>`).join('')}</div><div class="guide"><strong>Scoring guide</strong>${c.guide.map(line=>`<div>${esc(line)}</div>`).join('')}</div><button class="complete-criterion" data-next="${c.id}" ${scores[c.id]===undefined?'disabled':''}>${submitted?'View next attribute':i===criteria.length-1?'Review wine':'Complete attribute'}</button></div></section>`).join('');
  const noteInput=$('#wine-note-input');noteInput.value=wineNoteEdits.has(currentWine)?wineNoteEdits.get(currentWine):(wineNotes.get(currentWine)||'');$('#wine-note-status').textContent='';
  noteInput.oninput=()=>queueWineNoteSave(currentWine,noteInput.value);
  $('#submit-wine').disabled=!!submitted||!complete(draft.scores)||submitting||isRecalled(currentFlight);
  $('#submit-wine').textContent=submitted?'Wine submitted':submitting?'Submitting…':'Submit wine';
  document.querySelectorAll('[data-criterion]').forEach(b=>b.onclick=()=>{openCriterion=openCriterion===b.dataset.criterion?null:b.dataset.criterion;renderWine();if(openCriterion)scrollAttributeIntoView();});
  document.querySelectorAll('[data-next]').forEach(b=>b.onclick=()=>{const i=criteria.findIndex(c=>c.id===b.dataset.next);openCriterion=criteria[i+1]?.id||null;renderWine();scrollAttributeIntoView();});

}

function setWineNoteStatus(wine,text){if(currentWine===wine)$('#wine-note-status').textContent=text;}
function queueWineNoteSave(wine,value){
  wineNoteEdits.set(wine,value);
  setWineNoteStatus(wine,'Saving automatically…');
  clearTimeout(wineNoteTimers.get(wine));
  wineNoteTimers.set(wine,setTimeout(()=>persistWineNote(wine).catch(()=>{}),500));
}
function persistWineNote(wine){
  clearTimeout(wineNoteTimers.get(wine));wineNoteTimers.delete(wine);
  const previous=wineNoteQueues.get(wine)||Promise.resolve();
  const task=previous.catch(()=>{}).then(async()=>{
    const raw=wineNoteEdits.get(wine);if(raw===undefined)return;
    const text=raw.trim(),saved=wineNotes.get(wine)||'';
    if(text!==saved){
      if(text)await unwrap(db.from('judge_wine_notes').upsert({event_id:eventId,judge_id:account.user.id,wine_id:wine,note:text},{onConflict:'event_id,judge_id,wine_id'}));
      else await unwrap(db.from('judge_wine_notes').delete().eq('event_id',eventId).eq('judge_id',account.user.id).eq('wine_id',wine));
      if(text)wineNotes.set(wine,text);else wineNotes.delete(wine);
    }
    if(wineNoteEdits.get(wine)===raw){wineNoteEdits.delete(wine);setWineNoteStatus(wine,'Saved for moderator review');}
    else setWineNoteStatus(wine,'Saving latest change…');
  });
  const tracked=task.then(()=>{if(wineNoteQueues.get(wine)===tracked)wineNoteQueues.delete(wine);},error=>{if(wineNoteQueues.get(wine)===tracked)wineNoteQueues.delete(wine);setWineNoteStatus(wine,'Could not save · reconnect and retry');message('The note has not reached the moderator review. '+error.message,true);throw error;});
  wineNoteQueues.set(wine,tracked);return tracked;
}
async function flushWineNote(wine){
  clearTimeout(wineNoteTimers.get(wine));wineNoteTimers.delete(wine);
  if(wineNoteEdits.has(wine))await persistWineNote(wine);
  const pending=wineNoteQueues.get(wine);if(pending)await pending;
}

$('#criteria-list').addEventListener('click',event=>{
  const button=event.target.closest('[data-score]');
  if(!button||button.disabled||!currentFlight||!currentWine||isRecalled(currentFlight))return;
  const attribute=button.dataset.attribute,value=Number(button.dataset.score);
  const draft=scoresFor(currentFlight,currentWine);
  draft.scores[attribute]=value;draft.dirty=true;cache();
  const group=button.closest('.score-buttons');
  group.querySelectorAll('[data-score]').forEach(option=>{const selected=Number(option.dataset.score)===value;option.classList.toggle('selected',selected);option.setAttribute('aria-pressed',String(selected));});
  const criterion=button.closest('.criterion');
  criterion.querySelector('.criterion-score').textContent=`${value} / ${criteria.find(item=>item.id===attribute).max}`;
  criterion.querySelector('.complete-criterion').disabled=false;
  const filled=criteria.filter(item=>Number.isInteger(draft.scores[item.id])).length;
  [...$('#attribute-track').children].forEach((bar,index)=>bar.classList.toggle('is-scored',Number.isInteger(draft.scores[criteria[index].id])));
  $('#attribute-track').setAttribute('aria-valuenow',String(filled));
  $('#attribute-progress-copy').textContent=filled+' / '+criteria.length;
  const total=attributes.reduce((sum,[id])=>sum+(draft.scores[id]??0),0);
  $('#wine-total').textContent=total;$('#wine-total-label').textContent=filled===criteria.length?'Wine total':'Draft total';
  $('#draft-status').textContent='Changes waiting to save';
  $('#submit-wine').disabled=!complete(draft.scores)||submitting;
  persistDraft(currentFlight,currentWine);
});
function persistDraft(f,w){const draft=scoresFor(f,w);const snapshot={...draft.scores};const assignment=assignments.find(a=>a.flight_id===f);queue=queue.then(async()=>{if(receipt(f,w)||!draft.dirty)return;try{if(!assignment)throw Error('No released panel assignment');await unwrap(db.from('score_drafts').upsert({event_id:eventId,flight_id:f,panel_id:assignment.panel_id,wine_id:w,judge_id:account.user.id,...Object.fromEntries(attributes.map(([k])=>[k,snapshot[k]??null]))},{onConflict:'event_id,flight_id,wine_id,judge_id'}));if(JSON.stringify(draft.scores)===JSON.stringify(snapshot))draft.dirty=false;cache();if(currentFlight===f&&currentWine===w)$('#draft-status').textContent=draft.dirty?'Saving latest change…':'Draft saved · private to you';}catch(e){if(currentFlight===f&&currentWine===w)$('#draft-status').textContent='Draft not synced · reconnect and retry';message('Draft is backed up in this browser. '+e.message,true);}});return queue;}
async function submit(){if(isRecalled(currentFlight)){syncRecallUI();return;}if(submitting||receipt(currentFlight,currentWine))return;const draft=scoresFor(currentFlight,currentWine);if(!complete(draft.scores))return;if(!confirm('Submit this wine? Its scores will be final and visible to the moderator.'))return;const f=currentFlight,w=currentWine,a=assignments.find(a=>a.flight_id===f);try{await flushWineNote(w);}catch(error){message('Could not save your note, so this wine was not submitted. '+error.message,true);return;}submitting=true;renderWine();try{await queue;if(isRecalled(f)){syncRecallUI();return;}const result=await rpc('submit_wine',{p_flight_id:f,p_panel_id:a.panel_id,p_wine_id:w,p_scores:{...draft.scores}});const confirmed=Array.isArray(result)?result[0]:result;if(!confirmed?.submitted_at)throw Error('No submission receipt returned');submissions=submissions.filter(s=>!(s.flight_id===f&&s.wine_id===w));submissions.push(confirmed);drafts.delete(draftKey(f,w));cache();currentFlight=f;currentWine=null;renderFlight();screen('flight');message('Wine submitted. Receipt confirmed.');}catch(e){
  if(String(e.message).includes('FLIGHT_RECALLED')){
    const flight=flights.find(x=>x.id===f);if(flight)flight.recalled_at=flight.recalled_at||new Date().toISOString();
    syncRecallUI();renderWaiting();await guard(refresh)();
  }else message('Submission was not confirmed. Please retry. '+e.message,true);
}finally{submitting=false;renderWine();}}
// Maintain the active wine/flight and drafts when an online judge receives a recall.
function syncRecallUI(){
  const dialog=$('#flight-recalled-dialog');
  if(!dialog)return;
  const show=!!currentFlight&&isRecalled(currentFlight)&&!$('#waiting-screen').classList.contains('active');
  if(show){
    const f=flights.find(f=>f.id===currentFlight);
    $('#recalled-flight-name').textContent='Flight '+f.number+' · '+f.name;
    $('#submit-wine').disabled=true;
    if(!dialog.open)dialog.showModal();
  }else if(dialog.open){
    dialog.close();
    if(currentFlight&&currentWine&&$('#wine-screen').classList.contains('active'))renderWine();
  }
}
const recallDialog=$('#flight-recalled-dialog');
recallDialog.addEventListener('cancel',event=>event.preventDefault());
$('#recall-back-home').onclick=()=>{
  currentFlight=null;currentWine=null;
  renderWaiting();screen('waiting');
};

$('#submit-wine').onclick=submit;$('#back-flight').onclick=$('#save-back').onclick=()=>{renderFlight();screen('flight');};$('#back-waiting').onclick=()=>{currentFlight=null;currentWine=null;renderWaiting();screen('waiting');};
window.addEventListener('online',()=>{for(const [key,d] of drafts)if(d.dirty){const [f,w]=key.split(':');persistDraft(f,w);}});
window.addEventListener('beforeunload',e=>{if([...drafts.values()].some(d=>d.dirty)||wineNoteEdits.size||wineNoteQueues.size){e.preventDefault();e.returnValue='';}});
guard(async()=>{account=await requireUser(['judge']);toolbar(account);bookmarks=createBookmarks({db,eventId,userId:account.user.id});try{const pending=JSON.parse(localStorage.getItem(storageKey())||'{}');for(const [key,d] of Object.entries(pending))if(d.dirty)drafts.set(key,d);}catch{message('Unable to restore browser drafts.',true);}await refresh();for(const [key,d] of drafts)if(d.dirty){const [f,w]=key.split(':');persistDraft(f,w);}watch(['flights','flight_panels','score_submissions','waiting_screen_notes'],refresh);})();

function renderBookmark(){
  const button=$('#noteworthy');
  const saved=bookmarks.has(currentFlight,currentWine);
  button.setAttribute('aria-pressed',String(saved));
  const label=saved?'Remove noteworthy bookmark':'Mark wine as noteworthy';
  button.setAttribute('aria-label',label);
  button.title=label;
  button.disabled=bookmarks.busy(currentFlight,currentWine);
}
$('#noteworthy').onclick=async()=>{
  const flight=currentFlight,wine=currentWine;
  const saving=bookmarks.toggle(flight,wine);
  renderBookmark();
  try{await saving;renderFlight();message(bookmarks.has(flight,wine)?'Saved to your noteworthy wines.':'Noteworthy bookmark removed.');}
  catch(error){message('Bookmark could not be saved. Please retry. '+error.message,true);}
  finally{if(currentFlight&&currentWine)renderBookmark();}
};

// Scroll only the wine's content area, leaving the account bar and footer alone.
// Run after layout so the expanded card and sticky wine description are measured.
let attributeScrollFrame;
function scrollAttributeIntoView(animate=true){
  cancelAnimationFrame(attributeScrollFrame);
  attributeScrollFrame=requestAnimationFrame(()=>{
    const scroller=$('#wine-screen');
    if(!scroller.classList.contains('active'))return;
    const target=openCriterion?scroller.querySelector('.criterion.open'):scroller.querySelector('.wine-total');
    if(!target)return;
    const context=$('#wine-focus-context');
    const top=scroller.scrollTop+target.getBoundingClientRect().top-scroller.getBoundingClientRect().top-context.offsetHeight-12;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({top:Math.max(0,top),behavior:animate&&!reduced?'smooth':'instant'});
  });
}
