import pathlib, sys
R = pathlib.Path(__file__).resolve().parent.parent   # re-applies the My Day feature on top of the live index.html
s = (R/'index.html').read_text(encoding='utf-8')
def rep(old, new, n=1):
    global s
    c = s.count(old)
    if c != n: sys.exit('expected %d of %r, found %d' % (n, old[:70], c))
    s = s.replace(old, new)

# ---------- styles ----------
rep('.pick.on{background:var(--accent);border-color:var(--accent);color:var(--on,#fff)}',
    '.pick.on{background:var(--accent);border-color:var(--accent);color:var(--on,#fff)}\n'
    '/* My Day + tagged to-dos */\n'
    '.tchip{display:inline-block;margin-left:8px;background:var(--tint2);color:var(--deep);border-radius:999px;padding:1px 10px;font-size:14px;font-weight:700;vertical-align:middle;white-space:nowrap}\n'
    '.tchip.me{background:var(--orange);color:#fff}\n'
    '.sec li.mine{font-weight:700}\n'
    '.sec li.other{opacity:.5}\n'
    '.mygo{display:flex;gap:8px;flex-wrap:wrap;padding:0 16px 12px}\n'
    '.mygo a{flex:1 1 140px;min-height:52px;display:flex;align-items:center;justify-content:center;gap:8px;text-align:center;text-decoration:none;border-radius:14px;font-weight:700;font-size:17px;background:var(--accent);color:var(--on,#fff);padding:6px 12px}\n'
    '.mygo a.call{background:var(--card);color:var(--ink);border:2px solid var(--line)}\n'
    '.mytodo{margin:0 0 16px;border-radius:22px;background:var(--card);padding:8px 0 4px;border-left:8px solid var(--orange)}\n'
    '.mytodo .sec{margin-bottom:8px}\n'
    '.mytodo li .x{float:right;border:0;background:none;color:var(--bad);font-weight:700;font-size:15px;padding:2px 6px}\n'
    '.whobox{background:var(--card);border-radius:22px;padding:24px 16px;text-align:center;margin-bottom:16px}\n'
    '.whobox h2{margin:0 0 4px}.whobox p{margin:0 0 16px;color:var(--muted);font-weight:500}\n'
    '.whobox .picks{justify-content:center}\n'
    '.whobox .pick{min-height:52px;font-size:18px;padding:0 20px}\n'
    '.tagrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px;color:var(--muted);font-size:14px;font-weight:500}\n'
    '.tagrow button{min-height:36px;padding:0 12px;border-radius:999px;border:2px solid var(--line);background:var(--card);font-weight:700;font-size:14px}')

# ---------- who am I ----------
rep('var view="day",cur=todayKey(),q="";',
    'var view="day",cur=todayKey(),q="";\n'
    '/* My Day: each phone remembers whose it is (picked once). The manager can look at anyone\'s day. */\n'
    'var meWho="",asWho="";try{meWho=localStorage.getItem("cjb-who")||"";}catch(e){}\n'
    'function crewById(id){for(var i=0;i<state.crew.length;i++)if(state.crew[i].id===id)return state.crew[i];return null;}\n'
    'function myId(){var id=(pin&&asWho)||meWho;return crewById(id)?id:"";}\n'
    'function setMe(id){meWho=id||"";asWho="";try{if(meWho)localStorage.setItem("cjb-who",meWho);else localStorage.removeItem("cjb-who");var c=crewById(meWho);if(c)localStorage.setItem("cjb-me",c.name);}catch(e){}}\n'
    '/* a to-do line can be tagged to people by ending it with @Name (e.g. "Gate at ramp @Tyler") */\n'
    'function splitTag(line){var who=[],t=String(line);var cs=state.crew.slice().sort(function(a,b){return b.name.length-a.name.length;});\n'
    '  cs.forEach(function(c){var names=[c.name],f=c.name.split(/\\s+/)[0];if(f!==c.name&&state.crew.filter(function(x){return x.name.split(/\\s+/)[0].toLowerCase()===f.toLowerCase();}).length===1)names.push(f);\n'
    '    names.forEach(function(n){var re=new RegExp("(^|\\\\s)@"+n.replace(/[.*+?^${}()|[\\]\\\\]/g,"\\\\$&")+"(?![a-z0-9])","i");if(re.test(t)){t=t.replace(re," ");if(who.indexOf(c.id)<0)who.push(c.id);}});});\n'
    '  return {t:t.replace(/\\s+/g," ").trim(),who:who};}\n'
    'function todosOn(k,id){return ((state.todos||{})[k]||[]).filter(function(x){return !id||x.who===id;});}')

