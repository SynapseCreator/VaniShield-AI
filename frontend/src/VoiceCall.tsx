import {useCallback,useEffect,useRef,useState} from 'react'\nimport './VoiceCall.css'
import {Phone,PhoneOff,Mic,MicOff,Radio,ShieldAlert,Users} from 'lucide-react'
const API=(import.meta.env.VITE_API_BASE_URL||'http://127.0.0.1:8001').replace(/\/$/,'')
const WS=API.replace(/^http/,'ws')+'/api/v1/call/ws'
export default function VoiceCall(){
 const [name,setName]=useState(''),[uid,setUid]=useState(''),[code,setCode]=useState(''),[admin,setAdmin]=useState('')
 const [online,setOnline]=useState(false),[isAdmin,setIsAdmin]=useState(false),[users,setUsers]=useState<any[]>([]),[target,setTarget]=useState('')
 const [incoming,setIncoming]=useState<any>(null),[callId,setCallId]=useState(''),[state,setState]=useState('idle'),[muted,setMuted]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<any>(null)
 const ws=useRef<WebSocket|null>(null),stream=useRef<MediaStream|null>(null),ctx=useRef<AudioContext|null>(null),processor=useRef<ScriptProcessorNode|null>(null),call=useRef('')
 const send=useCallback((x:any)=>{if(ws.current?.readyState===WebSocket.OPEN)ws.current.send(JSON.stringify(x))},[])
 const speak=useCallback((text:string)=>{if(!text||!window.speechSynthesis)return;window.speechSynthesis.cancel();window.speechSynthesis.speak(new SpeechSynthesisUtterance(text))},[])
 const stop=useCallback(()=>{processor.current?.disconnect();stream.current?.getTracks().forEach(t=>t.stop());void ctx.current?.close();processor.current=null;stream.current=null;ctx.current=null;window.speechSynthesis?.cancel()},[])
 useEffect(()=>()=>{stop();ws.current?.close()},[stop])
 async function goOnline(){
  setError('');const s=new WebSocket(WS);ws.current=s
  s.onopen=()=>s.send(JSON.stringify({type:'register',name,user_id:uid,access_code:code,admin_code:admin}))
  s.onmessage=e=>{const m=JSON.parse(e.data)
   if(m.type==='registered'){setOnline(true);setIsAdmin(m.is_admin)}
   if(m.type==='presence'){setUsers(m.users||[]);if(!target&&m.users?.length)setTarget(m.users.find((u:any)=>u.user_id!==uid)?.user_id||'')}
   if(m.type==='incoming_call'){setIncoming(m);setCallId(m.call_id);setState('incoming');speak('Incoming call from '+m.caller_name)}
   if(m.type==='call_active'){setCallId(m.call_id);call.current=m.call_id;setIncoming(null);setState('active');void beginAudio().then(()=>speak('Hello. VaniShield AI is listening. Please tell me what happened.')).catch(()=>setError('Please allow microphone access.'))}
   if(m.type==='bot_greeting')speak(m.text)
   if(m.type==='analysis'){setResult(m);speak(m.spoken_guidance)}
   if(m.type==='error'||m.type==='analysis_error')setError(m.message)
   if(m.type==='call_ended'){stop();call.current='';setIncoming(null);setState('idle');setCallId('')}
  }
  s.onerror=()=>setError('Cannot connect to the calling server.')
  s.onclose=()=>{setOnline(false);setUsers([]);stop()}
 }
 async function beginAudio(){
  const media=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
  const ac=new AudioContext();await ac.resume();const src=ac.createMediaStreamSource(media),proc=ac.createScriptProcessor(4096,1,1),mute=ac.createGain();mute.gain.value=0
  src.connect(proc);proc.connect(mute);mute.connect(ac.destination)
  proc.onaudioprocess=e=>{if(muted||!call.current||ws.current?.readyState!==WebSocket.OPEN)return
   const input=e.inputBuffer.getChannelData(0),ratio=ac.sampleRate/16000,len=Math.floor(input.length/ratio),pcm=new Int16Array(len)
   for(let i=0;i<len;i++)pcm[i]=Math.max(-1,Math.min(1,input[Math.floor(i*ratio)]))*32767
   const bytes=new Uint8Array(pcm.buffer);let bin='';for(let i=0;i<bytes.length;i+=0x8000)bin+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
   ws.current?.send(JSON.stringify({type:'audio',payload:btoa(bin)}))
  }
  stream.current=media;ctx.current=ac;processor.current=proc
 }
 async function dial(){setError('');try{const r=await fetch(API+'/api/v1/call/outbound',{method:'POST',headers:{'Content-Type':'application/json','X-Call-Admin-Code':admin},body:JSON.stringify({target_user_id:target,caller_name:name||'VaniShield AI'})});const d=await r.json();if(!r.ok)throw Error(d.detail);setCallId(d.call_id);setState('ringing')}catch(e:any){setError(e.message||'Dial failed')}}
 function answer(ok:boolean){if(!incoming)return;send({type:ok?'accept_call':'decline_call',call_id:incoming.call_id});if(!ok){setIncoming(null);setState('idle')}}
 function hangup(){send({type:'hangup',call_id:callId});stop();call.current='';setState('idle');setIncoming(null);setCallId('')}
 return <div className="voice-call-page mx-auto max-w-4xl space-y-5"><header><p className="text-xs tracking-widest text-violet-300">LOCAL INTERNET CALLING</p><h1 className="text-2xl font-bold">VaniShield Voice</h1><p className="text-sm text-slate-400">Free browser calling · No phone minutes or SIM required</p></header>
 {!online?<section className="panel grid gap-3 p-5 sm:grid-cols-2">{[[name,setName,'Display name'],[uid,setUid,'Unique user ID'],[code,setCode,'Shared access code'],[admin,setAdmin,'Admin code (optional)']].map(([v,set,l]:any)=><label className="text-xs text-slate-400" key={l}>{l}<input type={l.includes('code')?'password':'text'} className="mt-1 w-full rounded-lg bg-slate-900 p-3 text-sm" value={v} onChange={e=>set(e.target.value)}/></label>)}<button onClick={()=>void goOnline()} className="action-button primary-button sm:col-span-2"><Radio size={16}/> Go online</button></section>:<section className="panel space-y-4 p-5"><div className="flex flex-wrap justify-between gap-2"><span className="text-sm text-emerald-300">● Online · {name} ({uid})</span><span className="text-xs text-slate-400">{isAdmin?'Admin dialer enabled':'Registered user'}</span></div>
 {isAdmin&&<div className="flex flex-wrap gap-2"><select className="min-w-0 flex-1 rounded-lg bg-slate-900 p-3 text-sm" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choose online user</option>{users.filter(u=>u.user_id!==uid).map(u=><option value={u.user_id} key={u.user_id}>{u.name} · {u.user_id}</option>)}</select><button onClick={()=>void dial()} className="action-button primary-button"><Phone size={15}/> Call user</button></div>}
 <p className="text-xs text-slate-400"><Users size={14} className="mr-2 inline"/>{users.length} online</p><div className="grid gap-2 sm:grid-cols-2">{users.map(u=><div className="rounded-lg bg-white/5 p-3 text-sm" key={u.user_id}>{u.name}<span className="ml-2 text-xs text-slate-500">{u.user_id}</span></div>)}</div>
 {incoming&&<div className="rounded-xl border border-violet-400/30 bg-violet-500/10 p-5 text-center"><Phone size={28} className="mx-auto animate-pulse"/><h2 className="mt-2 text-lg font-semibold">Incoming call</h2><p className="text-sm text-slate-300">{incoming.caller_name}</p><div className="mt-4 flex justify-center gap-4"><button onClick={()=>answer(false)} className="rounded-full bg-red-600 p-4"><PhoneOff/></button><button onClick={()=>answer(true)} className="rounded-full bg-emerald-600 p-4"><Phone/></button></div><p className="mt-2 text-xs text-slate-500">Accept within 30 seconds</p></div>}
 {state==='ringing'&&<p className="text-amber-300">Calling {target}…</p>}
 {state==='active'&&<div className="rounded-xl bg-emerald-500/10 p-4"><p className="text-emerald-300"><Radio className="mr-2 inline"/>Call active</p><div className="mt-3 flex gap-2"><button onClick={()=>setMuted(x=>!x)} className="action-button secondary-button">{muted?<MicOff/>:<Mic/>}{muted?'Unmute':'Mute'}</button><button onClick={hangup} className="action-button primary-button"><PhoneOff/> Hang up</button></div></div>}
 {result&&<div className="rounded-xl bg-white/5 p-4"><p className="flex items-center gap-2 text-sm"><ShieldAlert size={16}/>Threat status: <b className="capitalize">{result.threat_analysis?.threat_level||'Unclear'}</b></p><p className="mt-2 text-xs text-slate-300">{result.transcript}</p><p className="mt-2 text-xs text-slate-400">{result.threat_analysis?.summary}</p></div>}</section>}
 {error&&<p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}<p className="text-xs text-slate-600">Prototype: audio is relayed through your laptop backend and analyzed in five-second windows. Use only with consent.</p></div>
}
