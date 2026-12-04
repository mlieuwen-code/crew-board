/* DEV SAMPLE MODE - used only while the dev copy has no real dev backend.
   A pretend backend that lives on this phone: made-up crew, jobsites and schedule, saved in this browser only.
   Nothing here talks to Google, the calendar or the crew. Manager PIN in sample mode: 1234 */
(function(){
  var FAKE="https://dev.invalid/api",KEY="dev:sample-board",PIN="1234";
  function pad(n){return(n<10?"0":"")+n;}
  function key(d){return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());}
  function workdays(n){var out=[],d=new Date();d.setDate(d.getDate()-1);while(out.length<n){if(d.getDay()!==0&&d.getDay()!==6)out.push(key(d));d.setDate(d.getDate()+1);}return out;}
  function seed(){
    var crew=[{id:"c1",name:"Tyler"},{id:"c2",name:"Sam"},{id:"c3",name:"Cole"},{id:"c4",name:"Ben"},{id:"c5",name:"Dylan"}];
    var jobs=[
      {id:"j1",name:"Sample Towers",builder:"Test Builder",address:"32315 South Fraser Way, Abbotsford, BC",contact:"Super: Pat · 604-555-0101",access:"Park on the street. Gate code 0000",notes:"",punch:"Building 1\n• 214 – Fill gap at top of stair\n• 305 – Touch up post base"},
      {id:"j2",name:"Riverside Lofts",builder:"Example Homes",address:"8550 Young Rd, Chilliwack, BC",contact:"Site office 604-555-0102",access:"Check in at the trailer",notes:""},
      {id:"j3",name:"Hilltop Homes",builder:"Demo Developments",address:"7888 200 St, Langley, BC",contact:"Super: Lee · 604-555-0103",access:"",notes:""},
      {id:"j4",name:"Shop",builder:"",address:"",contact:"",access:"",notes:""}];
    function it(id,job,type,crewIds,lead,o){var x={id:id,jobId:job,type:type,start:"7:00",area:"",crew:crewIds,lead:lead,leaveOff:"",tasks:"",measure:"",bring:"",notes:""};for(var k in o)x[k]=o[k];return x;}
    var days={},todos={},ks=workdays(6);
    ks.forEach(function(k,n){
      var a=it("a"+n,"j1","install",["c1","c2"],"c1",{area:"Bldg 1, 3rd floor",leaveOff:"Deck 204 — scaffold still up",tasks:"Install decks 301–308\nGate at top of ramp @Sam\nCaulk post bases on 2nd floor @Tyler",bring:"Laser level\nExtra 2x2 posts",notes:"See Pat when you get there. Lift is booked until noon."});
      var b=it("b"+n,"j2","measure",["c3","c4"],"c3",{start:"8:00",area:"Units 101–112",measure:"2nd floor concrete decks\nGate opening at ramp @Ben",tasks:"Drop off stair rail for unit 104"});
      var c=it("c"+n,n%2?"j3":"j4",n%2?"install":"fab",n%2?["c5","c2"]:["c5"],"c5",{tasks:n%2?"Finish front stair rail\nPunch list walk with Lee 604-555-0103":"Cut and assemble Hilltop gates\nLoad the trailer for tomorrow"});
      days[k]={note:n===1?"Safety meeting at the shop 6:45 before heading out.":"",items:n%2?[a,b,c]:[a,c,b]};
      todos[k]=[{id:"t"+n+"a",who:"c1",text:"Pick up glass at the supplier at 6:30 on your way in"},{id:"t"+n+"b",who:"c3",text:"Call the Riverside site office 604-555-0102 about parking"}];
      if(n%2)todos[k].push({id:"t"+n+"c",who:"c2",text:"Bring the spare impact driver from the shop"});
    });
    return {crew:crew,jobs:jobs,days:days,weeks:{},todos:todos,timeOff:[],updatedAt:Date.now()};
  }
  function read(){try{var s=JSON.parse(localStorage.getItem(KEY)||"null");if(s&&s.crew)return s;}catch(e){}var f=seed();write(f);return f;}
  function write(s){try{localStorage.setItem(KEY,JSON.stringify(s));}catch(e){}}
  window.devSampleReset=function(){try{localStorage.removeItem(KEY);}catch(e){}location.reload();};
  function reply(o){return Promise.resolve(new Response(JSON.stringify(o),{headers:{"Content-Type":"application/json"}}));}
  var real=window.fetch.bind(window);
  window.fetch=function(url,opt){
    if(typeof url!=="string"||url.indexOf(FAKE)!==0)return real(url,opt);
    var st=read();
    if(!opt||!opt.method||opt.method==="GET"){
      if(url.indexOf("action=vapid")>-1)return reply({ok:true,key:""});
      var pub=JSON.parse(JSON.stringify(st));pub.calAway=[];pub.calSync=Date.now();
      pub.timeOff=(st.timeOff||[]).filter(function(t){return t.status==="approved";}).map(function(t){return{name:t.name,from:t.from,to:t.to,status:"approved"};});
      return reply({ok:true,state:pub});
    }
    var b={};try{b=JSON.parse(opt.body||"{}");}catch(e){}
    var pinOk=String(b.pin||"")===PIN,bad={ok:false,error:"wrong pin"};
    switch(b.action){
      case "checkPin":return reply(pinOk?{ok:true,crewCode:""}:bad);
      case "save":if(!pinOk)return reply(bad);var s=b.state||{};s.timeOff=st.timeOff||[];delete s.calAway;delete s.calError;delete s.calSync;s.updatedAt=Date.now();write(s);return reply({ok:true,updatedAt:s.updatedAt});
      case "requestOff":var r=b.request||{};st.timeOff=st.timeOff||[];st.timeOff.push({id:Math.random().toString(36).slice(2,10),name:r.name,from:r.from,to:r.to||r.from,note:r.note||"",status:"pending",created:Date.now()});write(st);return reply({ok:true});
      case "listOff":return reply(pinOk?{ok:true,timeOff:st.timeOff||[]}:bad);
      case "offStatus":if(!pinOk)return reply(bad);var x=(st.timeOff||[]).filter(function(t){return t.id===b.id;})[0];if(!x)return reply({ok:false,error:"not found"});
        if(b.status==="delete")st.timeOff=st.timeOff.filter(function(t){return t.id!==b.id;});else{x.status=b.status==="approved"?"approved":"declined";x.decided=Date.now();}write(st);return reply({ok:true,timeOff:st.timeOff,calNote:""});
      case "pushInfo":return reply(pinOk?{ok:true,subs:[],vapidPublic:"",vapidPrivate:""}:bad);
      default:return reply({ok:false,error:"Not available in sample mode"});
    }
  };
})();