# sections with tags + tap-to-call numbers
rep("function sec(cls,title,arr){if(!arr.length)return \"\";return '<div class=\"sec '+cls+'\"><h3>'+title+'</h3><ul>'+arr.map(function(x){return '<li>'+esc(x)+'</li>';}).join(\"\")+'</ul></div>';}",
    "function sec(cls,title,arr){if(!arr.length)return \"\";var me=view===\"me\"?myId():\"\";return '<div class=\"sec '+cls+'\"><h3>'+title+'</h3><ul>'+arr.map(function(x){var p=splitTag(x);var mine=me&&p.who.indexOf(me)>-1;\n"
    "  return '<li'+(me&&p.who.length?(mine?' class=\"mine\"':' class=\"other\"'):'')+'>'+phoneLinks(p.t)+p.who.map(function(w){return '<span class=\"tchip'+(w===me?' me':'')+'\">'+esc(w===me&&!(pin&&asWho)?\"You\":crewName(w))+'</span>';}).join(\"\")+'</li>';}).join(\"\")+'</ul></div>';}")

# site card: quick buttons on My Day, tap-to-call in notes
rep("  h+=punchBlock(j);\n  h+=sec(\"s-lo\"",
    "  if(view===\"me\"&&!editing()){var tel=String(j.contact||\"\").match(/(\\+?1[\\s.-]?)?\\(?(\\d{3})\\)?[\\s.-]?(\\d{3})[\\s.-]?(\\d{4})/);\n"
    "    if(j.address||tel)h+='<div class=\"mygo\">'+(j.address?'<a href=\"https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(j.address)+'\" target=\"_blank\" rel=\"noopener\">📍 Directions</a>':'')+(tel?'<a class=\"call\" href=\"tel:+1'+tel[2]+tel[3]+tel[4]+'\">📞 Call site contact</a>':'')+'</div>';}\n"
    "  h+=punchBlock(j);\n  h+=sec(\"s-lo\"")
rep("h+='<div class=\"sec s-nt\"><h3>Notes &amp; instructions</h3>'+esc(it.notes)+'</div>';",
    "h+='<div class=\"sec s-nt\"><h3>Notes &amp; instructions</h3>'+phoneLinks(it.notes)+'</div>';")

# ---------- My Day view ----------
rep('var reorder=false,reorderDirty=false;',
    r'''function dayNav(title,sub){
  var h='<div class="nav"><button class="round" data-a="prevDay" aria-label="Previous day"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button><h1>'+title+'<small>'+sub+'</small></h1><button class="round" data-a="nextDay" aria-label="Next day"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>';
  if(cur!==todayKey())h+='<button class="btn sm" data-a="toToday">'+dayWord(todayKey())+'</button>';
  return h;
}
function whoPicker(){
  var h='<div class="whobox"><div style="font-size:40px;line-height:1">👷</div><h2>Who are you?</h2><p>Pick your name once and this phone shows your own plan for the day.</p><div class="picks">';
  state.crew.forEach(function(c){h+='<button class="pick" data-a="iAm" data-id="'+c.id+'">'+esc(c.name)+'</button>';});
  if(!state.crew.length)h+='<span style="color:var(--muted);font-weight:500">No crew names yet. Ask Matt to add yours.</span>';
  return h+'</div></div>';
}
function renderMe(){
  var id=myId(),h='';
  if(!id)return whoPicker();
  var me=crewById(id),d=day(cur),mine=[];
  d.items.forEach(function(it,i){if(it.crew&&it.crew.indexOf(id)>-1)mine.push(i);});
  var todos=todosOn(cur,id);
  h+=dayNav(pin&&asWho?esc(me.name)+"’s Day":"My Day",(cur===realToday()?"Today · ":cur===addDays(realToday(),1)?"Tomorrow · ":"")+longDate(cur)+' · '+mine.length+' site'+(mine.length===1?'':'s')+(todos.length?' · '+todos.length+' to-do'+(todos.length===1?'':'s'):''))+'</div>';
  if(pin){h+='<div class="editbar"><span>Looking at</span><select id="asWho" style="flex:1;min-width:140px;min-height:40px;border-radius:11px;border:2px solid var(--line);padding:0 8px;font:inherit;font-weight:700">'+state.crew.map(function(c){return '<option value="'+c.id+'"'+(c.id===id?' selected':'')+'>'+esc(c.name)+'</option>';}).join("")+'</select>'+(editing()?'<button class="btn sm pri" data-a="addTodo">+ To-do for '+esc(me.name.split(/\s+/)[0])+'</button>':'')+'</div>';}
  h+=wxLine(cur);
  h+=awayBanner(cur);
  if(d.note)h+='<div class="daynote">'+esc(d.note)+'</div>';
  if(todos.length){h+='<div class="mytodo"><div class="sec s-do"><h3>Just for '+(pin&&asWho?esc(me.name):'you')+'</h3><ul>'+todos.map(function(t){return '<li>'+(editing()?'<button class="x" data-a="delTodo" data-id="'+t.id+'">Remove</button>':'')+phoneLinks(t.text)+'</li>';}).join("")+'</ul></div></div>';}
  if(!mine.length){h+='<div class="empty">'+(todos.length?'No jobsites assigned to '+(pin&&asWho?esc(me.name):'you')+' for '+longDate(cur)+'.':'Nothing assigned to '+(pin&&asWho?esc(me.name):'you')+' for '+longDate(cur)+' yet.')+'<br><button class="btn sm" data-a="go" data-v="day" style="margin-top:12px">See the whole board</button></div>';}
  else{h+='<div class="sites">';mine.forEach(function(i){h+=siteCard(d.items[i],i,d.items.length);});h+='</div>';
    if(d.items.length>mine.length)h+='<div style="text-align:center;margin:4px 0 16px"><button class="btn sm" data-a="go" data-v="day">See the whole board ('+d.items.length+' jobs)</button></div>';}
  if(!pin)h+='<div class="updrow"><span>This phone: <b>'+esc(me.name)+'</b></span><button class="btn sm" data-a="notMe">Not you?</button></div>';
  return h;
}
function todoForm(){
  var id=myId(),me=crewById(id);if(!me)return;
  openModal('<h2>To-do for '+esc(me.name)+' · '+shortDate(cur)+'</h2><div><label>One per line <i>— only '+esc(me.name.split(/\s+/)[0])+' sees these, on My Day</i></label><textarea id="t-val" style="min-height:140px" placeholder="Pick up glass at 7 before site&#10;Call super about the lift 604-555-0100"></textarea></div><div class="mrow"><button class="btn ghost" data-a="close">Cancel</button><button class="btn pri" data-a="saveTodo">Save</button></div>');
}
function cleanTodos(){var t=state.todos||{},cut=addDays(realToday(),-30);Object.keys(t).forEach(function(k){if(k<cut||!t[k].length)delete t[k];});}
var reorder=false,reorderDirty=false;''')

# tabs, routing
rep("""h+='<div class="tabs">'+tab("day","Day")""", """h+='<div class="tabs">'+tab("me","My Day")+tab("day","Day")""")
rep('if(view==="day")h+=renderDay();else if(view==="week")', 'if(view==="me")h+=renderMe();else if(view==="day")h+=renderDay();else if(view==="week")')
rep('  root.innerHTML=h;\n  setTimeout(pushUI,0);',
    '  root.innerHTML=h;\n  var aw=document.getElementById("asWho");if(aw)aw.addEventListener("change",function(){asWho=aw.value;render();});\n  setTimeout(pushUI,0);')
rep('else if(h==="jobs")view="jobs";else if(h==="crew")', 'else if((m=h.match(/^me(?:-(\\d{4}-\\d\\d-\\d\\d))?$/))){view="me";if(m[1])cur=m[1];}\n  else if(h==="jobs")view="jobs";else if(h==="crew")')
rep('var h=v==="day"?"day-"+cur:v==="week"?', 'var h=v==="day"?"day-"+cur:v==="me"?"me-"+cur:v==="week"?')
rep('case "prevDay":go("day",addWorkdays(cur,-1));break;', 'case "prevDay":go(view==="me"?"me":"day",addWorkdays(cur,-1));break;')
rep('case "nextDay":go("day",addWorkdays(cur,1));break;', 'case "nextDay":go(view==="me"?"me":"day",addWorkdays(cur,1));break;')
rep('case "toToday":go("day",todayKey());break;',
    'case "toToday":go(view==="me"?"me":"day",todayKey());break;\n'
    '  case "iAm":setMe(b.getAttribute("data-id"));render();toast("Got it — this is "+crewName(meWho)+"\'s phone");break;\n'
    '  case "notMe":setMe("");render();break;\n'
    '  case "viewAs":asWho=b.getAttribute("data-id");go("me",cur);break;\n'
    '  case "addTodo":todoForm();break;\n'
    '  case "saveTodo":var tw=myId(),tl=lines(document.getElementById("t-val").value);if(!tw||!tl.length){closeModal();return;}if(!state.todos)state.todos={};if(!state.todos[cur])state.todos[cur]=[];tl.forEach(function(x){state.todos[cur].push({id:uid(),who:tw,text:x});});cleanTodos();closeModal();save("Saved — "+crewName(tw)+" will see it on My Day");break;\n'
    '  case "delTodo":var tid=b.getAttribute("data-id");if(state.todos&&state.todos[cur]){state.todos[cur]=state.todos[cur].filter(function(x){return x.id!==tid;});cleanTodos();save("Removed");}break;\n'
    '  case "tagLine":grab();var ta=document.getElementById(tagTarget)||document.getElementById("f-do"),nm=b.getAttribute("data-n"),v0=ta.value,pos=ta.selectionStart==null?v0.length:ta.selectionStart,ls=v0.lastIndexOf("\\n",pos-1)+1,le=v0.indexOf("\\n",pos);if(le<0)le=v0.length;var ln=v0.slice(ls,le);if(!ln.trim()){toast("Put the cursor on a line first");return;}var tg=" @"+nm;ln=ln.indexOf(tg)>-1?ln.replace(tg,""):ln.replace(/\\s+$/,"")+tg;ta.value=v0.slice(0,ls)+ln+v0.slice(le);ta.focus();try{ta.setSelectionRange(ls+ln.length,ls+ln.length);}catch(x){}break;')
rep('go("day",addWorkdays(cur,dx<0?1:-1));', 'go(view==="me"?"me":"day",addWorkdays(cur,dx<0?1:-1));')
rep('view==="jobs"||view==="crew"||view==="off"||view==="forms"?null:cur);break;', 'view==="jobs"||view==="crew"||view==="off"||view==="forms"?null:cur);break;')

# tag helper in the card form
rep("""placeholder="Install 3rd floor decks 301–308&#10;Gate at top of ramp">'+esc(it.tasks||"")+'</textarea></div>';""",
    """placeholder="Install 3rd floor decks 301–308&#10;Gate at top of ramp">'+esc(it.tasks||"")+'</textarea>'+tagRow(it)+'</div>';""")
rep('function grab(){', '''var tagTarget="f-do";
document.addEventListener("focusin",function(e){var t=e.target;if(t&&/^f-(lo|do|ms|br)$/.test(t.id||""))tagTarget=t.id;});
function tagRow(it){var cs=state.crew.filter(function(c){return it.crew.indexOf(c.id)>-1;});if(!cs.length)cs=state.crew;if(!cs.length)return "";
  return '<div class="tagrow"><span>Give a line to one person: tap the line, then a name</span>'+cs.map(function(c){return '<button type="button" data-a="tagLine" data-n="'+esc(c.name)+'">@'+esc(c.name)+'</button>';}).join("")+'</div>';}
function grab(){''')

# Crew tab: jump to someone's day
rep("""<b style="flex:1">'+esc(c.name)+'</b><button class="btn sm" data-a="renCrew" """, """<b style="flex:1">'+esc(c.name)+'</b><button class="btn sm" data-a="viewAs" data-id="'+c.id+'">My Day</button><button class="btn sm" data-a="renCrew" """)
rep("<small>Names you can assign to sites</small>", "<small>Names you can assign to sites and to-dos</small>")

# removing a crew member also clears their personal to-dos
rep('state.crew=state.crew.filter(function(x){return x.id!==cid;});save("Removed");',
    'state.crew=state.crew.filter(function(x){return x.id!==cid;});if(state.todos)Object.keys(state.todos).forEach(function(k){state.todos[k]=state.todos[k].filter(function(x){return x.who!==cid;});});save("Removed");')

# crew phones open on My Day once they've picked a name
rep('readHash();render();load();loadWx();', 'if(!location.hash&&meWho&&!pin)view="me";\nreadHash();render();load();loadWx();')


# ---------- v2: simpler My Day card (Matt: first version was too busy) ----------
rep("""  if(view==="me"&&!editing()){var tel=""", """  if(false){var tel=""")
rep('.whobox{background:var(--card)',
    '.mc{background:var(--card);border-radius:22px;margin-bottom:16px;padding:16px 16px 12px;border-top:8px solid var(--tc)}\n'
    '.mc h2{margin:0;font-size:26px;line-height:1.15;display:flex;justify-content:space-between;align-items:baseline;gap:12px}\n'
    '.mc h2 span{font-size:18px;color:var(--muted);white-space:nowrap;font-weight:700}\n'
    '.mc .sub{color:var(--muted);font-weight:600;font-size:16px;margin:4px 0 14px}\n'
    '.mc .mygo{padding:0;margin-bottom:14px}\n'
    '.mc .lo{background:var(--lobg,#FFE8A3);color:var(--loink,#7A4A00);border-radius:12px;padding:10px 12px;font-weight:700;margin-bottom:12px}\n'
    '.mc ul{list-style:none;margin:0;padding:0}\n'
    '.mc li{padding:10px 0 10px 36px;position:relative;font-size:19px;font-weight:600;border-top:1px solid var(--line)}\n'
    '.mc li:first-child{border-top:0}\n'
    '.mc li i{position:absolute;left:2px;top:10px;font-style:normal;width:26px;text-align:center}\n'
    '.mc .nt{margin-top:10px;padding-top:10px;border-top:1px solid var(--line);font-weight:500;white-space:pre-wrap}\n'
    '.mc details{margin-top:8px;border-top:1px solid var(--line)}\n'
    '.mc summary{font-weight:700;color:var(--muted);padding:12px 0 4px;font-size:16px;cursor:pointer}\n'
    '.mc details p{margin:6px 0;font-weight:500}\n'
    '.mc details p b{font-weight:700}\n'
    '.mc.todo{border-top-color:var(--orange)}\n'
    '.mc.todo h2{font-size:20px;margin-bottom:6px}\n'
    '.mc li .x{float:right;border:0;background:none;color:var(--bad);font-weight:700;font-size:15px;padding:2px 6px}\n'
    '.mywx{color:var(--muted);font-weight:600;text-align:center;margin:-4px 0 14px}\n.mywx .wxs{display:inline}\n'
    '.whobox{background:var(--card)')
rep('function whoPicker(){', r"""function myCard(it,i,id){
  var j=itemJob(it)||{name:it.jobName||"Site",address:""},t=typeOf(it.type),asOther=pin&&asWho;
  var mates=(it.crew||[]).filter(function(c){return c!==id;}).map(crewName);
  var sub=[t.n];if(it.area)sub.push(esc(it.area));if(mates.length)sub.push('with '+esc(mates.join(", ")));
  var h='<div class="mc" style="--tc:'+t.c+'"><h2>'+esc(j.name)+(it.start?'<span>'+esc(it.start)+'</span>':'')+'</h2><div class="sub">'+sub.join(" · ")+'</div>';
  var tel=String(j.contact||"").match(/(\+?1[\s.-]?)?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})/);
  if(j.address||tel)h+='<div class="mygo">'+(j.address?'<a href="https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(j.address)+'" target="_blank" rel="noopener">📍 Directions</a>':'')+(tel?'<a class="call" href="tel:+1'+tel[2]+tel[3]+tel[4]+'">📞 Call site</a>':'')+'</div>';
  var lo=lines(it.leaveOff);if(lo.length)h+='<div class="lo">⛔ Leave off: '+lo.map(function(x){return esc(splitTag(x).t);}).join(" · ")+'</div>';
  var rows=[],others=[];
  [["tasks","☐"],["measure","📏"],["bring","🧰"]].forEach(function(g){lines(it[g[0]]).forEach(function(x){var p=splitTag(x);
    if(p.who.length&&p.who.indexOf(id)<0)others.push(esc(p.t)+' <b>('+esc(p.who.map(crewName).join(", "))+')</b>');
    else rows.push('<li><i>'+g[1]+'</i>'+phoneLinks(p.t)+'</li>');});});
  if(rows.length)h+='<ul>'+rows.join("")+'</ul>';
  if(it.notes&&it.notes.trim())h+='<div class="nt">'+phoneLinks(it.notes)+'</div>';
  var more='';
  if(j.address)more+='<p>'+esc(j.address)+'</p>';
  if(j.contact)more+='<p>Site contact: '+phoneLinks(j.contact)+'</p>';
  if(j.access)more+='<p>'+esc(j.access)+'</p>';
  if(others.length)more+='<p>Others on site:<br>'+others.join("<br>")+'</p>';
  more+=punchBlock(j);
  if(more)h+='<details><summary>More about this site</summary>'+more+'</details>';
  if(editing())h+='<div style="margin-top:10px"><button class="btn sm pri" data-a="editItem" data-i="'+i+'">Edit this card</button></div>';
  return h+'</div>';
}
function whoPicker(){""")
rep("""  h+=wxLine(cur);
  h+=awayBanner(cur);
  if(d.note)h+='<div class="daynote">'+esc(d.note)+'</div>';
  if(todos.length){h+='<div class="mytodo"><div class="sec s-do"><h3>Just for '+(pin&&asWho?esc(me.name):'you')+'</h3><ul>'+todos.map(function(t){return '<li>'+(editing()?'<button class="x" data-a="delTodo" data-id="'+t.id+'">Remove</button>':'')+phoneLinks(t.text)+'</li>';}).join("")+'</ul></div></div>';}""",
"""  var wxs=wxShort(cur);if(wxs)h+='<div class="mywx">'+wxs+'</div>';
  if(d.note)h+='<div class="daynote">'+esc(d.note)+'</div>';
  if(todos.length){h+='<div class="mc todo"><h2>Just for '+(pin&&asWho?esc(me.name):'you')+'</h2><ul>'+todos.map(function(t){return '<li><i>☐</i>'+(editing()?'<button class="x" data-a="delTodo" data-id="'+t.id+'">Remove</button>':'')+phoneLinks(t.text)+'</li>';}).join("")+'</ul></div>';}""")
rep("""h+='<div class="sites">';mine.forEach(function(i){h+=siteCard(d.items[i],i,d.items.length);});h+='</div>';""",
    """mine.forEach(function(i){h+=myCard(d.items[i],i,id);});""")
rep("""h+=dayNav(pin&&asWho?esc(me.name)+"’s Day":"My Day",(cur===realToday()?"Today · ":cur===addDays(realToday(),1)?"Tomorrow · ":"")+longDate(cur)+' · '+mine.length+' site'+(mine.length===1?'':'s')+(todos.length?' · '+todos.length+' to-do'+(todos.length===1?'':'s'):''))+'</div>';""",
    """h+=dayNav(pin&&asWho?esc(me.name)+"’s Day":"My Day",(cur===realToday()?"Today · ":cur===addDays(realToday(),1)?"Tomorrow · ":"")+longDate(cur))+'</div>';""")

(R/'dev-src').mkdir(exist_ok=True)
(R/'dev-src'/'index.html').write_text(s, encoding='utf-8')
print('ok', len(s))
